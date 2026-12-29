import { useAtomValue, useSetAtom } from "jotai";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import {
  combatSheetRetreatHostAtom,
  isRetreatSpotlightAtom,
  selectedCombatantIdAtom,
} from "@/atoms/battleLayoutAtom";
import { CombatSummaryOverlay } from "@/components/combat/CombatSummaryOverlay";
import { CombatVictoryBanner } from "@/components/combat/CombatVictoryBanner";
import { RetreatButton } from "@/components/combat/RetreatButton";
import * as styles from "@/components/combat/RetreatButton.css";
import { useFieldCombat } from "@/utils/hooks/useFieldCombat";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";

interface FieldCombatControllerProps {
  characterData: CharacterData | undefined;
}

export function FieldCombatController({
  characterData,
}: FieldCombatControllerProps) {
  const setIsRetreatSpotlight = useSetAtom(isRetreatSpotlightAtom);
  const setSelectedCombatantId = useSetAtom(selectedCombatantIdAtom);
  const sheetRetreatHost = useAtomValue(combatSheetRetreatHostAtom);
  const {
    isCombat,
    isCombatSummaryOpen,
    summaryBattleLog,
    dismissCombatSummary,
    isVictoryTransition,
    skipVictoryTransition,
    retreatGauge,
    retreatClosedState,
    retreatWindow,
    retreatPending,
    retreatReady,
    chooseRetreat,
    continueCombat,
  } = useFieldCombat(characterData);

  const spotlightActive =
    isCombat && retreatReady && !isCombatSummaryOpen && !isVictoryTransition;

  useEffect(() => {
    setIsRetreatSpotlight(spotlightActive);
    return () => {
      setIsRetreatSpotlight(false);
    };
  }, [spotlightActive, setIsRetreatSpotlight]);

  if (!isCombat) {
    return null;
  }

  if (isVictoryTransition) {
    return <CombatVictoryBanner onSkip={skipVictoryTransition} />;
  }

  if (isCombatSummaryOpen && summaryBattleLog) {
    return (
      <CombatSummaryOverlay
        battleLog={summaryBattleLog}
        characterId={characterData?.raw.id}
        onDismiss={dismissCombatSummary}
      />
    );
  }

  // 고르고 나면 멈춰 둔 전투가 이어지도록 무장 시트도 닫는다.
  const decide = (choose: () => void) => () => {
    setSelectedCombatantId(null);
    choose();
  };

  const retreatButton = (
    <RetreatButton
      gauge={retreatGauge}
      closedState={retreatClosedState}
      countdown={retreatWindow}
      pending={retreatPending}
      onRetreat={retreatReady ? decide(chooseRetreat) : undefined}
      onContinue={retreatReady ? decide(continueCombat) : undefined}
    />
  );

  // 퇴각 시간은 무장 시트를 보는 동안에도 흐르므로, 버튼을 시트 위로 옮겨 바로 누를 수 있게 한다.
  if (!retreatReady || !sheetRetreatHost) return retreatButton;
  return (
    <>
      <div className={styles.placeholder} aria-hidden="true" />
      {createPortal(retreatButton, sheetRetreatHost)}
    </>
  );
}
