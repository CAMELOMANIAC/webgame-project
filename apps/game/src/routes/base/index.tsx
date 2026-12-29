import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "jotai";

import choPortrait from "@/assets/cho-portrait.png";
import choiPortrait from "@/assets/choi-portrait.png";
import { resolveSurvivorPortrait } from "@/assets/survivorPortraits";
import yoonPortrait from "@/assets/yoon-portrait.png";
import { selectedUserIdAtom } from "@/atoms/authAtom";
import { stagingSessionAtom } from "@/atoms/stagingAtom";
import { BaseScreen } from "@/components/lobby/BaseScreen";
import * as styles from "@/components/lobby/BaseScreen.css";
import { CharacterCard } from "@/components/lobby/CharacterCard";
import { useStartRaid } from "@/utils/hooks/raidSessionUtils";
import { useBaseRecovery } from "@/utils/hooks/useBaseRecovery";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import {
  resolveStagingStep,
  STAGING_STEP_LABELS,
  STAGING_TOTAL_STEPS,
} from "@/utils/stagingSession";

export const Route = createFileRoute("/base/")({ component: BaseHome });

function BaseHome() {
  const navigate = useNavigate();
  const { data } = useGetCharacter();
  const startRaid = useStartRaid();
  const character = data?.raw;
  const selectedUserId = useAtomValue(selectedUserIdAtom);
  const stagingStep = resolveStagingStep(
    useAtomValue(stagingSessionAtom),
    selectedUserId,
    character?.id,
  );
  const recovery = useBaseRecovery(character);
  const isZeroHp = Boolean(
    character && !character.isRaiding && recovery.hp <= 0,
  );
  const resolvedPortrait = character
    ? resolveSurvivorPortrait(character)
    : null;

  const handleRaidAction = () => {
    if (!character || isZeroHp) return;
    if (character.isRaiding) {
      void navigate({ to: "/field", replace: true });
      return;
    }
    void navigate({ to: "/base/staging" });
  };

  const handleHealAction = () => {
    void navigate({ to: "/base/stash" });
  };

  return (
    <BaseScreen title="임시 대피 구역">
      <div className={styles.mainGrid}>
        <CharacterCard
          character={character}
          onRaidAction={handleRaidAction}
          onHealAction={handleHealAction}
          disabled={startRaid.isPending || isZeroHp}
          resumeStep={
            stagingStep > 1
              ? {
                  label: STAGING_STEP_LABELS[stagingStep],
                  progress: `${stagingStep}/${STAGING_TOTAL_STEPS}`,
                }
              : undefined
          }
          portraitSrc={
            resolvedPortrait?.kind === "image"
              ? resolvedPortrait.src
              : undefined
          }
        />
        <div className={styles.facilityGrid}>
          <Link to="/base/stash" className={styles.facilityCard}>
            <div className={styles.facilityPortraitWrap} aria-hidden="true">
              <img
                src={choPortrait}
                alt=""
                className={styles.facilityPortraitImage}
              />
            </div>
            <div className={styles.facilityCardContent}>
              <h2 className={styles.facilityTitle}>거점</h2>
            </div>
          </Link>

          <Link to="/base/lab" className={styles.facilityCard}>
            <div className={styles.facilityPortraitWrap} aria-hidden="true">
              <img
                src={yoonPortrait}
                alt=""
                className={styles.facilityPortraitImage}
              />
            </div>
            <div className={styles.facilityCardContent}>
              <h2 className={styles.facilityTitle}>연구소</h2>
            </div>
          </Link>

          <Link to="/base/market" className={styles.facilityCard}>
            <div className={styles.facilityPortraitWrap} aria-hidden="true">
              <img
                src={choiPortrait}
                alt=""
                className={styles.facilityPortraitImage}
              />
            </div>
            <div className={styles.facilityCardContent}>
              <h2 className={styles.facilityTitle}>거래소</h2>
            </div>
          </Link>

          <Link to="/base/quest" className={styles.facilityCard}>
            <div className={styles.facilityCardContent}>
              <h2 className={styles.facilityTitle}>임무</h2>
            </div>
          </Link>
        </div>
      </div>
    </BaseScreen>
  );
}
