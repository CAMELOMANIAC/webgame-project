import { useSetAtom } from "jotai";
import { useEffect } from "react";

import { isRetreatSpotlightAtom } from "@/atoms/battleLayoutAtom";
import { CombatSummaryOverlay } from "@/components/combat/CombatSummaryOverlay";
import { RetreatButton } from "@/components/combat/RetreatButton";
import { useFieldCombat } from "@/utils/hooks/useFieldCombat";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";

interface FieldCombatControllerProps {
  characterData: CharacterData | undefined;
}

export function FieldCombatController({
  characterData,
}: FieldCombatControllerProps) {
  const setIsRetreatSpotlight = useSetAtom(isRetreatSpotlightAtom);
  const {
    isCombat,
    isCombatSummaryOpen,
    summaryBattleLog,
    dismissCombatSummary,
    retreatGauge,
    retreatClosedState,
    retreatWindow,
    retreatPending,
    retreatReady,
    chooseRetreat,
    continueCombat,
  } = useFieldCombat(characterData);

  const spotlightActive = isCombat && retreatReady && !isCombatSummaryOpen;

  useEffect(() => {
    setIsRetreatSpotlight(spotlightActive);
    return () => {
      setIsRetreatSpotlight(false);
    };
  }, [spotlightActive, setIsRetreatSpotlight]);

  if (!isCombat) {
    return null;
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

  return (
    <RetreatButton
      gauge={retreatGauge}
      closedState={retreatClosedState}
      countdown={retreatWindow}
      pending={retreatPending}
      onRetreat={retreatReady ? chooseRetreat : undefined}
      onContinue={retreatReady ? continueCombat : undefined}
    />
  );
}
