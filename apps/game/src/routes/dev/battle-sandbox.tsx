import { createFileRoute } from "@tanstack/react-router";
import {
  ALL_CATALOG_ITEMS,
  type BattleCombatant,
  type BattleEvent,
  type BattleLog,
  formatSynergySummary,
  getCatalogItemById,
  type WeaponData,
  type WeaponSlots,
} from "@webgame/types";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { combatPlaybackRateAtom } from "@/atoms/battleLayoutAtom";
import {
  appendCombatEventAtom,
  combatUnitsByIdAtom,
  resetCombatProjectionAtom,
} from "@/atoms/combatProjectionAtom";
import {
  battleLogAtom,
  battlePlaybackSpeedAtom,
  battleTimelineIndexAtom,
  currentTimeAtom,
  displayEventsAtom,
  processedEventsAtom,
} from "@/atoms/globalAtom";
import CombatLog from "@/components/combat/CombatLog";
import { CombatSandboxStage } from "@/components/combat/CombatSandboxStage";
import { WebGLCanvasErrorBoundary } from "@/components/common/WebGLCanvasErrorBoundary";
import { API_BASE_URL, apiFetch } from "@/utils/api";
import { EMPTY_BATTLE_EVENTS } from "@/utils/battleTimelineIndex";
import { useBattleData } from "@/utils/hooks/useBattleData";
import { useBattleOccluder } from "@/utils/hooks/useBattleOccluder";
import { STAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./battle-sandbox.css";

export const Route = createFileRoute("/dev/battle-sandbox")({
  component: BattleSandboxPage,
});

const PLAYER_ID = "sandbox-player";
const ENEMY_ID = "sandbox-enemy";

type SlotIds = [
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
];

interface SandboxPreset {
  id: string;
  label: string;
  playerHp: number;
  enemyHp: number;
  playerSlots: SlotIds;
  enemySlots: SlotIds;
}

const PRESETS: readonly SandboxPreset[] = [
  {
    id: "echo-instant",
    label: "연쇄 · 즉시시전",
    playerHp: 220,
    enemyHp: 260,
    playerSlots: [
      "wpn_sniper",
      "eq-log-t2a",
      "wpn_primary",
      "eq-pub-t2a",
      "eq-inf-t2b",
      "wpn_giant_slayer",
    ],
    enemySlots: [
      "eq-reactive-plate",
      "wpn_giant_slayer",
      "hanlim-control-baton",
      null,
      null,
      null,
    ],
  },
  {
    id: "status-detonate",
    label: "부식·과열 기폭",
    playerHp: 220,
    enemyHp: 260,
    playerSlots: [
      "eq-chem-canister",
      "mat-lighter",
      "eq-mono-katana",
      "eq-med-t2b",
      "eq-mono-katana",
      null,
    ],
    enemySlots: ["eq-pub-t2b", "wpn_primary", "eq-med-t1", null, null, null],
  },
  {
    id: "interrupt-jam",
    label: "시전방해 · 재밍",
    playerHp: 220,
    enemyHp: 240,
    playerSlots: [
      "eq-arc-emitter",
      "wpn_dagger",
      "eq-pub-t1",
      "eq-com-t2a",
      "hanlim-relief-carbine",
      null,
    ],
    enemySlots: [
      "wpn_sniper",
      "wpn_giant_slayer",
      "eq-summon-turret",
      null,
      null,
      null,
    ],
  },
  {
    id: "reactive-triggers",
    label: "반응형 트리거",
    playerHp: 220,
    enemyHp: 280,
    playerSlots: [
      "wpn_dagger",
      "eq-inf-t2a",
      "wpn_primary",
      "eq-reactive-plate",
      "eq-com-t2b",
      "eq-summon-swarm",
    ],
    enemySlots: [
      "wpn_giant_slayer",
      "eq-log-t2a",
      "hanlim-relief-carbine",
      null,
      null,
      null,
    ],
  },
];

const EQUIPABLE_ITEMS = ALL_CATALOG_ITEMS.filter(
  (item) => item.effect.itemKind !== "CONSUMABLE",
);

function buildWeaponFromCatalog(itemId: string | null): WeaponData | null {
  if (!itemId) return null;
  const master = getCatalogItemById(itemId);
  if (!master) return null;
  return {
    id: master.id,
    masterId: master.id,
    name: master.name,
    damage: master.damage,
    staminaCost: master.staminaCost,
    cooldownTicks: master.cooldownTicks,
    castTicks: master.castTicks,
    weight: master.weight,
    value: master.value,
    strategy: master.strategy,
    tags: [...master.tags],
    effect: { ...master.effect },
  };
}

function BattleSandboxPage() {
  if (!import.meta.env.DEV) {
    return null;
  }
  return <BattleSandboxContent />;
}

function BattleSandboxContent() {
  const [phase, setPhase] = useState<"setup" | "battle">("setup");
  const [activePresetId, setActivePresetId] = useState<string>(PRESETS[0]!.id);
  const [playerHp, setPlayerHp] = useState<number>(PRESETS[0]!.playerHp);
  const [enemyHp, setEnemyHp] = useState<number>(PRESETS[0]!.enemyHp);
  const [playerSlots, setPlayerSlots] = useState<SlotIds>(
    PRESETS[0]!.playerSlots,
  );
  const [enemySlots, setEnemySlots] = useState<SlotIds>(PRESETS[0]!.enemySlots);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { setBattleLog } = useBattleData();
  const battleLog = useAtomValue(battleLogAtom);
  const timelineIndex = useAtomValue(battleTimelineIndexAtom);
  const [time, setTime] = useAtom(currentTimeAtom);
  const setPlaybackSpeed = useSetAtom(battlePlaybackSpeedAtom);
  const playbackSpeed = useAtomValue(combatPlaybackRateAtom);
  const setDisplayEvents = useSetAtom(displayEventsAtom);
  const setProcessedEvents = useSetAtom(processedEventsAtom);
  const appendCombatEvent = useSetAtom(appendCombatEventAtom);
  const resetCombatProjection = useSetAtom(resetCombatProjectionAtom);
  const unitsById = useAtomValue(combatUnitsByIdAtom);
  const topOccluderRef = useBattleOccluder("top");

  const [isPlaying, setIsPlaying] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const pendingEventsRef = useRef<BattleEvent[]>([]);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopPlayback = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    pendingEventsRef.current = [];
    setIsProcessing(false);
    setIsPlaying(false);
    setDisplayEvents([]);
    setProcessedEvents([]);
    resetCombatProjection(null);
  }, [setDisplayEvents, setProcessedEvents, resetCombatProjection]);

  const startPlayback = useCallback(
    (log: BattleLog) => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      pendingEventsRef.current = [];
      setBattleLog(log);
      setTime(0);
      setPlaybackSpeed((prev) => (prev === 0 ? 1 : prev));
      setDisplayEvents([]);
      setProcessedEvents([]);
      resetCombatProjection(log);
      setIsProcessing(false);
      setIsPlaying(true);
    },
    [
      setBattleLog,
      setTime,
      setPlaybackSpeed,
      setDisplayEvents,
      setProcessedEvents,
      resetCombatProjection,
    ],
  );

  // 타임라인 틱 진행
  useEffect(() => {
    if (
      phase !== "battle" ||
      !isPlaying ||
      !battleLog ||
      isProcessing ||
      playbackSpeed === 0
    ) {
      return;
    }

    const lastTimestamp = timelineIndex.maxTimestamp;
    if (time > lastTimestamp) {
      setIsPlaying(false);
      return;
    }

    const tickTimer = setTimeout(() => {
      const currentTickEvents =
        timelineIndex.eventsByTick.get(time) ?? EMPTY_BATTLE_EVENTS;
      if (currentTickEvents.length > 0) {
        pendingEventsRef.current = [...currentTickEvents];
        setIsProcessing(true);
      } else {
        setTime((prev) => prev + 1);
      }
    }, 220 / playbackSpeed);

    return () => clearTimeout(tickTimer);
  }, [
    phase,
    isPlaying,
    battleLog,
    isProcessing,
    playbackSpeed,
    timelineIndex,
    time,
    setTime,
  ]);

  // 틱 내 이벤트 순차 재생
  useEffect(() => {
    if (phase !== "battle" || !isProcessing || playbackSpeed === 0) return;

    const processNext = () => {
      if (pendingEventsRef.current.length > 0) {
        const nextEvent = pendingEventsRef.current.shift();
        if (nextEvent) {
          setDisplayEvents([nextEvent]);
          appendCombatEvent(nextEvent);
          const nextPeek = pendingEventsRef.current[0];
          const isImmediate =
            nextEvent.type === "DEATH" || nextPeek?.type === "DEATH";
          timeoutRef.current = setTimeout(
            processNext,
            isImmediate ? 0 : 250 / playbackSpeed,
          );
        }
      } else {
        setIsProcessing(false);
        setDisplayEvents([]);
        setTime((prev) => prev + 1);
      }
    };

    processNext();
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [
    phase,
    isProcessing,
    playbackSpeed,
    setDisplayEvents,
    appendCombatEvent,
    setTime,
  ]);

  const applyPreset = (preset: SandboxPreset) => {
    setActivePresetId(preset.id);
    setPlayerHp(preset.playerHp);
    setEnemyHp(preset.enemyHp);
    setPlayerSlots([...preset.playerSlots] as SlotIds);
    setEnemySlots([...preset.enemySlots] as SlotIds);
  };

  const runSimulation = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const players: BattleCombatant[] = [
        {
          id: PLAYER_ID,
          displayName: "테스트 요원",
          teamId: "A",
          hp: playerHp,
          maxHp: playerHp,
          stamina: 100,
          maxStamina: 100,
          staminaRegen: 12,
          weight: 0,
          maxWeight: 60,
          time: 0,
          currentWeaponIndex: 0,
          weapons: playerSlots.map(buildWeaponFromCatalog) as WeaponSlots,
        },
        {
          id: ENEMY_ID,
          displayName: "표적 유닛",
          teamId: "B",
          hp: enemyHp,
          maxHp: enemyHp,
          stamina: 100,
          maxStamina: 100,
          staminaRegen: 10,
          weight: 0,
          maxWeight: 60,
          time: 0,
          currentWeaponIndex: 0,
          weapons: enemySlots.map(buildWeaponFromCatalog) as WeaponSlots,
        },
      ];

      const res = await apiFetch(`${API_BASE_URL}/battle/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ players }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text}`);
      }
      const log = (await res.json()) as BattleLog;
      setPhase("battle");
      startPlayback(log);
    } catch (err) {
      setError(err instanceof Error ? err.message : "시뮬레이션 실행 실패");
    } finally {
      setIsLoading(false);
    }
  }, [playerHp, enemyHp, playerSlots, enemySlots, startPlayback]);

  // 플레이어 현재 HP/보호막 계산 (O(1) 증분 프로젝션 조회)
  const playerVitals = useMemo(() => {
    const projected = unitsById.get(PLAYER_ID);
    if (projected) {
      return {
        hp: projected.hp,
        maxHp: projected.maxHp,
        shield: projected.shield,
      };
    }
    const initial = battleLog?.initialState.players.find(
      (p) => p.id === PLAYER_ID,
    );
    return {
      hp: initial?.hp ?? playerHp,
      maxHp: initial?.maxHp ?? playerHp,
      shield: initial?.shield ?? 0,
    };
  }, [unitsById, battleLog, playerHp]);

  const updateSlot = (
    side: "player" | "enemy",
    index: number,
    value: string,
  ) => {
    const nextVal = value === "" ? null : value;
    if (side === "player") {
      setPlayerSlots((prev) => {
        const next = [...prev] as SlotIds;
        next[index] = nextVal;
        return next;
      });
    } else {
      setEnemySlots((prev) => {
        const next = [...prev] as SlotIds;
        next[index] = nextVal;
        return next;
      });
    }
  };

  if (phase === "battle" && battleLog) {
    return (
      <div className={styles.battlePage}>
        <header ref={topOccluderRef} className={styles.topHud}>
          <div className={styles.topHudInner}>
            <div className={styles.battleControlBar}>
              <div className={styles.controlGroup}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => {
                    stopPlayback();
                    setPhase("setup");
                  }}
                >
                  ← 편성으로
                </button>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => startPlayback(battleLog)}
                >
                  재재생
                </button>
              </div>
              <div className={styles.vitalsGroup}>
                <span>
                  {STAT_LABELS.hp} {playerVitals.hp}/{playerVitals.maxHp}
                </span>
                {playerVitals.shield > 0 && (
                  <span className={styles.positiveText}>
                    {STAT_LABELS.shield} +{playerVitals.shield}
                  </span>
                )}
                <span className={styles.statusBadge}>
                  {battleLog.result.reason} · {battleLog.result.durationTicks}t
                </span>
              </div>
            </div>
            <CombatLog characterId={PLAYER_ID} />
          </div>
        </header>

        <WebGLCanvasErrorBoundary variant="combat">
          <CombatSandboxStage
            battleLog={battleLog}
            characterId={PLAYER_ID}
            playerHp={playerVitals.hp}
            playerMaxHp={playerVitals.maxHp}
          />
        </WebGLCanvasErrorBoundary>
      </div>
    );
  }

  return (
    <div className={styles.setupPage}>
      <div className={styles.setupPanel}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>BATTLE SANDBOX</h1>
          <span className={styles.statusBadge}>SETUP</span>
        </div>

        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>PRESETS</h2>
          <div className={styles.presetGrid}>
            {PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={activePresetId === preset.id}
                className={styles.presetButton({
                  active: activePresetId === preset.id,
                })}
                onClick={() => applyPreset(preset)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.section}>
          <div className={styles.teamsGrid}>
            <div className={styles.teamCard}>
              <h2 className={styles.sectionTitle}>PLAYER (TEAM A)</h2>
              <div className={styles.statRow}>
                <label htmlFor="sandbox-player-hp" className={styles.statLabel}>
                  HP
                </label>
                <input
                  id="sandbox-player-hp"
                  type="number"
                  aria-label="플레이어 HP"
                  className={styles.numberInput}
                  min={10}
                  max={2000}
                  value={playerHp}
                  onChange={(e) =>
                    setPlayerHp(Math.max(10, Number(e.target.value) || 100))
                  }
                />
              </div>
              <div className={styles.slotList}>
                {playerSlots.map((slotId, idx) => (
                  <div key={`p-slot-${idx}`} className={styles.slotRow}>
                    <label
                      htmlFor={`sandbox-player-slot-${idx + 1}`}
                      className={styles.slotIndex}
                    >
                      0{idx + 1}
                    </label>
                    <select
                      id={`sandbox-player-slot-${idx + 1}`}
                      aria-label={`플레이어 무기 슬롯 ${idx + 1}`}
                      className={styles.select}
                      value={slotId ?? ""}
                      onChange={(e) =>
                        updateSlot("player", idx, e.target.value)
                      }
                    >
                      <option value="">-- 비어 있음 --</option>
                      {EQUIPABLE_ITEMS.map((item) => {
                        const summary = formatSynergySummary(item.effect);
                        return (
                          <option key={item.id} value={item.id}>
                            {item.name}
                            {summary ? ` (${summary})` : ""}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className={styles.teamCard}>
              <h2 className={styles.sectionTitle}>ENEMY (TEAM B)</h2>
              <div className={styles.statRow}>
                <label htmlFor="sandbox-enemy-hp" className={styles.statLabel}>
                  HP
                </label>
                <input
                  id="sandbox-enemy-hp"
                  type="number"
                  aria-label="적 HP"
                  className={styles.numberInput}
                  min={10}
                  max={2000}
                  value={enemyHp}
                  onChange={(e) =>
                    setEnemyHp(Math.max(10, Number(e.target.value) || 100))
                  }
                />
              </div>
              <div className={styles.slotList}>
                {enemySlots.map((slotId, idx) => (
                  <div key={`e-slot-${idx}`} className={styles.slotRow}>
                    <label
                      htmlFor={`sandbox-enemy-slot-${idx + 1}`}
                      className={styles.slotIndex}
                    >
                      0{idx + 1}
                    </label>
                    <select
                      id={`sandbox-enemy-slot-${idx + 1}`}
                      aria-label={`적 무기 슬롯 ${idx + 1}`}
                      className={styles.select}
                      value={slotId ?? ""}
                      onChange={(e) => updateSlot("enemy", idx, e.target.value)}
                    >
                      <option value="">-- 비어 있음 --</option>
                      {EQUIPABLE_ITEMS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className={styles.actionRow}>
          <button
            type="button"
            className={styles.primaryButton}
            disabled={isLoading}
            onClick={() => void runSimulation()}
          >
            {isLoading ? "시뮬레이션 준비 중..." : "시뮬레이션 시작 →"}
          </button>
        </div>

        {error && (
          <p className={styles.errorText} role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
