import { motion } from "motion/react";
import { Fragment } from "react";

import { resolveSurvivorPortrait } from "@/assets/survivorPortraits";
import { RollingNumber } from "@/components/common/RollingValue";
import { SurvivorPortraitFallback } from "@/components/common/SurvivorPortraitFallback";
import { portraitImage } from "@/styles/controls.css";
import {
  calculateZeroHpRecoveryInfo,
  formatRecoveryCountdown,
  useBaseRecovery,
} from "@/utils/hooks/useBaseRecovery";
import type { CharacterResponse } from "@/utils/hooks/useGetCharacter";

import * as styles from "./CharacterCard.css";

interface CharacterCardProps {
  character: CharacterResponse | undefined;
  onRaidAction: () => void;
  onHealAction?: () => void;
  disabled?: boolean;
  pendingResult?: boolean;
  /** 하던 탐사 준비가 있으면 이어서 할 단계를 보여준다. */
  resumeStep?: { label: string; progress: string };
  portraitSrc?: string;
}

export function CharacterCard({
  character,
  onRaidAction,
  onHealAction,
  disabled,
  pendingResult,
  resumeStep,
  portraitSrc,
}: CharacterCardProps) {
  const isRaiding = !!character?.isRaiding;
  const recovery = useBaseRecovery(character);
  const liveHp = character ? recovery.hp : 0;
  const zeroHpRecovery = calculateZeroHpRecoveryInfo(character, recovery);
  const resolvedPortrait = character
    ? resolveSurvivorPortrait(character)
    : null;
  const effectivePortraitSrc =
    portraitSrc ??
    (resolvedPortrait?.kind === "image" ? resolvedPortrait.src : undefined);

  // 장착된 무기 목록 추출
  const equippedWeapons =
    character?.equipment
      .filter((e) => e.weaponMaster)
      .map((e) => e.weaponMaster!.name) ?? [];
  const visibleWeapons = equippedWeapons.slice(0, 3);
  const remainingWeaponCount = Math.max(0, equippedWeapons.length - 3);

  if (character && zeroHpRecovery.isZeroHp && !pendingResult) {
    return (
      <section
        className={styles.recoveryCard}
        aria-label="생존자 회복 대기 상태"
      >
        <div className={styles.cardBody}>
          <div className={styles.portraitWrap} aria-hidden="true">
            {effectivePortraitSrc ? (
              <img
                src={effectivePortraitSrc}
                alt=""
                className={portraitImage({ dead: true })}
              />
            ) : resolvedPortrait?.kind === "fallback" ? (
              <SurvivorPortraitFallback
                monogram={resolvedPortrait.monogram}
                code={resolvedPortrait.code}
                variantKey={resolvedPortrait.variantKey}
                tone="dark"
                dead={true}
              />
            ) : null}
          </div>
          <div className={styles.cardContent}>
            <div className={styles.recoveryNameRow}>
              <h2 className={styles.recoveryCharacterName}>
                {character.displayName || "미확인 생존자"}
              </h2>
              <span className={styles.recoveryBadge}>체력 0 · 출격 불가</span>
            </div>
            <div className={styles.recoveryHpNumber}>
              <RollingNumber value={liveHp} />
              <span className={styles.recoveryHpMax}>/ {character.maxHp}</span>
              <span className={styles.recoveryHpUnit}>HP</span>
            </div>
            <p className={styles.recoveryReason}>
              체력이 소진되어 탐사를 시작할 수 없습니다. 회복 후 배치하세요.
            </p>
          </div>
        </div>

        <div className={styles.recoveryTimerBox} role="status">
          <span className={styles.recoveryTimerLabel}>
            {zeroHpRecovery.isRecovering
              ? "출격 가능(1 HP)까지"
              : "자연 회복 상태"}
          </span>
          <span className={styles.recoveryTimerValue}>
            {zeroHpRecovery.isRecovering
              ? `${formatRecoveryCountdown(zeroHpRecovery.deployableInMs)} · 완치 ${formatRecoveryCountdown(zeroHpRecovery.fullHpInMs)}`
              : "대기 중 · 소모품 회복 필요"}
          </span>
        </div>

        <div className={styles.recoveryFooter}>
          <span className={styles.recoveryBlockedStatus}>탐사 준비 비활성</span>
          <a
            href="#/base/stash"
            className={styles.healLink}
            onClick={(event) => {
              if (!onHealAction) return;
              event.preventDefault();
              onHealAction();
            }}
          >
            <span>거점 창고에서 회복</span>
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </section>
    );
  }

  return (
    <motion.button
      type="button"
      disabled={disabled}
      className={styles.cardButton}
      onClick={onRaidAction}
      whileTap={{ scale: 0.99 }}
    >
      {/* 카드 상단 본문: 좌측 생존자 정보 적층 + 우측 포트레이트(좌측 페이드) */}
      <div className={styles.cardBody}>
        {character ? (
          <>
            <div className={styles.portraitWrap} aria-hidden="true">
              {effectivePortraitSrc ? (
                <img
                  src={effectivePortraitSrc}
                  alt=""
                  className={portraitImage({ dead: liveHp <= 0 })}
                />
              ) : resolvedPortrait?.kind === "fallback" ? (
                <SurvivorPortraitFallback
                  monogram={resolvedPortrait.monogram}
                  code={resolvedPortrait.code}
                  variantKey={resolvedPortrait.variantKey}
                  tone="light"
                  dead={liveHp <= 0}
                />
              ) : null}
            </div>
            <div className={styles.cardContent}>
              <h2 className={styles.characterName}>
                {character.displayName || "미확인 생존자"}
              </h2>
              {/* 체력만 숫자로 크게 표현 */}
              <div className={styles.hpNumber}>
                <RollingNumber value={liveHp} />
                <span className={styles.hpMax}>/ {character.maxHp}</span>
                <span className={styles.hpUnit}>HP</span>
              </div>
              <p className={styles.loadoutText}>
                {visibleWeapons.length > 0 ? (
                  <>
                    <span>장비: </span>
                    {visibleWeapons.map((weaponName, index) => (
                      <Fragment key={`${weaponName}-${index}`}>
                        {index > 0 && (
                          <span
                            className={styles.loadoutSeparator}
                            aria-hidden="true"
                          >
                            {" · "}
                          </span>
                        )}
                        <span className={styles.loadoutWeaponName}>
                          {weaponName}
                        </span>
                      </Fragment>
                    ))}
                    {remainingWeaponCount > 0 && (
                      <span className={styles.loadoutWeaponName}>
                        {` 외 ${remainingWeaponCount}개`}
                      </span>
                    )}
                  </>
                ) : (
                  "장착 장비 없음 (비무장)"
                )}
              </p>
            </div>
          </>
        ) : (
          <div className={styles.topRow}>
            <h2 className={styles.characterName}>선택되지 않음</h2>
          </div>
        )}
      </div>

      {/* 카드 하단: 제목이 아래로 내려와 "탐사 준비"가 됨 */}
      <div className={styles.cardFooter}>
        <h3 className={styles.footerTitle}>
          {pendingResult
            ? "탐사 결과 확인"
            : isRaiding
              ? "진행 중인 탐사로 복귀"
              : resumeStep
                ? "준비 이어서 하기"
                : "탐사 준비"}
        </h3>
        <span className={styles.footerCode}>
          {resumeStep && !isRaiding && !pendingResult && (
            <span className={styles.footerStep}>
              {resumeStep.label} {resumeStep.progress}
            </span>
          )}
          <span aria-hidden="true">→</span>
        </span>
      </div>
    </motion.button>
  );
}
