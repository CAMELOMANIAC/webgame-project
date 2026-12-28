import { motion } from "motion/react";
import { Fragment } from "react";

import { resolveSurvivorPortrait } from "@/assets/survivorPortraits";
import { RollingNumber } from "@/components/common/RollingValue";
import { SurvivorPortraitFallback } from "@/components/common/SurvivorPortraitFallback";
import { useBaseRecovery } from "@/utils/hooks/useBaseRecovery";
import type { CharacterResponse } from "@/utils/hooks/useGetCharacter";

import * as styles from "./CharacterCard.css";

interface CharacterCardProps {
  character: CharacterResponse | undefined;
  onRaidAction: () => void;
  disabled?: boolean;
  pendingResult?: boolean;
  portraitSrc?: string;
}

export function CharacterCard({
  character,
  onRaidAction,
  disabled,
  pendingResult,
  portraitSrc,
}: CharacterCardProps) {
  const isRaiding = !!character?.isRaiding;
  const recovery = useBaseRecovery(character);
  const liveHp = character ? recovery.hp : 0;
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
                  className={styles.portraitImage({ dead: liveHp <= 0 })}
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
              : "탐사 준비"}
        </h3>
        <span className={styles.footerCode} aria-hidden="true">
          →
        </span>
      </div>
    </motion.button>
  );
}
