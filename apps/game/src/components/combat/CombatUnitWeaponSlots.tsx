import { getCatalogItemById, getCatalogItemByName } from "@webgame/types";
import { useAtomValue } from "jotai";

import { combatProjectionAtom } from "@/atoms/combatProjectionAtom";
import { currentTimeAtom } from "@/atoms/globalAtom";
import * as slotStyles from "@/components/itemSlot/ItemSlot.css";
import ItemSlotContent from "@/components/itemSlot/ItemSlotContent";
import {
  getRemainingCooldownTicks,
  getSlotProjection,
  type UnitCombatProjection,
} from "@/utils/combatProjection";
import { useSlotInteraction } from "@/utils/hooks/useSlotInteraction";

import * as styles from "./CombatUnitWeaponSlots.css";

const SLOT_INDICES = [0, 1, 2, 3, 4, 5];

interface CombatUnitWeaponSlotsProps {
  unit: UnitCombatProjection;
}

export function CombatUnitWeaponSlots({ unit }: CombatUnitWeaponSlotsProps) {
  const projection = useAtomValue(combatProjectionAtom);
  const currentTime = useAtomValue(currentTimeAtom);
  const { onInspectSlot } = useSlotInteraction();

  return (
    <div className={styles.slotRow}>
      {SLOT_INDICES.map((slotIndex) => {
        const weapon = unit.equippedWeapons.find(
          (entry) => entry.slotIndex === slotIndex,
        )?.weapon;
        if (!weapon) {
          return (
            <div
              key={slotIndex}
              className={slotStyles.slot({ state: "empty" })}
              aria-hidden="true"
            />
          );
        }

        const slot = getSlotProjection(projection, unit.id, slotIndex);
        const isAttacking = slot?.lastCooldown?.timestamp === currentTime;
        const isCasting = unit.castingSlots.has(slotIndex);
        const cooldown =
          isAttacking || isCasting
            ? 0
            : getRemainingCooldownTicks(slot, currentTime);
        const catalogItem =
          getCatalogItemById(weapon.id) ?? getCatalogItemByName(weapon.name);
        const itemId = catalogItem?.id ?? weapon.id;

        return (
          <button
            key={slotIndex}
            type="button"
            className={`${slotStyles.slot({
              state: isAttacking
                ? "attacking"
                : isCasting
                  ? "casting"
                  : "occupied",
            })} ${styles.weaponButton}`}
            aria-label={`${weapon.name} 상세 보기`}
            disabled={!onInspectSlot}
            onClick={() =>
              onInspectSlot?.({
                source: "combatant",
                index: slotIndex,
                ownerName: unit.name,
                weaponData: weapon,
                item: {
                  id: `${unit.id}-slot-${slotIndex}`,
                  masterId: itemId,
                  name: weapon.name,
                  iconKey: catalogItem?.iconKey,
                  weight: weapon.weight ?? catalogItem?.weight ?? 0,
                  value: catalogItem?.value ?? 0,
                },
              })
            }
          >
            <ItemSlotContent
              name={weapon.name}
              itemId={itemId}
              iconKey={catalogItem?.iconKey}
              showCraftTags={false}
            />
            {cooldown > 0 && (
              <span className={styles.cooldown}>{Math.ceil(cooldown)}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
