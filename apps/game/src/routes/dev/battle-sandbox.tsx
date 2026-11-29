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

import {
  battleLogAtom,
  battlePlaybackSpeedAtom,
  currentTimeAtom,
  displayEventsAtom,
  flattenedTimelineAtom,
  processedEventsAtom,
} from "@/atoms/globalAtom";
import { BattleCanvas } from "@/components/combat/BattleCanvas";
import CombatLog from "@/components/combat/CombatLog";
import { API_BASE_URL, apiFetch } from "@/utils/api";
import type { EnemyPlacement } from "@/utils/battleLayout";
import { useBattleData } from "@/utils/hooks/useBattleData";
import { useBattleOccluder } from "@/utils/hooks/useBattleOccluder";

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
    enemySlots: [
      "eq-pub-t2b",
      "wpn_primary",
      "eq-med-t1",
      null,
      null,
      null,
    ],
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
  const [playerSlots, setPlayerSlots] = useState<SlotIds>(PRESETS[0]!.playerSlots);
  const [enemySlots, setEnemySlots] = useState<SlotIds>(PRESETS[0]!.enemySlots);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { setBattleLog } = useBattleData();
  const battleLog = useAtomValue(battleLogAtom);
  const timeline = useAtomValue(flattenedTimelineAtom);
  const [time, setTime] = useAtom(currentTimeAtom);
  const [playbackSpeed, setPlaybackSpeed] = useAtom(battlePlaybackSpeedAtom);
  const setDisplayEvents = useSetAtom(displayEventsAtom);
  const [processedEvents, setProcessedEvents] = useAtom(processedEventsAtom);
  const topOccluderRef = useBattleOccluder("top");

  const [isPlaying, setIsPlaying] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const pendingEventsRef = useRef<BattleEvent[]>([]);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const enemyPositions = useMemo(() => {
    const map = new Map<string, EnemyPlacement>();
    map.set(ENEMY_ID, { angle: -Math.PI / 2, t: 0.55 });
    return map;
  }, []);

  const stopPlayback = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    pendingEventsRef.current = [];
    setIsProcessing(false);
    setIsPlaying(false);
    setDisplayEvents([]);
  }, [setDisplayEvents]);

  const startPlayback = useCallback(
    (log: BattleLog) => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      pendingEventsRef.current = [];
      setBattleLog(log);
      setTime(0);
      setPlaybackSpeed((prev) => (prev === 0 ? 1 : prev));
      setDisplayEvents([]);
      setProcessedEvents([]);
      setIsProcessing(false);
      setIsPlaying(true);
    },
    [
      setBattleLog,
      setTime,
      setPlaybackSpeed,
      setDisplayEvents,
      setProcessedEvents,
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

    const lastTimestamp = timeline[timeline.length - 1]?.timestamp ?? 0;
    if (time > lastTimestamp) {
      setIsPlaying(false);
      return;
    }

    const tickTimer = setTimeout(() => {
      const currentTickEvents = timeline.filter((e) => e.timestamp === time);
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
    timeline,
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
          setProcessedEvents((prev) => [...prev, nextEvent]);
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
    setProcessedEvents,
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

  // 플레이어 현재 HP/보호막 계산
  const playerVitals = useMemo(() => {
    const initial = battleLog?.initialState.players.find((p) => p.id === PLAYER_ID);
    let hp = initial?.hp ?? playerHp;
    let shield = initial?.shield ?? 0;
    for (const event of processedEvents) {
      if (event.type === "SHIELD" && event.targetId === PLAYER_ID) {
        shield = event.currentShield;
      }
      if (event.type === "DAMAGE" && event.targetId === PLAYER_ID) {
        hp = event.remainingHp;
        shield = event.remainingShield ?? 0;
      }
      if (event.type === "HEAL" && event.targetId === PLAYER_ID) {
        hp = event.remainingHp;
      }
    }
    return { hp, maxHp: initial?.maxHp ?? playerHp, shield };
  }, [battleLog, processedEvents, playerHp]);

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
                  HP {playerVitals.hp}/{playerVitals.maxHp}
                </span>
                {playerVitals.shield > 0 && (
                  <span className={styles.positiveText}>
                    SHD +{playerVitals.shield}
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

        <BattleCanvas
          isCombat={true}
          battleLog={battleLog}
          enemyPositions={enemyPositions}
          characterId={PLAYER_ID}
        />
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
                <span className={styles.statLabel}>HP</span>
                <input
                  type="number"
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
                    <span className={styles.slotIndex}>0{idx + 1}</span>
                    <select
                      className={styles.select}
                      value={slotId ?? ""}
                      onChange={(e) => updateSlot("player", idx, e.target.value)}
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
                <span className={styles.statLabel}>HP</span>
                <input
                  type="number"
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
                    <span className={styles.slotIndex}>0{idx + 1}</span>
                    <select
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

        {error && <p className={styles.errorText}>{error}</p>}
      </div>
    </div>
  );
}
