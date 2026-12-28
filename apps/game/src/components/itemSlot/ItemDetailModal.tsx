import {
  CRAFT_TAG_LABELS,
  formatSynergySummary,
  getCatalogItemById,
  getCatalogItemByName,
  getItemKind,
  getWeaponTags,
  resolveCatalogWeaponData,
  WEAPON_TAG_LABELS,
  type WeaponData,
} from "@webgame/types";
import { useEffect, useId, useRef, useState } from "react";
import {
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiCloseLine,
} from "react-icons/ri";

import { resolveItemImageSrc } from "@/assets/items";
import {
  resolveItemCraftTargets,
  resolveItemRecipe,
  resolveItemSource,
} from "@/utils/resolveItemSource";

import * as styles from "./ItemDetailModal.css";

export interface ItemDetailAction {
  label: string;
  tone?: "primary" | "default" | "danger";
  disabled?: boolean;
  onClick: () => void;
}

export interface ItemDetailNotice {
  tone?: "default" | "negative";
  text: string;
}

export interface InspectedItem {
  id: string;
  masterId?: string;
  name: string;
  iconKey?: string;
  quantity?: number;
  weight: number;
  value: number;
  weaponData?: Omit<Partial<WeaponData>, "effect"> & {
    description?: string | null;
    effect?: WeaponData["effect"] | null;
  };
  slotLabel?: string;
  notice?: ItemDetailNotice;
  actions?: ItemDetailAction[];
}

interface ItemDetailModalProps {
  item: InspectedItem | null;
  onClose: () => void;
  preventClose?: boolean;
}

export default function ItemDetailModal({
  item,
  onClose,
  preventClose = false,
}: ItemDetailModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const preventCloseRef = useRef(preventClose);
  preventCloseRef.current = preventClose;
  const titleId = useId();
  const [drilldownStack, setDrilldownStack] = useState<InspectedItem[]>([]);
  const closedByAttrs = {
    closedby: preventClose ? "none" : "any",
  } as React.DialogHTMLAttributes<HTMLDialogElement>;

  const activeItem = drilldownStack[drilldownStack.length - 1] ?? item;

  useEffect(() => {
    setDrilldownStack([]);
  }, [item?.id]);

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [activeItem?.id]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (item) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return;
    }

    if (dialog.open) {
      dialog.close();
    }
  }, [item]);

  useEffect(() => {
    const dialog = dialogRef.current;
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
      if (preventCloseRef.current) {
        pressedOutside = false;
        return;
      }
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (!preventCloseRef.current && pressedOutside && isOutside(e)) {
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

  const handleNativeClose = () => {
    if (dialogRef.current) {
      dialogRef.current.returnValue = "";
    }
    if (preventCloseRef.current) {
      if (item && dialogRef.current && !dialogRef.current.open) {
        dialogRef.current.showModal();
      }
      return;
    }
    onClose();
  };

  const catalog = activeItem
    ? ((activeItem.masterId
        ? getCatalogItemById(activeItem.masterId)
        : undefined) ?? getCatalogItemByName(activeItem.name))
    : undefined;

  const mergedWeapon: WeaponData | undefined = activeItem
    ? resolveCatalogWeaponData({
        id: activeItem.masterId ?? catalog?.id ?? activeItem.id,
        name: activeItem.name,
        iconKey: activeItem.iconKey ?? catalog?.iconKey,
        weight:
          activeItem.weaponData?.weight ??
          activeItem.weight ??
          catalog?.weight ??
          0,
        value:
          activeItem.weaponData?.value ??
          activeItem.value ??
          catalog?.value ??
          0,
        damage: activeItem.weaponData?.damage ?? catalog?.damage ?? 0,
        staminaCost:
          activeItem.weaponData?.staminaCost ?? catalog?.staminaCost ?? 0,
        cooldownTicks:
          activeItem.weaponData?.cooldownTicks ?? catalog?.cooldownTicks ?? 0,
        castTicks: activeItem.weaponData?.castTicks ?? catalog?.castTicks ?? 0,
        tags: activeItem.weaponData?.tags ?? catalog?.tags,
        effect: activeItem.weaponData?.effect ?? catalog?.effect,
      })
    : undefined;

  const itemKind = mergedWeapon ? getItemKind(mergedWeapon) : "EQUIPMENT";
  const tags = mergedWeapon ? getWeaponTags(mergedWeapon) : [];
  const craftTags = catalog?.craftTags ?? [];
  const synergySummary = mergedWeapon
    ? formatSynergySummary(mergedWeapon.effect)
    : null;
  const descriptionText =
    activeItem?.weaponData?.description?.trim() ||
    catalog?.description?.trim() ||
    null;
  const resolvedItemId = catalog?.id ?? activeItem?.masterId ?? activeItem?.id;
  const itemRecipe = resolveItemRecipe(resolvedItemId);
  const itemSource = itemRecipe ? null : resolveItemSource(resolvedItemId);
  const craftTargets = activeItem
    ? resolveItemCraftTargets({
        id: resolvedItemId,
        name: activeItem.name,
        craftTags,
      })
    : [];
  const pushDrilldownItem = (targetCatalog: NonNullable<typeof catalog>) => {
    setDrilldownStack((prev) => [
      ...prev,
      {
        id: targetCatalog.id,
        masterId: targetCatalog.id,
        name: targetCatalog.name,
        iconKey: targetCatalog.iconKey,
        weight: targetCatalog.weight,
        value: targetCatalog.value,
        weaponData: targetCatalog,
      },
    ]);
  };
  const itemImageSrc = activeItem
    ? resolveItemImageSrc(activeItem.masterId ?? catalog?.id, activeItem.name)
    : undefined;
  const quantity = activeItem?.quantity ?? 1;
  const consumableBadgeLabel =
    itemKind === "CONSUMABLE"
      ? mergedWeapon?.effect?.consumable?.category === "FOOD"
        ? "음식"
        : "치료"
      : null;
  const showCombatStats =
    itemKind === "EQUIPMENT" ||
    (mergedWeapon !== undefined &&
      (mergedWeapon.damage > 0 || mergedWeapon.cooldownTicks > 0));

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={styles.dialog}
      onCancel={(e) => {
        if (preventCloseRef.current) {
          e.preventDefault();
        }
      }}
      onClose={handleNativeClose}
      {...closedByAttrs}
    >
      {activeItem && mergedWeapon && (
        <div ref={contentRef} className={styles.content}>
          <div className={styles.hero}>
            {itemImageSrc && (
              <div className={styles.heroImageWrap} aria-hidden="true">
                <img
                  src={itemImageSrc}
                  alt=""
                  draggable={false}
                  className={styles.heroImage}
                />
              </div>
            )}
            <div className={styles.header}>
              <div className={styles.titleMeta}>
                <div className={styles.titleRow}>
                  <h2 id={titleId} className={styles.title}>
                    {activeItem.name}
                  </h2>
                  {quantity > 1 && (
                    <span className={styles.quantityBadge}>×{quantity}</span>
                  )}
                </div>
              </div>
              <div className={styles.headerActions}>
                {drilldownStack.length > 0 && (
                  <button
                    type="button"
                    className={styles.backBtn}
                    aria-label="이전 아이템으로 돌아가기"
                    disabled={preventClose}
                    onClick={() => {
                      if (preventClose) return;
                      setDrilldownStack((prev) => prev.slice(0, -1));
                    }}
                  >
                    <RiArrowLeftSLine aria-hidden="true" size={14} />
                    <span>이전</span>
                  </button>
                )}
                <button
                  type="button"
                  className={styles.closeBtn}
                  aria-label="닫기"
                  autoFocus
                  disabled={preventClose}
                  onClick={() => {
                    if (preventClose) return;
                    dialogRef.current?.close();
                  }}
                >
                  <RiCloseLine aria-hidden="true" />
                </button>
              </div>
            </div>

            {(consumableBadgeLabel || tags.length > 0) && (
              <div className={styles.tagRow}>
                {consumableBadgeLabel && (
                  <span className={styles.tagBadge}>
                    {consumableBadgeLabel}
                  </span>
                )}
                {tags.map((tag) => (
                  <span key={tag} className={styles.tagBadge}>
                    {WEAPON_TAG_LABELS[tag]}
                  </span>
                ))}
              </div>
            )}
          </div>

          {showCombatStats ? (
            <div className={styles.statsGrid}>
              <div className={styles.statCell}>
                <span className={styles.statLabel}>DMG</span>
                <span className={styles.statValue}>{mergedWeapon.damage}</span>
              </div>
              <div className={styles.statCell}>
                <span className={styles.statLabel}>CD</span>
                <span className={styles.statValue}>
                  {mergedWeapon.cooldownTicks}s
                </span>
              </div>
              <div className={styles.statCell}>
                <span className={styles.statLabel}>CAST</span>
                <span className={styles.statValue}>
                  {mergedWeapon.castTicks > 0
                    ? `${mergedWeapon.castTicks}s`
                    : "즉시"}
                </span>
              </div>
              <div className={styles.statCell}>
                <span className={styles.statLabel}>STM</span>
                <span className={styles.statValue}>
                  {mergedWeapon.staminaCost}
                </span>
              </div>
              <div className={styles.statCell}>
                <span className={styles.statLabel}>WGT</span>
                <span className={styles.statValue}>
                  {mergedWeapon.weight}kg
                </span>
              </div>
              <div className={styles.statCell}>
                <span className={styles.statLabel}>VAL</span>
                <span className={styles.statValue}>{mergedWeapon.value}</span>
              </div>
            </div>
          ) : (
            <div className={styles.statsGrid}>
              <div className={styles.statCell}>
                <span className={styles.statLabel}>QTY</span>
                <span className={styles.statValue}>{quantity}</span>
              </div>
              <div className={styles.statCell}>
                <span className={styles.statLabel}>WGT</span>
                <span className={styles.statValue}>
                  {mergedWeapon.weight * quantity}kg
                </span>
              </div>
              <div className={styles.statCell}>
                <span className={styles.statLabel}>VAL</span>
                <span className={styles.statValue}>{mergedWeapon.value}</span>
              </div>
            </div>
          )}

          {(synergySummary || descriptionText) && (
            <div className={styles.synergyBox}>
              <span className={styles.synergyLabel}>효과 / 시너지</span>
              {synergySummary && (
                <span className={styles.synergyText}>{synergySummary}</span>
              )}
              {descriptionText && (
                <p className={styles.description}>{descriptionText}</p>
              )}
            </div>
          )}

          {itemRecipe && (
            <div className={styles.sourceBox}>
              <div className={styles.craftSectionHeader}>
                <span className={styles.sourceLabel}>조합 레시피</span>
                <span className={styles.craftTierBadge}>
                  T{itemRecipe.tier} · {itemRecipe.buildingLabel}
                </span>
              </div>
              <div className={styles.craftFormulaRow}>
                <button
                  type="button"
                  disabled={!itemRecipe.baseCatalog}
                  className={styles.craftLinkBadge}
                  onClick={() => {
                    if (itemRecipe.baseCatalog) {
                      pushDrilldownItem(itemRecipe.baseCatalog);
                    }
                  }}
                >
                  <span>{itemRecipe.baseName}</span>
                </button>
                {itemRecipe.materialLabels.map((label, index) => (
                  <span
                    key={`${itemRecipe.recipeId}-${label}-${index}`}
                    className={styles.craftMaterialGroup}
                  >
                    <span className={styles.craftPlus} aria-hidden="true">
                      +
                    </span>
                    <span className={styles.craftStaticBadge}>{label}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {itemSource && (
            <div className={styles.sourceBox}>
              <span className={styles.sourceLabel}>출처</span>
              <span className={styles.sourceText}>{itemSource}</span>
            </div>
          )}

          {craftTags.length > 0 && (
            <div className={styles.sourceBox}>
              <span className={styles.sourceLabel}>조합 태그</span>
              <div className={styles.craftBadgeRow}>
                {craftTags.map((tag) => (
                  <span key={tag} className={styles.craftStaticBadge}>
                    {CRAFT_TAG_LABELS[tag]}
                  </span>
                ))}
              </div>
            </div>
          )}

          {craftTargets.length > 0 && (
            <div className={styles.sourceBox}>
              <span className={styles.sourceLabel}>조합 가능</span>
              <div className={styles.craftBadgeRow}>
                {craftTargets.map((target) => (
                  <button
                    key={target.recipeId}
                    type="button"
                    disabled={!target.resultCatalog}
                    className={styles.craftLinkBadge}
                    onClick={() => {
                      if (target.resultCatalog) {
                        pushDrilldownItem(target.resultCatalog);
                      }
                    }}
                  >
                    <span>{target.resultName}</span>
                    {target.resultCatalog && (
                      <RiArrowRightSLine aria-hidden="true" size={12} />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeItem.notice && (
            <div
              role={activeItem.notice.tone === "negative" ? "alert" : "status"}
              className={styles.noticeBox({
                tone: activeItem.notice.tone ?? "default",
              })}
            >
              {activeItem.notice.text}
            </div>
          )}

          {activeItem.actions && activeItem.actions.length > 0 && (
            <div className={styles.actionRow}>
              {activeItem.actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  disabled={action.disabled}
                  className={styles.actionButton({
                    tone: action.tone ?? "default",
                  })}
                  onClick={action.onClick}
                >
                  {action.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
