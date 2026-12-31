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
} from "@webgame/types";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { AnimatePresence, motion } from "motion/react";
import { lazy, Suspense, useMemo, useState } from "react";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import { clearCombatPlaybackStateAtom } from "@/atoms/combatPlaybackResetAtom";
import {
  currentNodeIdAtom,
  isCombatAtom,
  isNavigatingAtom,
  playerCoordsAtom,
  shortestPathAtom,
  targetNodeIdAtom,
} from "@/atoms/raidAtom";
import { stagingSessionAtom, type StagingStep } from "@/atoms/stagingAtom";
import { QueryRecoverySheet } from "@/components/common/QueryRecoverySheet";
import * as baseStyles from "@/components/lobby/BaseScreen.css";
import CharacterCollection from "@/components/lobby/CharacterCollection";
import { StagingReadinessSheet } from "@/components/lobby/StagingReadinessSheet";
import { StagingStepBoundary } from "@/components/lobby/StagingStepBoundary";
import {
  backArrow,
  backButton,
  subpageHeader,
  subpageHeaderLeft,
} from "@/styles/controls.css";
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
import { useGetStash } from "@/utils/hooks/useGetStash";
import { useRaidRules } from "@/utils/hooks/useRaidRules";
import { useResultToast } from "@/utils/hooks/useResultToast";
import { inventoryMutationKey } from "@/utils/inventoryCache";
import {
  reconcileStagingDraft,
  type StagingLoadoutDraft,
} from "@/utils/stagingDraft";
import {
  evaluateStagingReadiness,
  type StagingReadinessWarning,
} from "@/utils/stagingReadiness";
import {
  resolveStagingStep,
  STAGING_STEP_LABELS,
  STAGING_TOTAL_STEPS,
} from "@/utils/stagingSession";

import * as styles from "./staging.css";

const EMPTY_START_NODE_CANDIDATES: readonly number[] = [];

/** 받침이 있으면 "으로", 없거나 ㄹ이면 "로"를 붙인다. */
function withDirectionParticle(name: string) {
  const finalConsonant = (name.charCodeAt(name.length - 1) - 0xac00) % 28;
  return `${name}${finalConsonant > 0 && finalConsonant !== 8 ? "으로" : "로"}`;
}

const CTA_TRANSITION = {
  type: "spring",
  stiffness: 420,
  damping: 32,
  mass: 0.8,
} as const;

const createLazyStagingLoadoutStep = () =>
  lazy(() => import("@/components/lobby/StagingLoadoutStep"));

const createLazyStagingEntryStep = () =>
  lazy(() => import("@/components/lobby/StagingEntryStep"));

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

export const Route = createFileRoute("/base/staging")({
  component: ExpeditionStagingScreen,
});

function ExpeditionStagingScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const selectedUserId = useAtomValue(selectedUserIdAtom);
  const [session, setSession] = useAtom(stagingSessionAtom);
  const [LazyStagingLoadoutStep, setLazyStagingLoadoutStep] = useState(
    createLazyStagingLoadoutStep,
  );
  const [LazyStagingEntryStep, setLazyStagingEntryStep] = useState(
    createLazyStagingEntryStep,
  );
  const [isPreparingStep2, setIsPreparingStep2] = useState(false);
  const [step1Error, setStep1Error] = useState<string | null>(null);
  const [readinessWarnings, setReadinessWarnings] = useState<
    StagingReadinessWarning[] | null
  >(null);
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
  const step = resolveStagingStep(session, selectedUserId, effectiveSelectedId);
  const selectedStartNodeId = step > 1 ? (session?.startNodeId ?? null) : null;
  const setStep = (nextStep: StagingStep) => {
    if (!selectedUserId || !effectiveSelectedId) return;
    setSession({
      userId: selectedUserId,
      characterId: effectiveSelectedId,
      step: nextStep,
      startNodeId: selectedStartNodeId,
    });
  };
  const characterQuery = useGetCharacter(undefined, effectiveSelectedId, {
    enabled: step >= 2,
  });
  const stashQuery = useGetStash();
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
  // 다른 화면에 다녀와도 편성이 남아 있게, 배치할 때까지 지우지 않는다.
  const { data: storedDraft } = useQuery<StagingLoadoutDraft>({
    queryKey: draftKey,
    queryFn: skipToken,
    gcTime: Infinity,
  });
  const draft = useMemo(
    () =>
      storedDraft && serverCharacterData && stashQuery.data
        ? reconcileStagingDraft(
            storedDraft,
            serverCharacterData,
            stashQuery.data,
          )
        : storedDraft,
    [storedDraft, serverCharacterData, stashQuery.data],
  );
  const effectiveCharacterData = draft?.characterData ?? serverCharacterData;
  const effectiveStash = draft?.stash ?? stashQuery.data ?? [];
  const canEditLoadout = stashQuery.data !== undefined;
  const isStashUnavailable = !canEditLoadout && stashQuery.errorUpdateCount > 0;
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

  const executeDeploy = () => {
    if (
      !character ||
      !effectiveCharacterData ||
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
          setSession(null);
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
      !rulesQuery.data ||
      startRaid.isPending
    )
      return;
    const syncedAtMs = characterQuery.dataUpdatedAt;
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
  const effectiveStartNodeId =
    selectedStartNodeId !== null &&
    startNodeCandidates.includes(selectedStartNodeId)
      ? selectedStartNodeId
      : defaultStartNodeId;

  useResultToast(step1Error, () => {
    setStep1Error(null);
  });
  return (
    <div className={`${page} ${baseStyles.scrollPage}`}>
      <div className={styles.container}>
        {/* 상단 고정 텔레메트리 헤더 */}
        <header className={subpageHeader}>
          <div className={subpageHeaderLeft}>
            <button
              type="button"
              className={backButton}
              onClick={handleBack}
              disabled={
                startRaid.isPending || isStep1Pending || isMutatingInventory
              }
              aria-label="이전 화면으로 이동"
            >
              <span className={backArrow}>←</span>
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

        {step > 1 && !character && characterQuery.isError && (
          <div className={styles.contentArea}>
            <QueryRecoverySheet
              title="생존자 정보를 불러오지 못했습니다"
              isRetrying={characterQuery.isFetching}
              onRetry={() => void characterQuery.refetch()}
            />
          </div>
        )}

        {/* STEP 2: 장비창 및 장비 선택 (Loadout & Inventory) */}
        {step === 2 && character && (
          <StagingStepBoundary
            resetKey={step}
            errorTitle="장비 편성 화면을 불러오지 못했습니다."
            onRetry={() =>
              setLazyStagingLoadoutStep(() => createLazyStagingLoadoutStep())
            }
          >
            <Suspense
              fallback={
                <div className={styles.contentArea}>
                  <p>장비 편성을 불러오는 중입니다.</p>
                </div>
              }
            >
              <LazyStagingLoadoutStep
                character={character}
                entryDelayLabel={formattedEntryTime}
                characterData={effectiveCharacterData}
                isLoading={characterQuery.isLoading}
                isStashLoading={stashQuery.isLoading}
                stash={effectiveStash}
                stashRecovery={
                  isStashUnavailable
                    ? {
                        isRetrying: stashQuery.isFetching,
                        onRetry: () => void stashQuery.refetch(),
                        secondaryAction: {
                          label: "지금 장비로 진행",
                          onClick: () => setStep(3),
                        },
                      }
                    : undefined
                }
                disabled={
                  !canEditLoadout || startRaid.isPending || isMutatingInventory
                }
                onSetDraft={(nextDraft) => {
                  queryClient.setQueryData<StagingLoadoutDraft>(
                    draftKey,
                    nextDraft,
                  );
                }}
                onUpdateDraft={(updater) => {
                  queryClient.setQueryData<StagingLoadoutDraft>(
                    draftKey,
                    updater,
                  );
                }}
              />
            </Suspense>
          </StagingStepBoundary>
        )}

        {/* STEP 3: 진입 지점 선택 (Entry Point Selection) */}
        {step === 3 && character && (
          <StagingStepBoundary
            resetKey={step}
            errorTitle="진입 지점 화면을 불러오지 못했습니다."
            onRetry={() =>
              setLazyStagingEntryStep(() => createLazyStagingEntryStep())
            }
          >
            <Suspense
              fallback={
                <div className={styles.contentArea}>
                  <p>진입 지점을 불러오는 중입니다.</p>
                </div>
              }
            >
              <LazyStagingEntryStep
                rulesPending={rulesQuery.isPending}
                rulesUnavailable={
                  !rulesQuery.data && rulesQuery.errorUpdateCount > 0
                }
                rulesError={rulesQuery.error}
                rulesFetching={rulesQuery.isFetching}
                onRetryRules={() => void rulesQuery.refetch()}
                defaultStartNodeId={defaultStartNodeId}
                startNodeCandidates={startNodeCandidates}
                extractionNodeId={extractionNodeId}
                effectiveStartNodeId={effectiveStartNodeId}
                fatigue={character.fatigue}
                entryDelayLabel={formattedEntryTime}
                renderDeployCta={(districtName) => (
                  <motion.div
                    className={styles.floatingCtaContainer}
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={CTA_TRANSITION}
                  >
                    <button
                      type="button"
                      disabled={
                        !rulesQuery.data ||
                        startRaid.isPending ||
                        isMutatingInventory
                      }
                      className={styles.floatingCtaButton}
                      onClick={handleConfirmDeploy}
                    >
                      {startRaid.isPending
                        ? "배치 중…"
                        : `${withDirectionParticle(districtName)} 배치`}
                    </button>
                  </motion.div>
                )}
                disabled={startRaid.isPending}
                onSelectStartNodeId={(startNodeId) =>
                  setSession((prev) => prev && { ...prev, startNodeId })
                }
              />
            </Suspense>
          </StagingStepBoundary>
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
              transition={CTA_TRANSITION}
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
          {step === 2 && character && (
            <motion.div
              key="staging-cta-step2"
              className={styles.floatingCtaContainer}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={CTA_TRANSITION}
            >
              <button
                type="button"
                disabled={isMutatingInventory}
                className={styles.floatingCtaButton}
                onClick={() => setStep(3)}
              >
                {isMutatingInventory
                  ? "저장 중…"
                  : isStashUnavailable
                    ? "지금 장비로 진입 지점 선택 →"
                    : "진입 지점 선택 →"}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <StagingReadinessSheet
        warnings={readinessWarnings}
        isPending={startRaid.isPending}
        onDeploy={executeDeploy}
        onEditLoadout={() => {
          setReadinessWarnings(null);
          setStep(2);
        }}
        onClose={() => setReadinessWarnings(null)}
      />
    </div>
  );
}
