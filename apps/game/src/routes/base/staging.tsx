import {
  skipToken,
  useIsMutating,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  calculateEntryDelayMinutes,
  calculateLoadoutTotalValue,
  CENTRAL_EXTRACTION_NODE_ID,
  formatRaidTime,
  getCatalogItemById,
  MAP_DISTRICTS,
} from "@webgame/types";
import { useAtomValue, useSetAtom } from "jotai";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import { battleLogAtom } from "@/atoms/globalAtom";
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
import { useBaseRecovery } from "@/utils/hooks/useBaseRecovery";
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
import { useQueryErrorToast } from "@/utils/hooks/useQueryErrorToast";
import { useRaidRules } from "@/utils/hooks/useRaidRules";
import { useRaidSession } from "@/utils/hooks/useRaidSession";
import { useResultToast } from "@/utils/hooks/useResultToast";
import { inventoryMutationKey } from "@/utils/inventoryCache";
import { mergeRecoveredIntoStash } from "@/utils/loadoutDraft";
import {
  estimatePathFatigueCost,
  estimatePathTravelMinutes,
  findShortestPath,
} from "@/utils/pathfinding";
import { getLocalizedErrorMessage } from "@/utils/request";
import { STAT_LABELS } from "@/utils/uiCopy";

import { nodes as mapNodes } from "../../../../../packages/types/src/assets/map_graph.json";
import * as styles from "./staging.css";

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
  const rulesQuery = useRaidRules();
  const { startRaid } = useRaidSession();

  const setNode = useSetAtom(currentNodeIdAtom);
  const setIsCombat = useSetAtom(isCombatAtom);
  const setIsNavigating = useSetAtom(isNavigatingAtom);
  const setTarget = useSetAtom(targetNodeIdAtom);
  const setPath = useSetAtom(shortestPathAtom);
  const setCoords = useSetAtom(playerCoordsAtom);
  const setBattleLog = useSetAtom(battleLogAtom);

  const serverCharacterData = characterQuery.data;
  const draftKey = [
    "staging-loadout",
    selectedUserId,
    serverCharacterData?.raw.id,
  ];
  const { data: draft } = useQuery<StagingLoadoutDraft>({
    queryKey: draftKey,
    queryFn: skipToken,
    gcTime: 0,
  });
  const effectiveCharacterData = draft?.characterData ?? serverCharacterData;
  const effectiveStash = draft?.stash ?? stashQuery.data ?? [];
  const canEditLoadout = stashQuery.data !== undefined;
  const character = effectiveCharacterData?.raw;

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

  // 최종 배치 실행 (이동/장착 변경사항을 배치 시작 요청과 함께 한 번에 전송)
  const handleConfirmDeploy = () => {
    if (
      !character ||
      !effectiveCharacterData ||
      !canEditLoadout ||
      !rulesQuery.data ||
      startRaid.isPending
    )
      return;
    const equipment = effectiveCharacterData.raw.equipment
      .filter((w) => w.weaponMaster !== null)
      .map((w) => ({
        weaponMasterId: w.weaponMaster!.id,
        slotIndex: w.slotIndex,
      }));
    const inventory = effectiveCharacterData.raw.inventory
      .filter((i) => i.weaponMaster !== null && i.quantity > 0)
      .map((i) => ({
        weaponMasterId: i.weaponMaster!.id,
        slotIndex: i.slotIndex,
        quantity: i.quantity,
      }));

    startRaid.mutate(
      {
        characterId: character.id,
        entryNodeId: effectiveStartNodeId,
        loadout: draft ? { equipment, inventory } : undefined,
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
          setBattleLog(null);
          void navigate({ to: "/field", replace: true });
        },
      },
    );
  };

  const isMutatingInventory =
    useIsMutating({ mutationKey: inventoryMutationKey(selectedUserId) }) > 0;
  const isStep1Pending = select.isPending || isPreparingStep2;
  const selectedRosterCharacter = rosterQuery.data?.characters.find(
    (entry) => entry.id === effectiveSelectedId,
  );
  const recovery = useBaseRecovery(character ?? selectedRosterCharacter);
  const canProceedStep1 = Boolean(effectiveSelectedId && recovery.hp > 0);
  const step1CtaLabel = isStep1Pending
    ? "선택 반영 중…"
    : canProceedStep1
      ? "장비 선택 →"
      : !effectiveSelectedId
        ? rosterQuery.isPending
          ? "생존자 불러오는 중…"
          : "생존자를 선택하세요"
        : "체력 회복 필요 · 다른 생존자 선택";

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
    if (
      !selectedUserId ||
      !effectiveSelectedId ||
      !canProceedStep1 ||
      isStep1Pending
    )
      return;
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
  const startNodeCandidates = rulesQuery.data?.entryNodeIds ?? [];
  const effectiveStartNodeId =
    selectedStartNodeId !== null &&
    startNodeCandidates.includes(selectedStartNodeId)
      ? selectedStartNodeId
      : defaultStartNodeId;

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
            {stashQuery.isLoading && <p>창고를 불러오는 중입니다.</p>}
            <LoadoutEditor
              characterData={effectiveCharacterData}
              isLoading={characterQuery.isLoading}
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
            {(() => {
              const extractionNodeId =
                rulesQuery.data?.extractionNodeIds[0] ??
                CENTRAL_EXTRACTION_NODE_ID;
              const extractionNode = mapNodes[extractionNodeId];
              const entryDetails = startNodeCandidates.map((nodeId) => {
                const node = mapNodes[nodeId];
                const nearestDistrict = node
                  ? [...MAP_DISTRICTS].sort(
                      (a, b) =>
                        Math.hypot(node.x - a.seedX, node.y - a.seedY) -
                        Math.hypot(node.x - b.seedX, node.y - b.seedY),
                    )[0]
                  : undefined;
                const path =
                  nodeId === extractionNodeId
                    ? [nodeId]
                    : findShortestPath(nodeId, extractionNodeId);
                const travelMinutes = estimatePathTravelMinutes(
                  path,
                  false,
                  character.fatigue,
                );
                const fatigueCost = estimatePathFatigueCost(path, false);
                const materialNames = (nearestDistrict?.materialIds ?? [])
                  .filter((id) => id.startsWith("mat-"))
                  .slice(0, 4)
                  .map((id) => getCatalogItemById(id)?.name ?? id);
                return {
                  nodeId,
                  node,
                  path,
                  districtName: nearestDistrict?.name ?? "외곽 진입 구역",
                  travelMinutes,
                  fatigueCost,
                  materialNames,
                };
              });

              const selectedPathPoints = (
                entryDetails.find(
                  (entry) => entry.nodeId === effectiveStartNodeId,
                )?.path ?? []
              )
                .map((id) => mapNodes[id])
                .filter((node) => node !== undefined)
                .map((node) => `${node.x},${node.y}`)
                .join(" ");

              return (
                <>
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
                    </svg>
                    {extractionNode && (
                      <span
                        className={styles.entryMinimapExtraction}
                        style={entryMapPosition(extractionNode)}
                      >
                        탈출구
                      </span>
                    )}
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
                              {nodeId === defaultStartNodeId && (
                                <span className={styles.entryBadge}>
                                  기본 진입
                                </span>
                              )}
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
                          </button>
                        );
                      },
                    )}
                  </div>
                </>
              );
            })()}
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
              <button
                type="button"
                disabled={!canProceedStep1 || isStep1Pending}
                className={styles.floatingCtaButton}
                onClick={() => void handleProceedToStep2()}
              >
                {step1CtaLabel}
              </button>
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
    </div>
  );
}
