import { RetreatButton } from "@/components/combat/RetreatButton";
import { useFieldCombat } from "@/utils/hooks/useFieldCombat";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";

interface FieldCombatControllerProps {
  characterData: CharacterData | undefined;
}

export function FieldCombatController({
  characterData,
}: FieldCombatControllerProps) {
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
