import { useDndContext } from "@dnd-kit/core";
import {
  getCatalogItemById,
  isConsumableWeaponEffect,
  resolveCatalogWeaponData,
  type WeaponData,
} from "@webgame/types";
import { useAtomValue } from "jotai";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { RiCloseLine } from "react-icons/ri";

import { isCombatAtom } from "@/atoms/raidAtom";
import EquipmentSlot from "@/components/itemSlot/EquipmentSlot";
import SlotManager from "@/components/itemSlot/SlotManager";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";
import {
  computeEquipmentSynergyPreview,
  computeLoadoutSynergySummary,
  projectEquipmentForDrag,
  type SlotPreviewHighlight,
} from "@/utils/synergyPreview";

import * as styles from "./Equipment.css";

interface EquipmentProps {
  characterData: CharacterData | undefined;
  isLoading: boolean;
  className?: string;
  layout?: "row" | "grid";
}

const EQUIPMENT_SKELETON_SLOTS = [0, 1, 2, 3, 4, 5] as const;

const Equipment = memo(
  ({ characterData, isLoading, className, layout = "row" }: EquipmentProps) => {
    const isCombat = useAtomValue(isCombatAtom);
    const { active, over } = useDndContext();
    const [hoveredSlotIndex, setHoveredSlotIndex] = useState<number | null>(
      null,
    );
    const [focusedSlotIndex, setFocusedSlotIndex] = useState<number | null>(
      null,
    );
    const [synergySheetOpen, setSynergySheetOpen] = useState(false);
    const synergyDialogRef = useRef<HTMLDialogElement>(null);
    const synergyTitleId = useId();
    const closedByAttrs = {
      closedby: "any",
    } as React.DialogHTMLAttributes<HTMLDialogElement>;

    const equipmentItems = useMemo(
      () => characterData?.equipment ?? [],
      [characterData?.equipment],
    );

    const resolvedWeapons = useMemo<Array<WeaponData | null>>(() => {
      const rawEquipment = characterData?.raw.equipment ?? [];
      return equipmentItems.map((_, idx) => {
        const weapon = rawEquipment[idx]?.weaponMaster;
        if (!weapon) return null;
        return resolveCatalogWeaponData({
          ...weapon,
          description: weapon.description ?? undefined,
          effect: weapon.effect ?? undefined,
        });
      });
    }, [characterData?.raw.equipment, equipmentItems]);

    const slotIds = useMemo(
      () => equipmentItems.map((item) => String(item.id)),
      [equipmentItems],
    );

    const resolveExternalWeapon = useCallback(
      (activeId: string) => {
        if (activeId.startsWith("stash:")) {
          const masterId = activeId.slice("stash:".length);
          const catalogItem = getCatalogItemById(masterId);
          if (!catalogItem || isConsumableWeaponEffect(catalogItem.effect)) {
            return null;
          }
          const weapon = resolveCatalogWeaponData(catalogItem);
          return { weapon, weightDelta: weapon.weight };
        }
        const invEntry = characterData?.raw.inventory.find(
          (entry) => entry.id === activeId,
        );
        const master = invEntry?.weaponMaster;
        if (!master || isConsumableWeaponEffect(master.effect)) {
          return null;
        }
        const weapon = resolveCatalogWeaponData({
          ...master,
          description: master.description ?? undefined,
          effect: master.effect ?? undefined,
        });
        return { weapon, weightDelta: 0 };
      },
      [characterData?.raw.inventory],
    );

    const dragProjection = useMemo(() => {
      if (isCombat) return null;
      return projectEquipmentForDrag({
        weapons: resolvedWeapons,
        slotIds,
        activeId: active ? String(active.id) : null,
        overId: over ? String(over.id) : null,
        resolveExternalWeapon,
        baseWeight: characterData?.raw.weight ?? 0,
      });
    }, [
      isCombat,
      resolvedWeapons,
      slotIds,
      active,
      over,
      resolveExternalWeapon,
      characterData?.raw.weight,
    ]);

    const previewHighlightByOriginalSlot = useMemo<
      ReadonlyMap<number, SlotPreviewHighlight>
    >(() => {
      if (isCombat || !dragProjection) return new Map();
      const activeFocus =
        dragProjection.dragFocusProjectedIndex ??
        hoveredSlotIndex ??
        focusedSlotIndex;
      const preview = computeEquipmentSynergyPreview(
        dragProjection.projectedWeapons,
        activeFocus,
      );
      if (!preview) return new Map();

      const mapped = new Map<number, SlotPreviewHighlight>();
      for (const [projectedIdx, highlight] of preview.slotHighlights) {
        const originalIdx =
          dragProjection.projectedToOriginalIndex[projectedIdx];
        if (originalIdx !== undefined) {
          mapped.set(originalIdx, highlight);
        }
      }
      return mapped;
    }, [isCombat, dragProjection, hoveredSlotIndex, focusedSlotIndex]);

    const synergySummaryItems = useMemo(() => {
      if (isCombat || !dragProjection) return [];
      return computeLoadoutSynergySummary({
        weapons: dragProjection.projectedWeapons,
        geneIds: characterData?.raw.geneProfile?.slots,
        weight: dragProjection.projectedWeight,
        maxWeight: characterData?.raw.maxWeight ?? 0,
      });
    }, [
      isCombat,
      dragProjection,
      characterData?.raw.geneProfile?.slots,
      characterData?.raw.maxWeight,
    ]);

    const activeSynergyCount = useMemo(
      () => synergySummaryItems.filter((entry) => entry.met).length,
      [synergySummaryItems],
    );

    useEffect(() => {
      if (isCombat || synergySummaryItems.length === 0) {
        setSynergySheetOpen(false);
      }
    }, [isCombat, synergySummaryItems.length]);

    useEffect(() => {
      const dialog = synergyDialogRef.current;
      if (!dialog) return;
      if (synergySheetOpen) {
        if (!dialog.open) {
          dialog.showModal();
        }
        return;
      }
      if (dialog.open) {
        dialog.close();
      }
    }, [synergySheetOpen]);

    useEffect(() => {
      const dialog = synergyDialogRef.current;
      if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };

      let pressedOutside = false;
      const handlePointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const handlePointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };

      dialog.addEventListener("pointerdown", handlePointerDown);
      dialog.addEventListener("pointerup", handlePointerUp);
      return () => {
        dialog.removeEventListener("pointerdown", handlePointerDown);
        dialog.removeEventListener("pointerup", handlePointerUp);
      };
    }, []);

    const baseClass = styles.container({ layout, combat: isCombat });
    const containerClass = className ? `${baseClass} ${className}` : baseClass;

    if (isLoading) {
      return (
        <div
          className={containerClass}
          aria-busy="true"
          aria-label="배치 장비 불러오는 중"
        >
          {EQUIPMENT_SKELETON_SLOTS.map((slotIndex) => (
            <div
              key={slotIndex}
              className={styles.skeletonSlot}
              aria-hidden="true"
            />
          ))}
        </div>
      );
    }

    return (
      <div className={styles.wrapper({ layout })}>
        <div className={containerClass}>
          <SlotManager items={equipmentItems} sortable>
            {(item, index) => {
              const preview = !isCombat
                ? previewHighlightByOriginalSlot.get(index)
                : undefined;
              return (
                <EquipmentSlot
                  item={item}
                  index={index}
                  characterData={characterData}
                  previewRole={preview?.role ?? null}
                  previewBadge={preview?.badge ?? null}
                  onPreviewEnter={() => setHoveredSlotIndex(index)}
                  onPreviewLeave={() =>
                    setHoveredSlotIndex((prev) =>
                      prev === index ? null : prev,
                    )
                  }
                  onPreviewFocus={() => setFocusedSlotIndex(index)}
                  onPreviewBlur={() =>
                    setFocusedSlotIndex((prev) =>
                      prev === index ? null : prev,
                    )
                  }
                />
              );
            }}
          </SlotManager>
        </div>

        {!isCombat && synergySummaryItems.length > 0 && (
          <div className={styles.synergySummaryBar({ layout })}>
            <button
              type="button"
              className={styles.synergyTriggerButton}
              aria-haspopup="dialog"
              aria-expanded={synergySheetOpen}
              aria-label={`장비 및 유전자 시너지 ${activeSynergyCount}/${synergySummaryItems.length} 활성 상세 보기`}
              onClick={() => setSynergySheetOpen(true)}
            >
              <span
                className={styles.synergyTriggerDot({
                  active: activeSynergyCount > 0,
                })}
                aria-hidden="true"
              />
              <span>시너지</span>
              <span
                className={styles.synergyTriggerCount({
                  active: activeSynergyCount > 0,
                })}
              >
                {activeSynergyCount}/{synergySummaryItems.length}
              </span>
            </button>
          </div>
        )}

        <dialog
          ref={synergyDialogRef}
          aria-labelledby={synergyTitleId}
          className={styles.synergyDialog}
          onClose={() => setSynergySheetOpen(false)}
          {...closedByAttrs}
        >
          {synergySheetOpen && synergySummaryItems.length > 0 && (
            <>
              <div className={styles.synergySheetHandleWrap} aria-hidden="true">
                <div className={styles.synergySheetHandle} />
              </div>
              <div className={styles.synergySheetHeader}>
                <div className={styles.synergySheetTitleGroup}>
                  <h2 id={synergyTitleId} className={styles.synergySheetTitle}>
                    시너지 현황
                  </h2>
                  <span className={styles.synergySheetSummaryBadge}>
                    {activeSynergyCount}/{synergySummaryItems.length}
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.synergySheetCloseBtn}
                  aria-label="닫기"
                  onClick={() => synergyDialogRef.current?.close()}
                >
                  <RiCloseLine aria-hidden="true" />
                </button>
              </div>
              <ul className={styles.synergySheetList}>
                {synergySummaryItems.map((entry) => (
                  <li
                    key={entry.id}
                    className={styles.synergySheetItem({ met: entry.met })}
                  >
                    <div className={styles.synergySheetItemLeft}>
                      <span
                        className={styles.synergyTriggerDot({
                          active: entry.met,
                        })}
                        aria-hidden="true"
                      />
                      <span className={styles.synergySheetItemLabel}>
                        {entry.label}
                      </span>
                    </div>
                    <span
                      className={styles.synergySheetItemDetail({
                        met: entry.met,
                      })}
                    >
                      {entry.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </dialog>
      </div>
    );
  },
);

export default Equipment;
