import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FATIGUE_RULES } from "@webgame/types";

import { resolveFatigueStatus, resolveWeightStatus } from "./fieldStatus.ts";
import {
  EXHAUSTED_MULTIPLIER_LABEL,
  EXHAUSTED_STATUS_BADGE_LABEL,
} from "./uiCopy.ts";

describe("fieldStatus thresholds", () => {
  it("keeps exhausted badge copy in sync with FATIGUE_RULES.exhaustedTravelMultiplier", () => {
    assert.equal(
      EXHAUSTED_MULTIPLIER_LABEL,
      `×${FATIGUE_RULES.exhaustedTravelMultiplier}`,
    );
    assert.equal(
      EXHAUSTED_STATUS_BADGE_LABEL,
      `탈진 · 이동 ×${FATIGUE_RULES.exhaustedTravelMultiplier}`,
    );
  });

  it("classifies fatigue into default, warning (<=20%), and negative (<=0)", () => {
    assert.deepEqual(resolveFatigueStatus(undefined, 100), {
      tone: "default",
      badge: null,
    });
    assert.deepEqual(resolveFatigueStatus(21, 100), {
      tone: "default",
      badge: null,
    });
    assert.deepEqual(resolveFatigueStatus(20, 100), {
      tone: "warning",
      badge: "주의",
    });
    assert.deepEqual(resolveFatigueStatus(1, 100), {
      tone: "warning",
      badge: "주의",
    });
    assert.deepEqual(resolveFatigueStatus(0, 100), {
      tone: "negative",
      badge: EXHAUSTED_STATUS_BADGE_LABEL,
    });
    assert.deepEqual(resolveFatigueStatus(-5, 100), {
      tone: "negative",
      badge: EXHAUSTED_STATUS_BADGE_LABEL,
    });
  });

  it("classifies weight into default (<80%), warning (>=80%), and negative (>=100%)", () => {
    assert.deepEqual(resolveWeightStatus(undefined, 40), {
      tone: "default",
      badge: null,
    });
    assert.deepEqual(resolveWeightStatus(35, 0), {
      tone: "default",
      badge: null,
    });
    assert.deepEqual(resolveWeightStatus(31.9, 40), {
      tone: "default",
      badge: null,
    });
    assert.deepEqual(resolveWeightStatus(32, 40), {
      tone: "warning",
      badge: "주의",
    });
    assert.deepEqual(resolveWeightStatus(35, 40), {
      tone: "warning",
      badge: "주의",
    });
    assert.deepEqual(resolveWeightStatus(39.9, 40), {
      tone: "warning",
      badge: "주의",
    });
    assert.deepEqual(resolveWeightStatus(40, 40), {
      tone: "negative",
      badge: "한도",
    });
    assert.deepEqual(resolveWeightStatus(42, 40), {
      tone: "negative",
      badge: "한도",
    });
  });
});
