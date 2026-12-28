import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  countGeneGrades,
  GENE_GRADE_CAPS,
  GENE_GRADE_LABELS,
  GENE_REROLL_CREDIT_COST,
  GENE_REROLL_MATERIAL_ID,
  GENE_REROLL_MATERIAL_QTY,
  getCatalogItemById,
  getGeneAmpouleOwnerDefinitionId,
  getGeneById,
} from "@webgame/types";
import { useEffect, useMemo, useRef, useState } from "react";

import yoonPortrait from "@/assets/yoon-portrait.png";
import { BaseScreen } from "@/components/lobby/BaseScreen";
import * as baseStyles from "@/components/lobby/BaseScreen.css";
import { useGeneLab } from "@/utils/hooks/useGeneLab";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { useGetCredits } from "@/utils/hooks/useGetCredits";
import { useGetStash } from "@/utils/hooks/useGetStash";
import { useToast } from "@/utils/hooks/useToast";
import { STAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./lab.css";

const LAB_RECOVERY_TOAST_KEY = "lab-query-recovery";

export const Route = createFileRoute("/base/lab")({ component: GeneLabScreen });

function GeneLabScreen() {
  const navigate = useNavigate();
  const characterQuery = useGetCharacter();
  const stashQuery = useGetStash();
  const creditsQuery = useGetCredits();
  const character = characterQuery.data?.raw;
  const stash = useMemo(() => stashQuery.data ?? [], [stashQuery.data]);
  const credits = creditsQuery.data?.credits ?? 0;

  const { initGenes, rerollGene, commitGene } = useGeneLab(character?.id);
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number>(0);
  const [selectedAmpouleId, setSelectedAmpouleId] = useState<string>("");

  const geneProfile = character?.geneProfile ?? null;
  const slots = useMemo(() => geneProfile?.slots ?? [], [geneProfile?.slots]);
  const pendingReroll = geneProfile?.pendingReroll ?? null;

  useEffect(() => {
    if (
      character &&
      !character.isRaiding &&
      !character.geneProfile &&
      !initGenes.isPending &&
      !initGenes.isError
    ) {
      initGenes.mutate(character.id);
    }
  }, [character, initGenes]);

  useEffect(() => {
    if (pendingReroll) {
      setSelectedSlotIndex(pendingReroll.slotIndex);
    }
  }, [pendingReroll]);

  const gradeCounts = useMemo(() => countGeneGrades(slots), [slots]);

  const biogelQty = useMemo(
    () =>
      stash.find((item) => item.weaponMaster.id === GENE_REROLL_MATERIAL_ID)
        ?.quantity ?? 0,
    [stash],
  );

  const ownedAmpoules = useMemo(
    () =>
      stash.filter(
        (item) =>
          item.quantity > 0 &&
          getGeneAmpouleOwnerDefinitionId(item.weaponMaster.id) !== null,
      ),
    [stash],
  );

  useEffect(() => {
    if (
      selectedAmpouleId &&
      !ownedAmpoules.some((a) => a.weaponMaster.id === selectedAmpouleId)
    ) {
      setSelectedAmpouleId("");
    }
  }, [ownedAmpoules, selectedAmpouleId]);

  const activeSlotGeneId = slots[selectedSlotIndex];
  const activeSlotGene = activeSlotGeneId
    ? getGeneById(activeSlotGeneId)
    : undefined;

  const hasCharacterError = characterQuery.isError;
  const hasStashError = stashQuery.isError;
  const hasCreditsError = creditsQuery.isError;
  const isStashUnavailable = stashQuery.isPending || hasStashError;
  const isCreditsUnavailable = creditsQuery.isPending || hasCreditsError;
  const hasAnyQueryError =
    hasCharacterError || hasStashError || hasCreditsError;
  const isRetryingQueries =
    (hasCharacterError && characterQuery.isFetching) ||
    (hasStashError && stashQuery.isFetching) ||
    (hasCreditsError && creditsQuery.isFetching);

  const toast = useToast();
  const handleRetryQueriesRef = useRef(() => {
    if (hasCharacterError) void characterQuery.refetch();
    if (hasStashError) void stashQuery.refetch();
    if (hasCreditsError) void creditsQuery.refetch();
  });
  handleRetryQueriesRef.current = () => {
    if (hasCharacterError) void characterQuery.refetch();
    if (hasStashError) void stashQuery.refetch();
    if (hasCreditsError) void creditsQuery.refetch();
  };

  const queryErrorMessage = hasCharacterError
    ? "생존자 조회 실패"
    : hasStashError && hasCreditsError
      ? "보관함·크레딧 조회 실패"
      : hasStashError
        ? "보관함 조회 실패"
        : "크레딧 조회 실패";

  useEffect(() => {
    if (!hasAnyQueryError) {
      toast.dismissByKey(LAB_RECOVERY_TOAST_KEY);
      return;
    }
    toast.negative(queryErrorMessage, {
      dedupeKey: LAB_RECOVERY_TOAST_KEY,
      persistent: true,
      actionLabel: isRetryingQueries ? "확인 중" : "다시 시도",
      onAction: () => handleRetryQueriesRef.current(),
    });
  }, [hasAnyQueryError, isRetryingQueries, queryErrorMessage, toast]);

  useEffect(() => {
    return () => {
      toast.dismissByKey(LAB_RECOVERY_TOAST_KEY);
    };
  }, [toast]);

  const canReroll =
    Boolean(character) &&
    !character?.isRaiding &&
    !isCreditsUnavailable &&
    !isStashUnavailable &&
    slots.length > 0 &&
    !pendingReroll &&
    credits >= GENE_REROLL_CREDIT_COST &&
    biogelQty >= GENE_REROLL_MATERIAL_QTY &&
    !rerollGene.isPending &&
    !commitGene.isPending;

  const biogelName =
    getCatalogItemById(GENE_REROLL_MATERIAL_ID)?.name ?? "멸균 생체 젤";

  const handleSearchBiogelMarket = () => {
    void navigate({
      to: "/base/market",
      search: {
        q: biogelName,
        category: "MATERIAL",
        tab: "AUCTIONS",
      },
    });
  };

  return (
    <BaseScreen
      title="연구소"
      portraitSrc={yoonPortrait}
      headerExtra={
        <>
          <span className={baseStyles.headerChip}>
            <span className={baseStyles.headerChipLabel}>CR</span>
            {isCreditsUnavailable ? "-" : credits.toLocaleString()}
          </span>
          <span className={baseStyles.headerChip}>
            <span className={baseStyles.headerChipLabel}>생체 젤</span>
            {isStashUnavailable ? "-" : biogelQty}
          </span>
          <span className={baseStyles.headerChip}>
            <span className={baseStyles.headerChipLabel}>앰플</span>
            {isStashUnavailable
              ? "-"
              : ownedAmpoules.reduce((acc, item) => acc + item.quantity, 0)}
          </span>
        </>
      }
    >
      <div className={styles.topBar}>
        <div className={styles.npcMeta}>
          <strong className={styles.npcName}>
            {character?.displayName ??
              (characterQuery.isLoading
                ? "불러오는 중..."
                : hasCharacterError
                  ? "조회 실패"
                  : "생존자 미선택")}
          </strong>
          {character && (
            <div className={styles.statsSummary}>
              <span>
                {STAT_LABELS.hp} {character.maxHp}
              </span>
              <span>
                {STAT_LABELS.stamina} {character.maxStamina}(+
                {character.staminaRegen})
              </span>
              <span>
                {STAT_LABELS.fatigue} {character.maxFatigue}
              </span>
              <span>
                {STAT_LABELS.weight} {character.maxWeight}kg
              </span>
            </div>
          )}
        </div>
      </div>

      {characterQuery.isLoading ? (
        <p className={styles.npcSubtitle}>생존자 정보를 불러오는 중입니다.</p>
      ) : !character ? (
        !hasCharacterError && (
          <p className={styles.npcSubtitle}>선택된 생존자가 없습니다.</p>
        )
      ) : slots.length === 0 ? (
        <div className={styles.panel}>
          <p className={styles.npcSubtitle}>
            {initGenes.isPending
              ? "유전자 서열을 분석하는 중입니다..."
              : "생존자 유전자 서열이 아직 초기화되지 않았습니다."}
          </p>
          <button
            type="button"
            className={styles.primaryCta}
            disabled={initGenes.isPending || character.isRaiding}
            onClick={() => initGenes.mutate(character.id)}
          >
            유전자 서열 분석
          </button>
        </div>
      ) : (
        <div className={styles.workspace}>
          <section className={styles.panel} aria-label="유전자 슬롯 10개">
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>
                유전자 슬롯 ({slots.length})
              </h2>
              <span className={styles.capCounters}>
                희귀 {gradeCounts.RARE}/{GENE_GRADE_CAPS.RARE} · 특급{" "}
                {gradeCounts.EPIC}/{GENE_GRADE_CAPS.EPIC}
              </span>
            </div>
            <div className={styles.slotGrid}>
              {slots.map((geneId, idx) => {
                const gene = getGeneById(geneId);
                const isSelected = selectedSlotIndex === idx;
                return (
                  <button
                    key={`${idx}-${geneId}`}
                    type="button"
                    className={styles.slotCard({ selected: isSelected })}
                    disabled={
                      Boolean(pendingReroll) && pendingReroll?.slotIndex !== idx
                    }
                    onClick={() => setSelectedSlotIndex(idx)}
                  >
                    <div className={styles.slotHeader}>
                      <span className={styles.slotIndex}>
                        #{String(idx + 1).padStart(2, "0")}
                      </span>
                      <div className={styles.badgeRow}>
                        {gene?.pool === "UNIQUE" && (
                          <span className={styles.uniqueBadge}>고유</span>
                        )}
                        {gene && (
                          <span
                            className={styles.gradeBadge({ grade: gene.grade })}
                          >
                            {GENE_GRADE_LABELS[gene.grade]}
                          </span>
                        )}
                      </div>
                    </div>
                    <strong className={styles.geneName}>
                      {gene?.name ?? geneId}
                    </strong>
                    <p className={styles.geneSummary}>{gene?.summary ?? ""}</p>
                  </button>
                );
              })}
            </div>
          </section>

          <section className={styles.panel} aria-label="유전자 재조합 제어">
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>
                슬롯 #{String(selectedSlotIndex + 1).padStart(2, "0")} 재조합
              </h2>
            </div>

            {activeSlotGene && (
              <div className={styles.inspectorBox}>
                <div className={styles.slotHeader}>
                  <strong className={styles.geneName}>
                    {activeSlotGene.name}
                  </strong>
                  <div className={styles.badgeRow}>
                    {activeSlotGene.pool === "UNIQUE" && (
                      <span className={styles.uniqueBadge}>고유</span>
                    )}
                    <span
                      className={styles.gradeBadge({
                        grade: activeSlotGene.grade,
                      })}
                    >
                      {GENE_GRADE_LABELS[activeSlotGene.grade]}
                    </span>
                  </div>
                </div>
                <p className={styles.geneSummary}>{activeSlotGene.summary}</p>
              </div>
            )}

            {pendingReroll ? (
              <>
                <div className={styles.candidateList}>
                  {pendingReroll.candidateGeneIds.map((candidateId) => {
                    const candidate = getGeneById(candidateId);
                    if (!candidate) return null;
                    return (
                      <div key={candidateId} className={styles.candidateCard}>
                        <div className={styles.slotHeader}>
                          <strong className={styles.geneName}>
                            {candidate.name}
                          </strong>
                          <div className={styles.badgeRow}>
                            {candidate.pool === "UNIQUE" && (
                              <span className={styles.uniqueBadge}>고유</span>
                            )}
                            <span
                              className={styles.gradeBadge({
                                grade: candidate.grade,
                              })}
                            >
                              {GENE_GRADE_LABELS[candidate.grade]}
                            </span>
                          </div>
                        </div>
                        <p className={styles.geneSummary}>
                          {candidate.summary}
                        </p>
                        <button
                          type="button"
                          className={styles.primaryCta}
                          disabled={commitGene.isPending}
                          aria-label={`${candidate.name} 유전자 적용`}
                          onClick={() =>
                            commitGene.mutate({
                              characterId: character.id,
                              chosenGeneId: candidateId,
                            })
                          }
                        >
                          이 유전자 적용
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={commitGene.isPending}
                  onClick={() =>
                    commitGene.mutate({
                      characterId: character.id,
                      chosenGeneId: null,
                    })
                  }
                >
                  기존 유전자 유지
                </button>
              </>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="gene-ampoule-select"
                    className={styles.fieldLabel}
                  >
                    유전자 앰플 이식 (선택)
                  </label>
                  <select
                    id="gene-ampoule-select"
                    className={styles.ampouleSelect}
                    value={selectedAmpouleId}
                    onChange={(e) => setSelectedAmpouleId(e.target.value)}
                  >
                    <option value="">
                      미사용 (현재 생존자 고유 + 공통 풀)
                    </option>
                    {ownedAmpoules.map((item) => (
                      <option
                        key={item.weaponMaster.id}
                        value={item.weaponMaster.id}
                      >
                        {item.weaponMaster.name} (보유 {item.quantity})
                      </option>
                    ))}
                  </select>
                </div>

                <div className={styles.costRow}>
                  <span>비용: {GENE_REROLL_CREDIT_COST} CR</span>
                  <span>·</span>
                  <span>
                    {biogelName} {GENE_REROLL_MATERIAL_QTY}개
                  </span>
                  {selectedAmpouleId && (
                    <>
                      <span>·</span>
                      <span>앰플 1개</span>
                    </>
                  )}
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={handleSearchBiogelMarket}
                    aria-label={`${biogelName} 거래소 검색`}
                  >
                    거래소 검색
                  </button>
                </div>

                <button
                  type="button"
                  className={styles.primaryCta}
                  disabled={!canReroll}
                  onClick={() =>
                    rerollGene.mutate({
                      characterId: character.id,
                      slotIndex: selectedSlotIndex,
                      ampouleItemId: selectedAmpouleId || null,
                    })
                  }
                >
                  {rerollGene.isPending
                    ? "유전자 추출 중..."
                    : "유전자 재조합 (후보 3종)"}
                </button>
              </>
            )}
          </section>
        </div>
      )}
    </BaseScreen>
  );
}
