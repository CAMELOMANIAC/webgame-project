import { useSetAtom } from "jotai";
import { useEffect } from "react";

import { isRetreatSpotlightAtom } from "@/atoms/battleLayoutAtom";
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
    retreatGauge,
    retreatClosedState,
    retreatWindow,
    retreatPending,
    retreatReady,
    chooseRetreat,
    continueCombat,
  } = useFieldCombat(characterData);

  const spotlightActive = isCombat && retreatReady;

  useEffect(() => {
    setIsRetreatSpotlight(spotlightActive);
    return () => {
      setIsRetreatSpotlight(false);
    };
  }, [spotlightActive, setIsRetreatSpotlight]);

  if (!isCombat) {
    return null;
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
