import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { WeaponData } from "@webgame/types";
import * as webgameTypes from "@webgame/types";

import {
  computeEquipmentSynergyPreview,
  computeLoadoutSynergySummary,
  projectEquipmentForDrag,
} from "./synergyPreview.ts";

const { getCatalogItemById, resolveCatalogWeaponData } = webgameTypes;

function resolveCatalog(id: string): WeaponData {
  const item = getCatalogItemById(id);
  assert.ok(item, `Missing catalog item ${id}`);
  return resolveCatalogWeaponData(item);
}

describe("synergyPreview", () => {
  it("computes outgoing targets and incoming sources for positional and tag synergies", () => {
    const carbine = resolveCatalog("hanlim-relief-carbine"); // target: NEXT, critChanceBonus: 0.15
    const dagger = resolveCatalog("wpn_dagger"); // target: NEXT, hasteTicks: 1
    const sniper = resolveCatalog("wpn_sniper"); // no target

    const weapons: Array<WeaponData | null> = [
      carbine,
      dagger,
      sniper,
      null,
      null,
      null,
    ];

    // Focusing slot 0 (carbine) targets slot 1 (dagger)
    const preview0 = computeEquipmentSynergyPreview(weapons, 0);
    assert.ok(preview0);
    assert.deepEqual(preview0.outgoingTargets, [1]);
    assert.deepEqual(preview0.incomingSources, []);
    assert.equal(preview0.slotHighlights.get(0)?.role, "focus");
    assert.equal(preview0.slotHighlights.get(1)?.role, "target");
    assert.equal(preview0.slotHighlights.get(1)?.badge, "+15% 치명타");

    // Focusing slot 1 (dagger) receives from slot 0 (carbine) and targets slot 2 (sniper)
    const preview1 = computeEquipmentSynergyPreview(weapons, 1);
    assert.ok(preview1);
    assert.deepEqual(preview1.outgoingTargets, [2]);
    assert.deepEqual(preview1.incomingSources, [0]);
    assert.equal(preview1.slotHighlights.get(0)?.role, "source");
    assert.equal(preview1.slotHighlights.get(1)?.role, "focus");
    assert.equal(preview1.slotHighlights.get(2)?.role, "target");
    assert.equal(preview1.slotHighlights.get(2)?.badge, "-1t");
  });

  it("projects internal drag reordering and maps highlights back to original slot indices", () => {
    const carbine = resolveCatalog("hanlim-relief-carbine"); // NEXT
    const dagger = resolveCatalog("wpn_dagger");
    const sniper = resolveCatalog("wpn_sniper");

    const weapons: Array<WeaponData | null> = [
      carbine,
      dagger,
      sniper,
      null,
      null,
      null,
    ];
    const slotIds = ["eq-0", "eq-1", "eq-2", "empty-3", "empty-4", "empty-5"];

    // Dragging slot 0 (carbine) over slot 1 (dagger)
    const projection = projectEquipmentForDrag({
      weapons,
      slotIds,
      activeId: "eq-0",
      overId: "eq-1",
      baseWeight: 20,
    });

    assert.equal(projection.dragFocusProjectedIndex, 1);
    assert.equal(projection.projectedWeapons[1]?.id, carbine.id);
    assert.equal(projection.projectedToOriginalIndex[1], 0);
    assert.equal(projection.projectedToOriginalIndex[2], 2);

    const preview = computeEquipmentSynergyPreview(
      projection.projectedWeapons,
      projection.dragFocusProjectedIndex,
    );
    assert.ok(preview);
    // In projected layout, carbine at index 1 targets sniper at index 2
    assert.deepEqual(preview.outgoingTargets, [2]);
    assert.equal(projection.projectedToOriginalIndex[2], 2);
  });

  it("computes perTag, perEquippedTag, and weightRatioBonus summary items with condition status", () => {
    const ceramic = resolveCatalog("mat-ceramic"); // perTag: ARMOR +2SHD
    const titanium = resolveCatalog("mat-titanium"); // tags include ARMOR
    const carbine = resolveCatalog("hanlim-relief-carbine"); // FIREARM
    const sniper = resolveCatalog("wpn_sniper"); // FIREARM

    const weapons: Array<WeaponData | null> = [
      ceramic,
      titanium,
      carbine,
      sniper,
      null,
      null,
    ];

    // gene-u-doyun-c has perEquippedTag FIREARM (+4% crit each)
    // gene-u-haerin-c has weightRatioBonus minWeightRatio 0.5 (+12SHD, +4 melee)
    const unmetSummary = computeLoadoutSynergySummary({
      weapons,
      geneIds: ["gene-u-doyun-c", "gene-u-haerin-c"],
      weight: 20,
      maxWeight: 60,
    });

    const armorPerTag = unmetSummary.find((i) => i.kind === "PER_TAG");
    assert.ok(armorPerTag);
    assert.equal(armorPerTag.met, true);
    assert.ok(armorPerTag.label.includes("×2"));
    assert.ok(armorPerTag.detail.includes("+4 보호막"));

    const firearmGene = unmetSummary.find((i) => i.kind === "GENE_TAG");
    assert.ok(firearmGene);
    assert.equal(firearmGene.met, true);
    assert.ok(firearmGene.label.includes("×2"));
    assert.ok(firearmGene.detail.includes("+8% 치명타"));

    const weightUnmet = unmetSummary.find((i) => i.kind === "WEIGHT_RATIO");
    assert.ok(weightUnmet);
    assert.equal(weightUnmet.met, false);
    assert.equal(weightUnmet.detail, "미달");

    const metSummary = computeLoadoutSynergySummary({
      weapons,
      geneIds: ["gene-u-haerin-c"],
      weight: 35,
      maxWeight: 60,
    });
    const weightMet = metSummary.find((i) => i.kind === "WEIGHT_RATIO");
    assert.ok(weightMet);
    assert.equal(weightMet.met, true);
    assert.ok(weightMet.detail.includes("+12 보호막"));
  });
});
