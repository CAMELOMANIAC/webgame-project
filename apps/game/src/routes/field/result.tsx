import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  formatRaidTime,
  type RaidCombatRecord,
  type RaidSettlementSummary,
} from "@webgame/types";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { motion, useReducedMotion } from "motion/react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

import { resolveItemImageSrc } from "@/assets/items";
import { selectedUserIdAtom } from "@/atoms/authAtom";
import {
  currentNodeIdAtom,
  playerCoordsAtom,
  type RaidEndStatus,
  raidOutroAtom,
  unacknowledgedRaidResultsAtom,
} from "@/atoms/raidAtom";
import { WebGLCanvasErrorBoundary } from "@/components/common/WebGLCanvasErrorBoundary";
import { page } from "@/styles/theme.css";
import { API_BASE_URL, apiFetch } from "@/utils/api";
import { lastRaidSummaryKey } from "@/utils/hooks/raidSessionUtils";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { useToast } from "@/utils/hooks/useToast";
import { readApiResponse } from "@/utils/request";
import { useRaidOutroSequence } from "@/utils/useRaidOutroSequence";

import * as styles from "./result.css";

const FIELD_RESULT_RECOVERY_TOAST_KEY = "field-result-summary-recovery";

export const Route = createFileRoute("/field/result")({
  component: RaidResultRoute,
});

const RaidOutroBackdrop = lazy(() =>
  import("@/components/field/RaidOutro").then((module) => ({
    default: module.RaidOutroBackdrop,
  })),
);

const results = {
  EXTRACTED: {
    title: "탈출 성공",
    itemSectionTitle: "회수 전리품",
    emptyItemsLabel: "회수한 물품 없음",
  },
  DEAD: {
    title: "탐사 실패",
    itemSectionTitle: "소실 장비·물품",
    emptyItemsLabel: "소실된 물품 없음",
  },
} satisfies Record<
  RaidEndStatus,
  {
    title: string;
    itemSectionTitle: string;
    emptyItemsLabel: string;
  }
>;

const OUTCOME_LABELS: Record<RaidCombatRecord["outcome"], string> = {
  WIN: "승리",
  RETREAT: "후퇴",
  LOSS: "패배",
};

const PREVIEW_ITEM_LIMIT = 4;

export interface RaidResultPanelProps {
  result: RaidEndStatus;
  characterDisplayName?: string;
  summary: RaidSettlementSummary | null | undefined;
  isSummaryLoading: boolean;
  isSummaryError: boolean;
  isSummaryFetching: boolean;
  onReturn: () => void;
  defaultAllItemsVisible?: boolean;
  defaultItemsExpanded?: boolean;
  defaultCombatExpanded?: boolean;
}

export function RaidResultPanel({
  result,
  characterDisplayName,
  summary,
  isSummaryLoading,
  isSummaryError,
  isSummaryFetching,
  onReturn,
  defaultAllItemsVisible = false,
  defaultItemsExpanded = true,
  defaultCombatExpanded,
}: RaidResultPanelProps) {
  const [isItemsExpanded, setIsItemsExpanded] = useState(defaultItemsExpanded);
  const [isAllItemsVisible, setIsAllItemsVisible] = useState(
    defaultAllItemsVisible,
  );
  const [combatExpandedOverride, setCombatExpandedOverride] = useState<
    boolean | null
  >(defaultCombatExpanded ?? null);

  const isDead = result === "DEAD";
  const { title, itemSectionTitle, emptyItemsLabel } = results[result];
  const matchedSummary = summary?.status === result ? summary : null;
  const items = isDead
    ? (matchedSummary?.lostItems ?? [])
    : (matchedSummary?.recoveredItems ?? []);
  const totalValue = isDead
    ? (matchedSummary?.totalLostValue ?? 0)
    : (matchedSummary?.totalRecoveredValue ?? 0);
  const combatRecords = matchedSummary?.combatRecords ?? [];

  const isItemsForceOpen = isSummaryLoading || isSummaryError;
  const effectiveItemsExpanded = isItemsForceOpen || isItemsExpanded;
  const hiddenItemCount = Math.max(0, items.length - PREVIEW_ITEM_LIMIT);
  const visibleItems = isAllItemsVisible
    ? items
    : items.slice(0, PREVIEW_ITEM_LIMIT);

  const effectiveCombatExpanded =
    combatExpandedOverride ?? (items.length === 0 && combatRecords.length > 0);

  return (
    <section className={styles.panel}>
      <div className={styles.panelBody}>
        <div className={styles.headerBlock}>
          <h1
            className={styles.title({
              tone: isDead ? "negative" : "positive",
            })}
          >
            {title}
          </h1>
          {matchedSummary?.missionRecovered && !isDead && (
            <span
              className={styles.missionStatusTag}
              data-testid="mission-recovered-badge"
            >
              임무 회수
            </span>
          )}
        </div>

        <div className={styles.summaryGrid}>
          <div className={styles.summaryCell}>
            <span className={styles.cellLabel}>생존자</span>
            <span className={styles.cellValue()}>
              {characterDisplayName ?? "—"}
            </span>
          </div>
          <div className={styles.summaryCell}>
            <span className={styles.cellLabel}>경과 시간</span>
            <span className={styles.cellValue()}>
              {matchedSummary
                ? formatRaidTime(matchedSummary.elapsedMinutes)
                : "—"}
            </span>
          </div>
          <div className={styles.summaryCell}>
            <span className={styles.cellLabel}>교전 / 처치</span>
            <span className={styles.cellValue()}>
              {matchedSummary
                ? `${matchedSummary.encountersCount}회 / ${matchedSummary.defeatedCount}처치`
                : "—"}
            </span>
          </div>
          <div className={styles.summaryCell}>
            <span className={styles.cellLabel}>
              {isDead ? "소실 가치" : "회수 가치"}
            </span>
            <span
              className={styles.cellValue({
                tone: isDead ? "negative" : "positive",
              })}
            >
              {matchedSummary
                ? `${isDead ? "-" : "+"}${totalValue.toLocaleString()} CR`
                : "—"}
            </span>
          </div>
        </div>

        <div className={styles.sectionBox} data-testid="result-items-section">
          <button
            type="button"
            className={styles.sectionHeaderBtn}
            aria-expanded={effectiveItemsExpanded}
            disabled={isItemsForceOpen}
            onClick={() => {
              if (isItemsForceOpen) return;
              setIsItemsExpanded((prev) => !prev);
            }}
          >
            <span className={styles.sectionTitle}>{itemSectionTitle}</span>
            <span
              className={
                isSummaryError && !isSummaryFetching
                  ? `${styles.sectionMeta} ${styles.sectionMetaNegative}`
                  : styles.sectionMeta
              }
            >
              {isSummaryLoading || (isSummaryError && isSummaryFetching)
                ? "조회 중"
                : isSummaryError
                  ? "조회 실패"
                  : `${items.length}종 ${effectiveItemsExpanded ? "▾" : "▸"}`}
            </span>
          </button>

          {effectiveItemsExpanded &&
            (isSummaryLoading ? (
              <div
                className={styles.loadingRow}
                role="status"
                aria-live="polite"
              >
                정산 기록을 불러오는 중입니다.
              </div>
            ) : isSummaryError ? (
              <div className={styles.emptyRow}>
                정산 기록을 불러오지 못했습니다.
              </div>
            ) : items.length > 0 ? (
              <>
                {visibleItems.map((item) => {
                  const imgSrc = resolveItemImageSrc(
                    item.weaponMasterId,
                    item.iconKey,
                  );
                  return (
                    <div key={item.weaponMasterId} className={styles.itemRow}>
                      <div className={styles.itemMain}>
                        {imgSrc && (
                          <img
                            src={imgSrc}
                            alt={item.name}
                            className={styles.itemThumb}
                          />
                        )}
                        <span className={styles.itemName}>{item.name}</span>
                        <span className={styles.itemQty}>×{item.quantity}</span>
                      </div>
                      <span
                        className={styles.itemValue({
                          tone: isDead ? "negative" : "positive",
                        })}
                      >
                        {isDead ? "-" : "+"}
                        {item.totalValue.toLocaleString()} CR
                      </span>
                    </div>
                  );
                })}
                {hiddenItemCount > 0 && (
                  <button
                    type="button"
                    className={styles.showMoreBtn}
                    onClick={() => setIsAllItemsVisible((prev) => !prev)}
                  >
                    {isAllItemsVisible
                      ? "접기"
                      : `더 보기 (+${hiddenItemCount}종)`}
                  </button>
                )}
              </>
            ) : (
              <div className={styles.emptyRow}>{emptyItemsLabel}</div>
            ))}
        </div>

        {combatRecords.length > 0 && (
          <div
            className={styles.sectionBox}
            data-testid="result-combat-section"
          >
            <button
              type="button"
              className={styles.sectionHeaderBtn}
              aria-expanded={effectiveCombatExpanded}
              onClick={() =>
                setCombatExpandedOverride(!effectiveCombatExpanded)
              }
            >
              <span className={styles.sectionTitle}>교전 기록</span>
              <span className={styles.sectionMeta}>
                {combatRecords.length}건 {effectiveCombatExpanded ? "▾" : "▸"}
              </span>
            </button>

            {effectiveCombatExpanded &&
              combatRecords.map((record, index) => (
                <div
                  key={`${record.timeMinutes}-${record.enemyName}-${index}`}
                  className={styles.combatRow}
                >
                  <div className={styles.combatMain}>
                    <span className={styles.combatTime}>
                      {formatRaidTime(record.timeMinutes)}
                    </span>
                    <span className={styles.combatName}>
                      {record.enemyName}
                    </span>
                    <span className={styles.combatSub}>
                      {record.enemyKind === "GHOST"
                        ? "고스트"
                        : (record.faction ?? "NPC")}
                    </span>
                  </div>
                  <span
                    className={styles.outcomeTag({ outcome: record.outcome })}
                  >
                    {OUTCOME_LABELS[record.outcome]}
                  </span>
                </div>
              ))}
          </div>
        )}
      </div>

      <div
        className={styles.stickyActionBar}
        data-testid="result-sticky-action-bar"
      >
        <button
          type="button"
          className={styles.returnButton}
          onClick={onReturn}
        >
          거점으로 돌아가기
        </button>
      </div>
    </section>
  );
}

function RaidResultRoute() {
  const navigate = useNavigate();
  const userId = useAtomValue(selectedUserIdAtom);
  const [raidResults, setRaidResults] = useAtom(unacknowledgedRaidResultsAtom);
  const characterQuery = useGetCharacter();
  const characterData = characterQuery.data;
  const characterId = characterData?.raw.id;

  const result = userId ? raidResults[userId] : undefined;

  // 종료 연출은 탐사 종료 직후(위치 기록이 있을 때)에만 재생한다. 새로고침 복구 시에는 생략
  const outro = useAtomValue(raidOutroAtom);
  const setOutro = useSetAtom(raidOutroAtom);
  const setCurrentNodeId = useSetAtom(currentNodeIdAtom);
  const setPlayerCoords = useSetAtom(playerCoordsAtom);
  const reduceMotion = useReducedMotion();
  const [hadOutro] = useState(outro !== null);
  const playOutro = hadOutro && !reduceMotion;
  const { stage, skip } = useRaidOutroSequence(playOutro);
  const showPanel = stage === "panel";

  const toast = useToast();
  const {
    data: summary,
    isPending: isSummaryPending,
    isError: isSummaryQueryError,
    isFetching: isSummaryQueryFetching,
    refetch: refetchSummary,
  } = useQuery<RaidSettlementSummary | null>({
    queryKey: lastRaidSummaryKey(userId, characterId),
    enabled: Boolean(userId && characterId && result),
    staleTime: 60_000,
    queryFn: async () => {
      const payload = await readApiResponse<{
        summary: RaidSettlementSummary | null;
      }>(
        await apiFetch(
          `${API_BASE_URL}/character/${characterId}/raid/last-summary`,
        ),
      );
      return payload.summary;
    },
  });

  const isSummaryError =
    Boolean(result && userId) &&
    (characterQuery.isError || isSummaryQueryError);
  const isSummaryFetching = characterQuery.isFetching || isSummaryQueryFetching;

  const handleRetrySummaryRef = useRef(() => {
    if (characterQuery.isError || !characterId) {
      void characterQuery.refetch();
      return;
    }
    void refetchSummary();
  });
  handleRetrySummaryRef.current = () => {
    if (characterQuery.isError || !characterId) {
      void characterQuery.refetch();
      return;
    }
    void refetchSummary();
  };

  useEffect(() => {
    if (!isSummaryError) {
      toast.dismissByKey(FIELD_RESULT_RECOVERY_TOAST_KEY);
      return;
    }
    toast.negative("정산 기록 조회 실패", {
      dedupeKey: FIELD_RESULT_RECOVERY_TOAST_KEY,
      persistent: true,
      actionLabel: isSummaryFetching ? "조회 중" : "다시 시도",
      onAction: () => handleRetrySummaryRef.current(),
    });
  }, [isSummaryError, isSummaryFetching, toast]);

  useEffect(() => {
    return () => {
      toast.dismissByKey(FIELD_RESULT_RECOVERY_TOAST_KEY);
    };
  }, [toast]);

  if (!result || !userId) {
    return null;
  }

  const isSummaryLoading =
    characterQuery.isLoading || (Boolean(characterId) && isSummaryPending);
  const handleReturn = () => {
    setRaidResults((prev) => {
      const remaining = { ...prev };
      delete remaining[userId];
      return remaining;
    });
    setCurrentNodeId(0);
    setPlayerCoords(null);
    setOutro(null);
    void navigate({ to: "/base", replace: true });
  };

  return (
    <div className={styles.outroRoot}>
      {playOutro && (
        <WebGLCanvasErrorBoundary variant="silent">
          <Suspense fallback={null}>
            <RaidOutroBackdrop result={result} stage={stage} onSkip={skip} />
          </Suspense>
        </WebGLCanvasErrorBoundary>
      )}
      <div
        className={page}
        style={{
          paddingBottom: 0,
          overflowY: "auto",
          position: "relative",
          zIndex: 1,
          ...(playOutro
            ? {
                backgroundColor: "transparent",
                pointerEvents: showPanel ? "auto" : "none",
              }
            : {}),
        }}
      >
        <motion.div
          className={styles.wrapper}
          initial={false}
          animate={showPanel ? { y: 0, opacity: 1 } : { y: 160, opacity: 0 }}
          transition={{ duration: 0.55, ease: [0.2, 0.9, 0.3, 1] }}
        >
          <RaidResultPanel
            result={result}
            characterDisplayName={characterData?.raw.displayName}
            summary={summary}
            isSummaryLoading={isSummaryLoading}
            isSummaryError={isSummaryError}
            isSummaryFetching={isSummaryFetching}
            onReturn={handleReturn}
          />
        </motion.div>
      </div>
    </div>
  );
}
