import {
  skipToken,
  useIsMutating,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  calculateEntryDelayMinutes,
  calculateLiveBaseRecovery,
  calculateLoadoutTotalValue,
  CENTRAL_EXTRACTION_NODE_ID,
  formatRaidTime,
  MAP_DISTRICTS,
} from "@webgame/types";
import { useAtomValue, useSetAtom } from "jotai";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import { clearCombatPlaybackStateAtom } from "@/atoms/combatProjectionAtom";
import {
  currentNodeIdAtom,
  isCombatAtom,
  isNavigatingAtom,
  playerCoordsAtom,
  shortestPathAtom,
  targetNodeIdAtom,
} from "@/atoms/raidAtom";
import { QueryRecoveryPanel } from "@/components/common/QueryRecoveryPanel";
import * as baseStyles from "@/components/lobby/BaseScreen.css";
import CharacterCollection from "@/components/lobby/CharacterCollection";
import { LoadoutEditor } from "@/components/lobby/LoadoutEditor";
import { page } from "@/styles/theme.css";
import { serializeLoadoutSlots } from "@/utils/characterData";
import { useStartRaid } from "@/utils/hooks/raidSessionUtils";
import {
  type RecoverableCharacter,
  useBaseRecovery,
} from "@/utils/hooks/useBaseRecovery";
import {
  characterKey,
  useCharacterCollectionActions,
  useCharacterRoster,
} from "@/utils/hooks/useCharacterCollection";
import {
  type CharacterData,
  createCharacterQueryOptions,
  useGetCharacter,
} from "@/utils/hooks/useGetCharacter";
import { type StashItemResponse, useGetStash } from "@/utils/hooks/useGetStash";
import { useJournal } from "@/utils/hooks/useJournal";
import { useQueryErrorToast } from "@/utils/hooks/useQueryErrorToast";
import { useRaidRules } from "@/utils/hooks/useRaidRules";
import { useResultToast } from "@/utils/hooks/useResultToast";
import { inventoryMutationKey } from "@/utils/inventoryCache";
import {
  applyConsumableUseToDraft,
  mergeRecoveredIntoStash,
} from "@/utils/loadoutDraft";
import { getLocalizedErrorMessage } from "@/utils/request";
import { useStagingEntryDetails } from "@/utils/stagingEntryDetails";
import {
  evaluateStagingReadiness,
  resolveStagingQuestAnnotations,
  type StagingReadinessWarning,
} from "@/utils/stagingReadiness";
import { formatFoodBuffLabel, STAT_LABELS } from "@/utils/uiCopy";

import { nodes as mapNodes } from "../../../../../packages/types/src/assets/map_graph.json";
import * as styles from "./staging.css";

const EMPTY_START_NODE_CANDIDATES: readonly number[] = [];

/** 구역 외곽선 전체(약 x -108~1670, y -56~694)에 마커 여백을 더한 진입 지도 범위 */
const ENTRY_MAP_VIEWBOX = { x: -140, y: -90, width: 1850, height: 820 };

const STAGING_TOTAL_STEPS = 3;

const STAGING_STEP_LABELS: Record<1 | 2 | 3, string> = {
  1: "생존자 선택",
  2: "장비 선택",
  3: "진입 지점 선택",
};

function entryMapPosition(point: { x: number; y: number }) {
  return {
    left: `${((point.x - ENTRY_MAP_VIEWBOX.x) / ENTRY_MAP_VIEWBOX.width) * 100}%`,
    top: `${((point.y - ENTRY_MAP_VIEWBOX.y) / ENTRY_MAP_VIEWBOX.height) * 100}%`,
  };
}

interface StagingLoadoutDraft {
  characterData: CharacterData;
  stash: StashItemResponse[];
}

interface StagingStep1CtaProps {
  character: RecoverableCharacter | undefined;
  effectiveSelectedId: string | null;
  isStep1Pending: boolean;
  isRosterPending: boolean;
  onProceed: () => void;
}

function StagingStep1Cta({
  character,
  effectiveSelectedId,
  isStep1Pending,
  isRosterPending,
  onProceed,
}: StagingStep1CtaProps) {
  const initialRecovery = character
    ? calculateLiveBaseRecovery({
        hp: character.hp,
        maxHp: character.maxHp,
        fatigue: character.fatigue,
        maxFatigue: character.maxFatigue,
        isRaiding: character.isRaiding,
        returnedAt: character.returnedAt,
        serverTime: character.serverTime,
        elapsedSinceResponseMs: 0,
      })
    : null;
  const needsRecoveryTick = Boolean(
    initialRecovery && initialRecovery.hp <= 0 && initialRecovery.isRecovering,
  );
  const liveRecovery = useBaseRecovery(needsRecoveryTick ? character : null);
  const currentHp = needsRecoveryTick
    ? liveRecovery.hp
    : (initialRecovery?.hp ?? 0);

  const canProceedStep1 = Boolean(effectiveSelectedId && currentHp > 0);
  const step1CtaLabel = isStep1Pending
    ? "선택 반영 중…"
    : canProceedStep1
      ? "장비 선택 →"
      : !effectiveSelectedId
        ? isRosterPending
          ? "생존자 불러오는 중…"
          : "생존자를 선택하세요"
        : "체력 회복 필요 · 다른 생존자 선택";

  return (
    <button
      type="button"
      disabled={!canProceedStep1 || isStep1Pending}
      className={styles.floatingCtaButton}
      onClick={() => {
        if (!canProceedStep1 || isStep1Pending) return;
        onProceed();
      }}
    >
      {step1CtaLabel}
    </button>
  );
}

interface StagingStep2VitalsProps {
  character: CharacterData["raw"];
}

function StagingStep2Vitals({ character }: StagingStep2VitalsProps) {
  const liveRecovery = useBaseRecovery(character);
  const readiness = useMemo(
    () =>
      evaluateStagingReadiness({
        character,
        liveHp: liveRecovery.hp,
        liveFatigue: liveRecovery.fatigue,
      }),
    [character, liveRecovery.hp, liveRecovery.fatigue],
  );
  const activeFoodBuffLabel = formatFoodBuffLabel(character.activeFoodBuff);

  return (
    <div className={styles.vitalsPanel} aria-label="생존자 출격 상태">
      <div className={styles.vitalsGrid}>
        <div className={styles.vitalCell}>
          <span className={styles.vitalLabel}>{STAT_LABELS.hp}</span>
          <span
            className={styles.vitalValue({
              tone: liveRecovery.hp < character.maxHp ? "negative" : "positive",
            })}
          >
            {liveRecovery.hp}/{character.maxHp}
          </span>
        </div>
        <div className={styles.vitalCell}>
          <span className={styles.vitalLabel}>ENG ({STAT_LABELS.fatigue})</span>
          <span
            className={styles.vitalValue({
              tone: readiness.warnings.some((w) => w.code === "LOW_FATIGUE")
                ? "negative"
                : "positive",
            })}
          >
            {liveRecovery.fatigue}/{character.maxFatigue}
          </span>
        </div>
        <div className={styles.vitalCell}>
          <span className={styles.vitalLabel}>휴대 소모품</span>
          <span
            className={styles.vitalValue({
              tone: readiness.consumableCount === 0 ? "negative" : "default",
            })}
          >
            {readiness.consumableCount}개
          </span>
        </div>
      </div>
      {activeFoodBuffLabel && (
        <div className={styles.vitalBuffRow}>
          <span>식량 효과 활성</span>
          <span>{activeFoodBuffLabel}</span>
        </div>
      )}
    </div>
  );
}

export const Route = createFileRoute("/base/staging")({
  component: ExpeditionStagingScreen,
});

function ExpeditionStagingScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const selectedUserId = useAtomValue(selectedUserIdAtom);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedStartNodeId, setSelectedStartNodeId] = useState<number | null>(
    null,
  );
  const [isPreparingStep2, setIsPreparingStep2] = useState(false);
  const [step1Error, setStep1Error] = useState<string | null>(null);
  const [readinessWarnings, setReadinessWarnings] = useState<
    StagingReadinessWarning[] | null
  >(null);
  const readinessDialogRef = useRef<HTMLDialogElement>(null);
  const readinessTitleId = useId();
  const rosterQuery = useCharacterRoster();
  const { select } = useCharacterCollectionActions();
  const stagingSelectionKey = [
    "staging-selected-character",
    selectedUserId,
  ] as const;
  const { data: draftSelectedCharacterId } = useQuery<string>({
    queryKey: stagingSelectionKey,
    queryFn: skipToken,
    gcTime: 0,
  });
  const effectiveSelectedId =
    draftSelectedCharacterId ?? rosterQuery.data?.selectedCharacterId ?? null;
  const characterQuery = useGetCharacter(undefined, effectiveSelectedId, {
    enabled: step >= 2,
  });
  const stashQuery = useGetStash();
  const journalQuery = useJournal();
  const rulesQuery = useRaidRules();
  const startRaid = useStartRaid();

  const setNode = useSetAtom(currentNodeIdAtom);
  const setIsCombat = useSetAtom(isCombatAtom);
  const setIsNavigating = useSetAtom(isNavigatingAtom);
  const setTarget = useSetAtom(targetNodeIdAtom);
  const setPath = useSetAtom(shortestPathAtom);
  const setCoords = useSetAtom(playerCoordsAtom);
  const clearCombatPlaybackState = useSetAtom(clearCombatPlaybackStateAtom);

  const serverCharacterData = characterQuery.data;
  const draftKey = [
    "staging-loadout",
    selectedUserId,
    serverCharacterData?.raw.id,
  ];
  const { data: draft, dataUpdatedAt: draftUpdatedAt } =
    useQuery<StagingLoadoutDraft>({
      queryKey: draftKey,
      queryFn: skipToken,
      gcTime: 0,
    });
  const effectiveCharacterData = draft?.characterData ?? serverCharacterData;
  const effectiveStash = draft?.stash ?? stashQuery.data ?? [];
  const canEditLoadout = stashQuery.data !== undefined;
  const character = effectiveCharacterData?.raw;
  const isReadinessModalOpen = readinessWarnings !== null;

  useEffect(() => {
    const dialog = readinessDialogRef.current;
    if (!dialog) return;
    if (isReadinessModalOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return;
    }
    if (dialog.open) {
      dialog.close();
    }
  }, [isReadinessModalOpen]);

  const totalLoadoutValue = useMemo(() => {
    if (!effectiveCharacterData) return 0;
    return calculateLoadoutTotalValue(
      effectiveCharacterData.raw.equipment,
      effectiveCharacterData.raw.inventory,
    );
  }, [effectiveCharacterData]);

  const entryDelayMinutes = useMemo(
    () => calculateEntryDelayMinutes(totalLoadoutValue),
    [totalLoadoutValue],
  );

  const formattedEntryTime = formatRaidTime(entryDelayMinutes);

  const executeDeploy = () => {
    if (
      !character ||
      !effectiveCharacterData ||
      !canEditLoadout ||
      !rulesQuery.data ||
      startRaid.isPending
    )
      return;
    setReadinessWarnings(null);
    const loadout = draft
      ? serializeLoadoutSlots(effectiveCharacterData.raw)
      : undefined;

    startRaid.mutate(
      {
        characterId: character.id,
        entryNodeId: effectiveStartNodeId,
        loadout,
      },
      {
        onSuccess: ({ raid }) => {
          queryClient.setQueryData<CharacterData>(
            characterKey(selectedUserId, character.id),
            {
              ...effectiveCharacterData,
              raw: {
                ...effectiveCharacterData.raw,
                isRaiding: true,
                activeRaid: raid,
                activeRaidId: raid.id,
                currentNodeId: raid.currentNodeId,
              },
            },
          );
          queryClient.removeQueries({ queryKey: draftKey, exact: true });
          setNode(raid.currentNodeId);
          setIsCombat(false);
          setIsNavigating(false);
          setTarget(null);
          setPath([]);
          setCoords(null);
          clearCombatPlaybackState();
          void navigate({ to: "/field", replace: true });
        },
      },
    );
  };

  // 최종 배치 실행 (출격 전 준비 상태 검증 후 이상 시 확인 체크리스트 표시)
  const handleConfirmDeploy = () => {
    if (
      !character ||
      !effectiveCharacterData ||
      !canEditLoadout ||
      !rulesQuery.data ||
      startRaid.isPending
    )
      return;
    const syncedAtMs = Math.max(
      characterQuery.dataUpdatedAt,
      draft ? draftUpdatedAt : 0,
    );
    const liveRecovery = calculateLiveBaseRecovery({
      hp: character.hp,
      maxHp: character.maxHp,
      fatigue: character.fatigue,
      maxFatigue: character.maxFatigue,
      isRaiding: character.isRaiding,
      returnedAt: character.returnedAt,
      serverTime: character.serverTime,
      elapsedSinceResponseMs:
        syncedAtMs > 0 ? Math.max(0, Date.now() - syncedAtMs) : 0,
    });
    const evaluation = evaluateStagingReadiness({
      character,
      liveHp: liveRecovery.hp,
      liveFatigue: liveRecovery.fatigue,
    });
    if (evaluation.warnings.length > 0) {
      setReadinessWarnings(evaluation.warnings);
      return;
    }
    executeDeploy();
  };

  const isMutatingInventory =
    useIsMutating({ mutationKey: inventoryMutationKey(selectedUserId) }) > 0;
  const isStep1Pending = select.isPending || isPreparingStep2;
  const selectedRosterCharacter = rosterQuery.data?.characters.find(
    (entry) => entry.id === effectiveSelectedId,
  );

  const handleBack = () => {
    if (startRaid.isPending || isStep1Pending || isMutatingInventory) return;
    if (step === 3) {
      setStep(2);
    } else if (step === 2) {
      setStep(1);
    } else {
      queryClient.removeQueries({ queryKey: stagingSelectionKey, exact: true });
      void navigate({ to: "/base" });
    }
  };

  const handleProceedToStep2 = async () => {
    if (!selectedUserId || !effectiveSelectedId || isStep1Pending) return;
    setStep1Error(null);
    select.reset();
    setIsPreparingStep2(true);
    try {
      await queryClient.ensureQueryData(
        createCharacterQueryOptions(
          queryClient,
          selectedUserId,
          effectiveSelectedId,
        ),
      );
    } catch (error) {
      setStep1Error(
        error instanceof Error
          ? error.message
          : "생존자 정보를 불러오지 못했습니다.",
      );
      setIsPreparingStep2(false);
      return;
    }
    try {
      if (effectiveSelectedId !== rosterQuery.data?.selectedCharacterId) {
        await select.mutateAsync(effectiveSelectedId);
      }
      queryClient.removeQueries({ queryKey: stagingSelectionKey, exact: true });
      setStep(2);
    } catch {
      // select mutation errors are toasted globally by MutationCache
    } finally {
      setIsPreparingStep2(false);
    }
  };

  const defaultStartNodeId = rulesQuery.data?.startNodeId ?? 0;
  const startNodeCandidates =
    rulesQuery.data?.entryNodeIds ?? EMPTY_START_NODE_CANDIDATES;
  const extractionNodeId =
    rulesQuery.data?.extractionNodeIds[0] ?? CENTRAL_EXTRACTION_NODE_ID;
  const extractionNode = mapNodes[extractionNodeId];
  const effectiveStartNodeId =
    selectedStartNodeId !== null &&
    startNodeCandidates.includes(selectedStartNodeId)
      ? selectedStartNodeId
      : defaultStartNodeId;

  const entryDetails = useStagingEntryDetails({
    startNodeCandidates,
    extractionNodeId,
    fatigue: character?.fatigue,
  });

  const questAnnotations = useMemo(
    () =>
      resolveStagingQuestAnnotations({
        entryDetails,
        activeObjectives: journalQuery.data?.activeObjectives,
        fatigue: character?.fatigue,
      }),
    [entryDetails, journalQuery.data?.activeObjectives, character?.fatigue],
  );

  const selectedPathPoints = useMemo(
    () =>
      (
        entryDetails.find((entry) => entry.nodeId === effectiveStartNodeId)
          ?.path ?? []
      )
        .map((id) => mapNodes[id])
        .filter((node) => node !== undefined)
        .map((node) => `${node.x},${node.y}`)
        .join(" "),
    [entryDetails, effectiveStartNodeId],
  );

  const canDeploy = Boolean(character && canEditLoadout);
  useResultToast(step1Error, () => {
    setStep1Error(null);
  });
  useQueryErrorToast(stashQuery.error, {
    key: "staging-stash-error",
    fallbackMessage: "창고를 불러오지 못했습니다.",
    enabled: step === 2 && stashQuery.isError && !canEditLoadout,
    onRetry: () => void stashQuery.refetch(),
  });

  return (
    <div className={`${page} ${baseStyles.scrollPage}`}>
      <div className={styles.container}>
        {/* 상단 고정 텔레메트리 헤더 */}
        <header className={styles.headerTop}>
          <div className={styles.headerTitleGroup}>
            <button
              type="button"
              className={styles.backButton}
              onClick={handleBack}
              disabled={
                startRaid.isPending || isStep1Pending || isMutatingInventory
              }
              aria-label="이전 화면으로 이동"
            >
              <span className={styles.backArrow}>←</span>
            </button>
            <h1 className={styles.title}>원정 탐사 준비</h1>
          </div>
          <div className={styles.stepIndicator}>
            <span className={styles.stepDescription}>
              {STAGING_STEP_LABELS[step]}
            </span>
            <span
              className={styles.stepBadge}
              aria-label={`${step}단계 / 전체 ${STAGING_TOTAL_STEPS}단계`}
            >
              <span className={styles.stepNumber}>
                {String(step).padStart(2, "0")}
              </span>
              <span className={styles.stepTotal}>
                / {String(STAGING_TOTAL_STEPS).padStart(2, "0")}
              </span>
            </span>
          </div>
        </header>

        {/* STEP 1: 배치 생존자 선택 (Character Selection) */}
        {step === 1 && (
          <div className={styles.contentArea}>
            <CharacterCollection
              readOnly={false}
              title="준비된 생존자"
              commitMode="deferred"
              disabled={isStep1Pending}
              selectedCharacterId={effectiveSelectedId}
              onSelectCharacter={(characterId) => {
                setStep1Error(null);
                select.reset();
                queryClient.setQueryData<string>(
                  stagingSelectionKey,
                  characterId,
                );
              }}
            />
          </div>
        )}

        {/* STEP 2: 장비창 및 장비 선택 (Loadout & Inventory) */}
        {step === 2 && character && (
          <div className={styles.contentArea}>
            <StagingStep2Vitals character={character} />
            <LoadoutEditor
              characterData={effectiveCharacterData}
              isLoading={characterQuery.isLoading}
              isStashLoading={stashQuery.isLoading}
              stash={effectiveStash}
              disabled={
                !canEditLoadout || startRaid.isPending || isMutatingInventory
              }
              commitMode="deferred"
              onDraftChange={(nextCharacterData, nextStash) => {
                queryClient.setQueryData<StagingLoadoutDraft>(draftKey, {
                  characterData: nextCharacterData,
                  stash: nextStash,
                });
              }}
              onRecoveredToStash={(recoveredItems) => {
                queryClient.setQueryData<StagingLoadoutDraft>(
                  draftKey,
                  (current) =>
                    current && {
                      ...current,
                      stash: mergeRecoveredIntoStash(
                        current.stash,
                        current.characterData.raw.userId,
                        recoveredItems,
                      ),
                    },
                );
              }}
              onConsumableUsed={({
                source,
                weaponMasterId,
                slotIndex,
                result,
              }) => {
                queryClient.setQueryData<StagingLoadoutDraft>(
                  draftKey,
                  (current) => {
                    if (!current) return current;
                    return applyConsumableUseToDraft(
                      current.characterData,
                      current.stash,
                      {
                        source,
                        weaponMasterId,
                        slotIndex,
                        result,
                      },
                    );
                  },
                );
              }}
            />
          </div>
        )}

        {/* STEP 3: 진입 지점 선택 (Entry Point Selection) */}
        {step === 3 && character && (
          <div className={styles.contentArea}>
            {rulesQuery.isPending && <p>진입 지점을 불러오는 중입니다.</p>}
            {rulesQuery.isError && (
              <QueryRecoveryPanel
                title="진입 지점 정보를 불러오지 못했습니다."
                description={getLocalizedErrorMessage(rulesQuery.error)}
                retryLabel="진입 지점 다시 불러오기"
                isRetrying={rulesQuery.isFetching}
                onRetry={() => void rulesQuery.refetch()}
              />
            )}
            <div className={styles.entryMinimapWrap}>
              <svg
                viewBox={`${ENTRY_MAP_VIEWBOX.x} ${ENTRY_MAP_VIEWBOX.y} ${ENTRY_MAP_VIEWBOX.width} ${ENTRY_MAP_VIEWBOX.height}`}
                className={styles.entryMinimapSvg}
                role="img"
                aria-label="진입 지점 및 중앙 탈출구 미니맵"
              >
                {MAP_DISTRICTS.map((district) => (
                  <polygon
                    key={district.id}
                    className={styles.entryMinimapDistrict}
                    points={district.hull
                      .map((pt) => `${pt.x},${pt.y}`)
                      .join(" ")}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {selectedPathPoints && (
                  <polyline
                    className={styles.entryMinimapRoute}
                    points={selectedPathPoints}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {questAnnotations.questNodes.map((marker) => (
                  <circle
                    key={`quest-node-${marker.targetNodeId}`}
                    cx={marker.node.x}
                    cy={marker.node.y}
                    r={22}
                    className={styles.entryMinimapQuestNode}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
              {extractionNode && (
                <span
                  className={styles.entryMinimapExtraction}
                  style={entryMapPosition(extractionNode)}
                >
                  탈출구
                </span>
              )}
              {questAnnotations.questNodes.map((marker) => {
                const leftPct =
                  ((marker.node.x - ENTRY_MAP_VIEWBOX.x) /
                    ENTRY_MAP_VIEWBOX.width) *
                  100;
                const topPct =
                  ((marker.node.y - ENTRY_MAP_VIEWBOX.y) /
                    ENTRY_MAP_VIEWBOX.height) *
                  100;
                const translateX =
                  leftPct < 20 ? "0%" : leftPct > 80 ? "-100%" : "-50%";
                const translateY = topPct < 20 ? "10px" : "calc(-100% - 8px)";
                return (
                  <span
                    key={`quest-chip-${marker.targetNodeId}`}
                    className={styles.entryMinimapQuestChip}
                    style={{
                      left: `${Math.min(96, Math.max(4, leftPct))}%`,
                      top: `${Math.min(94, Math.max(6, topPct))}%`,
                      transform: `translate(${translateX}, ${translateY})`,
                    }}
                    title={marker.objectives
                      .map((obj) => `${obj.title} (${obj.targetLabel})`)
                      .join(", ")}
                    aria-label={`활성 임무 목표: ${marker.targetLabel}`}
                  >
                    임무 · {marker.targetLabel}
                  </span>
                );
              })}
              {entryDetails.map(({ nodeId, node }, entryIndex) => {
                if (!node) return null;
                return (
                  <button
                    key={nodeId}
                    type="button"
                    tabIndex={-1}
                    disabled={startRaid.isPending}
                    className={styles.entryMinimapMarker({
                      selected: effectiveStartNodeId === nodeId,
                    })}
                    style={entryMapPosition(node)}
                    onClick={() => setSelectedStartNodeId(nodeId)}
                  >
                    {String(entryIndex + 1).padStart(2, "0")}
                  </button>
                );
              })}
            </div>

            <div
              className={styles.entryGrid}
              role="radiogroup"
              aria-label="진입 지점 선택"
            >
              {entryDetails.map(
                (
                  {
                    nodeId,
                    districtName,
                    travelMinutes,
                    fatigueCost,
                    materialNames,
                  },
                  entryIndex,
                ) => {
                  const isSelected = effectiveStartNodeId === nodeId;
                  const entryIndexCode = String(entryIndex + 1).padStart(
                    2,
                    "0",
                  );
                  const matchedQuests =
                    questAnnotations.matchedByEntryNodeId.get(nodeId) ?? [];
                  return (
                    <button
                      key={nodeId}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      disabled={startRaid.isPending}
                      className={styles.entryCard({
                        selected: isSelected,
                      })}
                      onClick={() => setSelectedStartNodeId(nodeId)}
                    >
                      <div className={styles.entryHeader}>
                        <div className={styles.entryTitleGroup}>
                          <span className={styles.entryCode}>
                            {entryIndexCode}
                          </span>
                          <span className={styles.entryName}>
                            {districtName} 진입점
                          </span>
                        </div>
                        <div className={styles.entryBadges}>
                          {matchedQuests.length > 0 && (
                            <span className={styles.entryQuestBadge}>
                              임무 목표
                              {matchedQuests.length > 1
                                ? ` · ${matchedQuests.length}`
                                : ""}
                            </span>
                          )}
                          {nodeId === defaultStartNodeId && (
                            <span className={styles.entryBadge}>기본 진입</span>
                          )}
                        </div>
                      </div>
                      <span className={styles.entryMeta}>
                        탈출구까지 +{formatRaidTime(travelMinutes)} · -
                        {fatigueCost} {STAT_LABELS.fatigue}
                      </span>
                      {materialNames.length > 0 && (
                        <span className={styles.entryMaterials}>
                          주요 재료: {materialNames.join(" · ")}
                        </span>
                      )}
                      {matchedQuests.length > 0 && (
                        <div className={styles.entryQuestList}>
                          {matchedQuests.map((quest) => (
                            <div
                              key={quest.questId}
                              className={styles.entryQuestItem}
                            >
                              <span className={styles.entryQuestTitle}>
                                임무: {quest.title} · {quest.targetLabel}
                              </span>
                              {quest.travelMinutesToTarget !== null && (
                                <span className={styles.entryQuestTime}>
                                  +{formatRaidTime(quest.travelMinutesToTarget)}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </button>
                  );
                },
              )}
            </div>
          </div>
        )}

        {/* 플로팅 하단 CTA 버튼 */}
        <AnimatePresence mode="wait">
          {step === 1 && (
            <motion.div
              key="staging-cta-step1"
              className={styles.floatingCtaContainer}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{
                type: "spring",
                stiffness: 420,
                damping: 32,
                mass: 0.8,
              }}
            >
              <StagingStep1Cta
                character={character ?? selectedRosterCharacter}
                effectiveSelectedId={effectiveSelectedId}
                isStep1Pending={isStep1Pending}
                isRosterPending={rosterQuery.isPending}
                onProceed={() => void handleProceedToStep2()}
              />
            </motion.div>
          )}
          {step === 2 && canDeploy && character && (
            <motion.div
              key="staging-cta-step2"
              className={styles.floatingCtaContainer}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{
                type: "spring",
                stiffness: 420,
                damping: 32,
                mass: 0.8,
              }}
            >
              <button
                type="button"
                disabled={isMutatingInventory}
                className={styles.floatingCtaButton}
                onClick={() => setStep(3)}
              >
                {isMutatingInventory
                  ? "저장 중…"
                  : `진입 지점 선택 → · ${formattedEntryTime} 투입`}
              </button>
            </motion.div>
          )}
          {step === 3 && canDeploy && character && (
            <motion.div
              key="staging-cta-step3"
              className={styles.floatingCtaContainer}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{
                type: "spring",
                stiffness: 420,
                damping: 32,
                mass: 0.8,
              }}
            >
              <button
                type="button"
                disabled={
                  !rulesQuery.data || startRaid.isPending || isMutatingInventory
                }
                className={styles.floatingCtaButton}
                onClick={handleConfirmDeploy}
              >
                {startRaid.isPending
                  ? "배치 중…"
                  : `탐사 배치 · ${formattedEntryTime} 투입`}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <dialog
        ref={readinessDialogRef}
        aria-labelledby={readinessTitleId}
        className={styles.readinessDialog}
        onClose={() => setReadinessWarnings(null)}
      >
        {readinessWarnings && (
          <div className={styles.readinessContent}>
            <div className={styles.readinessHeader}>
              <div className={styles.readinessTitleGroup}>
                <span className={styles.readinessBadge}>
                  출격 준비 경고 · {readinessWarnings.length}건
                </span>
                <h2 id={readinessTitleId} className={styles.readinessTitle}>
                  준비 미흡 상태로 배치하시겠습니까?
                </h2>
              </div>
              <button
                type="button"
                className={styles.readinessCloseBtn}
                aria-label="경고 닫기"
                onClick={() => setReadinessWarnings(null)}
              >
                ×
              </button>
            </div>
            <ul className={styles.readinessList}>
              {readinessWarnings.map((warning) => (
                <li key={warning.code} className={styles.readinessItem}>
                  <div className={styles.readinessItemBody}>
                    <span className={styles.readinessItemLabel}>
                      {warning.label}
                    </span>
                    <span className={styles.readinessItemDetail}>
                      {warning.detail}
                    </span>
                  </div>
                  <span className={styles.readinessTelemetry}>
                    {warning.telemetry}
                  </span>
                </li>
              ))}
            </ul>
            <div className={styles.readinessActions}>
              <button
                type="button"
                className={styles.readinessBackBtn}
                onClick={() => {
                  setReadinessWarnings(null);
                  setStep(2);
                }}
              >
                장비 선택으로 돌아가기
              </button>
              <button
                type="button"
                className={styles.readinessOverrideBtn}
                disabled={startRaid.isPending}
                onClick={executeDeploy}
              >
                {startRaid.isPending ? "배치 중…" : "경고 무시하고 강행 배치"}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
