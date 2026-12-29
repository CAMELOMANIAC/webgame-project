import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildNameplateSignature } from "./nameplateSignature.ts";

describe("buildNameplateSignature", () => {
  it("changes only when the displayed HP changes", () => {
    const base = buildNameplateSignature({ hp: 180, maxHp: 260 });

    assert.equal(buildNameplateSignature({ hp: 180, maxHp: 260 }), base);
    assert.notEqual(buildNameplateSignature({ hp: 160, maxHp: 260 }), base);
    assert.notEqual(buildNameplateSignature({ hp: 180, maxHp: 280 }), base);
  });
});
