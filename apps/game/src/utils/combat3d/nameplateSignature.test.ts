import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildNameplateSignature } from "./nameplateSignature.ts";
import type { CombatUnitVitals } from "./types.ts";

describe("buildNameplateSignature", () => {
  const baseVitals: CombatUnitVitals = {
    hp: 180,
    maxHp: 260,
    shield: 40,
    activeStatuses: [
      ["OVERHEAT", 2],
      ["CORROSION", 1],
    ],
    isCasting: false,
  };

  it("produces identical signatures when vitals and selection state are unchanged", () => {
    const first = buildNameplateSignature(baseVitals, false);
    const second = buildNameplateSignature(
      {
        ...baseVitals,
        activeStatuses: [
          ["OVERHEAT", 2],
          ["CORROSION", 1],
        ],
      },
      false,
    );
    assert.equal(first, second);
  });

  it("changes signature when HP, shield, status stacks, casting, or selection changes", () => {
    const base = buildNameplateSignature(baseVitals, false);

    assert.notEqual(
      buildNameplateSignature({ ...baseVitals, hp: 160 }, false),
      base,
    );
    assert.notEqual(
      buildNameplateSignature({ ...baseVitals, shield: 0 }, false),
      base,
    );
    assert.notEqual(
      buildNameplateSignature(
        { ...baseVitals, activeStatuses: [["OVERHEAT", 3]] },
        false,
      ),
      base,
    );
    assert.notEqual(
      buildNameplateSignature({ ...baseVitals, isCasting: true }, false),
      base,
    );
    assert.notEqual(buildNameplateSignature(baseVitals, true), base);
  });
});
