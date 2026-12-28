import { useAtomValue } from "jotai";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import defaultSurvivorCombatBack from "@/assets/survivor-combat-back.png";
import {
  battleOccludersAtom,
  combatForegroundSignalAtom,
  isRetreatSpotlightAtom,
} from "@/atoms/battleLayoutAtom";
import {
  playerCombatVitalsAtom,
  retreatGaugeAtom,
} from "@/atoms/combatProjectionAtom";

import * as styles from "./CombatForegroundOverlay.css";

interface CombatForegroundOverlayProps {
  isCombat: boolean;
  playerHp?: number;
  playerMaxHp?: number;
  fallbackHp?: number;
  fallbackMaxHp?: number;
  retreatGauge?: number;
  isRetreatSpotlight?: boolean;
  portraitSrc?: string;
  bottomOffsetPx?: number;
}

export function CombatForegroundOverlay({
  isCombat,
  playerHp,
  playerMaxHp,
  fallbackHp = 1,
  fallbackMaxHp = 1,
  retreatGauge,
  isRetreatSpotlight,
  portraitSrc = defaultSurvivorCombatBack,
  bottomOffsetPx = 196,
}: CombatForegroundOverlayProps) {
  const reduceMotion = useReducedMotion();
  const occluders = useAtomValue(battleOccludersAtom);
  const signal = useAtomValue(combatForegroundSignalAtom);
  const projectedVitals = useAtomValue(playerCombatVitalsAtom);
  const projectedRetreatGauge = useAtomValue(retreatGaugeAtom);
  const projectedSpotlight = useAtomValue(isRetreatSpotlightAtom);

  const effectiveHp = playerHp ?? projectedVitals?.hp ?? fallbackHp;
  const effectiveMaxHp = playerMaxHp ?? projectedVitals?.maxHp ?? fallbackMaxHp;
  const effectiveRetreatGauge = retreatGauge ?? projectedRetreatGauge;
  const effectiveSpotlight = isRetreatSpotlight ?? projectedSpotlight;

  const [measuredBottom, setMeasuredBottom] = useState(bottomOffsetPx);
  const [motionState, setMotionState] = useState<
    "idle" | "lunge" | "hit" | "death"
  >("idle");
  const [showHitFlash, setShowHitFlash] = useState(false);
  const lastSeqRef = useRef<number | null>(null);
  const stateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isCombat) {
      setMeasuredBottom(bottomOffsetPx);
      return;
    }

    const measure = () => {
      let maxH = 0;
      for (const { element, edge } of occluders) {
        if (edge !== "bottom") continue;
        const rect = element.getBoundingClientRect();
        if (rect.height > 0) {
          maxH = Math.max(maxH, rect.height);
        }
      }
      setMeasuredBottom(
        maxH > 0 ? Math.max(120, Math.round(maxH - 8)) : bottomOffsetPx,
      );
    };

    measure();
    const ro = new ResizeObserver(measure);
    occluders.forEach(({ element, edge }) => {
      if (edge === "bottom") ro.observe(element);
    });
    return () => ro.disconnect();
  }, [isCombat, occluders, bottomOffsetPx]);

  useEffect(() => {
    if (!isCombat) {
      if (stateTimerRef.current) clearTimeout(stateTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      stateTimerRef.current = null;
      flashTimerRef.current = null;
      setMotionState("idle");
      setShowHitFlash(false);
      lastSeqRef.current = signal?.seq ?? null;
      return;
    }

    if (!signal || signal.seq === lastSeqRef.current) return;
    lastSeqRef.current = signal.seq;

    if (signal.type === "DEATH") {
      if (stateTimerRef.current) clearTimeout(stateTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      stateTimerRef.current = null;
      flashTimerRef.current = null;
      setMotionState("death");
      if (reduceMotion) {
        setShowHitFlash(false);
      } else {
        setShowHitFlash(true);
        flashTimerRef.current = setTimeout(() => setShowHitFlash(false), 240);
      }
      return;
    }

    if (signal.type === "LUNGE") {
      setMotionState((prev) => (prev === "death" ? prev : "lunge"));
      if (stateTimerRef.current) clearTimeout(stateTimerRef.current);
      stateTimerRef.current = setTimeout(
        () => setMotionState((prev) => (prev === "death" ? prev : "idle")),
        240,
      );
    } else if (signal.type === "HIT") {
      setMotionState((prev) => (prev === "death" ? prev : "hit"));
      if (!reduceMotion) {
        setShowHitFlash(true);
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
        flashTimerRef.current = setTimeout(() => setShowHitFlash(false), 160);
      }
      if (stateTimerRef.current) clearTimeout(stateTimerRef.current);
      stateTimerRef.current = setTimeout(
        () => setMotionState((prev) => (prev === "death" ? prev : "idle")),
        220,
      );
    }
  }, [isCombat, signal, reduceMotion]);

  useEffect(() => {
    if (isCombat && effectiveHp > 0 && motionState === "death") {
      setMotionState("idle");
    }
  }, [isCombat, effectiveHp, motionState]);

  useEffect(() => {
    return () => {
      if (stateTimerRef.current) clearTimeout(stateTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  const hpRatio =
    effectiveMaxHp > 0 ? Math.max(0, effectiveHp / effectiveMaxHp) : 1;
  const isDead = isCombat && (effectiveHp <= 0 || motionState === "death");

  let vignetteOpacity = 0;
  if (isCombat) {
    vignetteOpacity = Math.max(
      hpRatio < 0.65 ? ((0.65 - hpRatio) / 0.65) * 0.72 : 0,
      Math.min(1, effectiveRetreatGauge / 100) * 0.5,
      effectiveSpotlight ? 0.86 : 0,
      isDead ? 0.95 : 0,
    );
  }

  const animatePose = reduceMotion
    ? { x: 0, y: 0, rotate: 0, scale: 1 }
    : isDead
      ? { x: -12, y: 26, rotate: -14, scale: 0.92 }
      : motionState === "lunge"
        ? { x: 12, y: -18, rotate: 2, scale: 1.05 }
        : motionState === "hit"
          ? { x: -8, y: 12, rotate: -4, scale: 0.97 }
          : { x: 0, y: 0, rotate: 0, scale: 1 };

  const actorClassName = [
    styles.billboardActor,
    motionState === "hit" ? styles.billboardActorHit : "",
    isDead ? styles.billboardActorDead : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={styles.overlayRoot} aria-hidden="true">
      <div
        className={styles.spotlightDim({
          active: isCombat && effectiveSpotlight,
        })}
      />
      <div
        className={styles.dangerVignette}
        style={{ opacity: Number(vignetteOpacity.toFixed(2)) }}
      />
      <div className={styles.deathVignette({ active: isDead })} />
      <div className={styles.hitFlash({ visible: isCombat && showHitFlash })} />

      {isCombat && (
        <motion.div
          layoutId="survivor-combat-billboard"
          className={actorClassName}
          style={{ bottom: `${measuredBottom}px` }}
          animate={animatePose}
          transition={
            reduceMotion
              ? { duration: 0 }
              : { type: "spring", stiffness: 360, damping: 28, mass: 0.8 }
          }
        >
          <motion.img
            src={portraitSrc}
            alt=""
            className={styles.billboardImage}
            initial={{ opacity: 0.35 }}
            animate={{ opacity: 1 }}
            transition={{ duration: reduceMotion ? 0 : 0.28 }}
          />
          <div className={styles.billboardFade} />
        </motion.div>
      )}
    </div>
  );
}
