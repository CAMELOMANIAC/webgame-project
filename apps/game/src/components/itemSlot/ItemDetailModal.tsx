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
import { RiArrowLeftSLine, RiArrowRightSLine } from "react-icons/ri";

import { BottomSheetDialog } from "@/components/common/BottomSheetDialog";
import {
  resolveItemCraftTargets,
  resolveItemRecipe,
} from "@/utils/resolveItemRecipe";
import { STAT_LABELS } from "@/utils/uiCopy";
import { useDeferredItemSource } from "@/utils/useDeferredItemSource";

import * as styles from "./ItemDetailModal.css";

export interface ItemDetailAction {
  label: string;
  tone?: "primary" | "default" | "danger";
  disabled?: boolean;
  onClick: () => void;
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
  overweight?: boolean;
  actions?: ItemDetailAction[];
}

interface ItemDetailModalProps {
  item: InspectedItem | null;
  onClose: () => void;
  preventClose?: boolean;
}

type DetailTab = "overview" | "craft";

export default function ItemDetailModal({
  item,
  onClose,
  preventClose = false,
}: ItemDetailModalProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const overviewTabId = useId();
  const craftTabId = useId();
  const overviewPanelId = useId();
  const craftPanelId = useId();
  const [drilldownStack, setDrilldownStack] = useState<InspectedItem[]>([]);
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");

  const activeItem = drilldownStack[drilldownStack.length - 1] ?? item;

  useEffect(() => {
    setDrilldownStack([]);
  }, [item?.id]);

  useEffect(() => {
    setActiveTab("overview");
    contentRef.current?.scrollTo({ top: 0 });
  }, [activeItem?.id]);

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
  const itemSource = useDeferredItemSource({
    itemId: resolvedItemId,
    enabled: Boolean(activeItem && !itemRecipe && resolvedItemId),
  });
  const craftTargets = activeItem
    ? resolveItemCraftTargets({
        id: resolvedItemId,
        name: activeItem.name,
        craftTags,
      })
    : [];
  const hasCraftOrSource = Boolean(
    itemRecipe || itemSource || craftTags.length > 0 || craftTargets.length > 0,
  );
  const effectiveTab: DetailTab = hasCraftOrSource ? activeTab : "overview";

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

  const hasContent = Boolean(activeItem && mergedWeapon);
  const headerMeta =
    consumableBadgeLabel || tags.length > 0 ? (
      <div className={styles.tagRow}>
        {consumableBadgeLabel && (
          <span className={styles.tagBadge}>{consumableBadgeLabel}</span>
        )}
        {tags.map((tag) => (
          <span key={tag} className={styles.tagBadge}>
            {WEAPON_TAG_LABELS[tag]}
          </span>
        ))}
      </div>
    ) : undefined;

  return (
    <BottomSheetDialog
      open={item !== null}
      renderContent={hasContent}
      onClose={onClose}
      preventClose={preventClose}
      maxHeight="tall"
      showDragHandle
      autoFocusClose
      title={activeItem?.name}
      titleAddon={
        quantity > 1 ? (
          <span className={styles.quantityBadge}>×{quantity}</span>
        ) : undefined
      }
      headerMeta={headerMeta}
      headerActions={
        drilldownStack.length > 0 ? (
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
            <RiArrowLeftSLine aria-hidden="true" size={16} />
            <span>이전</span>
          </button>
        ) : undefined
      }
    >
      {activeItem && mergedWeapon && (
        <>
          {hasCraftOrSource && (
            <nav aria-label="상세 탭" role="tablist" className={styles.tabBar}>
              <button
                id={overviewTabId}
                type="button"
                role="tab"
                aria-selected={effectiveTab === "overview"}
                aria-controls={overviewPanelId}
                className={styles.tabButton({
                  active: effectiveTab === "overview",
                })}
                onClick={() => {
                  setActiveTab("overview");
                  contentRef.current?.scrollTo({ top: 0 });
                }}
              >
                개요
              </button>
              <button
                id={craftTabId}
                type="button"
                role="tab"
                aria-selected={effectiveTab === "craft"}
                aria-controls={craftPanelId}
                className={styles.tabButton({
                  active: effectiveTab === "craft",
                })}
                onClick={() => {
                  setActiveTab("craft");
                  contentRef.current?.scrollTo({ top: 0 });
                }}
              >
                조합·출처
              </button>
            </nav>
          )}

          <div
            ref={contentRef}
            id={effectiveTab === "overview" ? overviewPanelId : craftPanelId}
            role={hasCraftOrSource ? "tabpanel" : undefined}
            aria-labelledby={
              hasCraftOrSource
                ? effectiveTab === "overview"
                  ? overviewTabId
                  : craftTabId
                : undefined
            }
            className={styles.scrollBody}
          >
            {effectiveTab === "overview" ? (
              <>
                {showCombatStats ? (
                  <div className={styles.statsGrid}>
                    <div className={styles.statCell}>
                      <span className={styles.statLabel}>
                        {STAT_LABELS.damage}
                      </span>
                      <span className={styles.statValue()}>
                        {mergedWeapon.damage}
                      </span>
                    </div>
                    <div className={styles.statCell}>
                      <span className={styles.statLabel}>
                        {STAT_LABELS.cooldown}
                      </span>
                      <span className={styles.statValue()}>
                        {mergedWeapon.cooldownTicks}s
                      </span>
                    </div>
                    <div className={styles.statCell}>
                      <span className={styles.statLabel}>
                        {STAT_LABELS.cast}
                      </span>
                      <span
                        className={styles.statValue({
                          tone:
                            mergedWeapon.castTicks === 0
                              ? "positive"
                              : "default",
                        })}
                      >
                        {mergedWeapon.castTicks > 0
                          ? `${mergedWeapon.castTicks}s`
                          : "즉시"}
                      </span>
                    </div>
                    <div className={styles.statCell}>
                      <span className={styles.statLabel}>
                        {STAT_LABELS.stamina}
                      </span>
                      <span className={styles.statValue()}>
                        {mergedWeapon.staminaCost}
                      </span>
                    </div>
                    <div className={styles.statCell}>
                      <span className={styles.statLabel}>
                        {STAT_LABELS.weight}
                      </span>
                      <span
                        className={styles.statValue({
                          tone: activeItem.overweight ? "negative" : "default",
                        })}
                      >
                        {mergedWeapon.weight}kg
                      </span>
                    </div>
                    <div className={styles.statCell}>
                      <span className={styles.statLabel}>
                        {STAT_LABELS.value}
                      </span>
                      <span className={styles.statValue()}>
                        {mergedWeapon.value}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className={styles.statsGrid}>
                    <div className={styles.statCell}>
                      <span className={styles.statLabel}>
                        {STAT_LABELS.quantity}
                      </span>
                      <span className={styles.statValue()}>{quantity}</span>
                    </div>
                    <div className={styles.statCell}>
                      <span className={styles.statLabel}>
                        {STAT_LABELS.weight}
                      </span>
                      <span
                        className={styles.statValue({
                          tone: activeItem.overweight ? "negative" : "default",
                        })}
                      >
                        {mergedWeapon.weight * quantity}kg
                      </span>
                    </div>
                    <div className={styles.statCell}>
                      <span className={styles.statLabel}>
                        {STAT_LABELS.value}
                      </span>
                      <span className={styles.statValue()}>
                        {mergedWeapon.value}
                      </span>
                    </div>
                  </div>
                )}

                {(synergySummary || descriptionText) && (
                  <div className={styles.synergyBox}>
                    <div className={styles.synergyHeader}>
                      <span className={styles.synergyLabel}>효과 / 시너지</span>
                      {synergySummary && (
                        <span
                          className={styles.synergyDot}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    {synergySummary && (
                      <span className={styles.synergyText}>
                        {synergySummary}
                      </span>
                    )}
                    {descriptionText && (
                      <p className={styles.description}>{descriptionText}</p>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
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
                          <span className={styles.craftStaticBadge}>
                            {label}
                          </span>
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
                            <RiArrowRightSLine aria-hidden="true" size={14} />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {activeItem.actions && activeItem.actions.length > 0 && (
            <footer className={styles.footer}>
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
            </footer>
          )}
        </>
      )}
    </BottomSheetDialog>
  );
}
