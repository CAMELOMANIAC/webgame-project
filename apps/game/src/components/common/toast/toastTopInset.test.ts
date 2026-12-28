import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getToastTopInset } from "./toastTopInset.ts";

describe("getToastTopInset", () => {
  it("uses minimal viewport inset when unauthenticated or on dev routes", () => {
    assert.equal(
      getToastTopInset("/base", null),
      "calc(16px + env(safe-area-inset-top, 0px))",
    );
    assert.equal(
      getToastTopInset("/dev/battle-sandbox", "user-1", true),
      "calc(16px + env(safe-area-inset-top, 0px))",
    );
    assert.equal(
      getToastTopInset("/dev/battle-sandbox", "user-1", false),
      "calc(81px + env(safe-area-inset-top, 0px))",
    );
  });

  it("computes adjusted insets for portrait-header base facility routes", () => {
    for (const route of [
      "/base/stash",
      "/base/stash/",
      "/base/quarters",
      "/base/lab",
      "/base/market",
    ]) {
      assert.equal(
        getToastTopInset(route, "user-1"),
        "calc(133px + env(safe-area-inset-top, 0px))",
      );
    }
  });

  it("computes adjusted insets for quest list and chat routes", () => {
    assert.equal(
      getToastTopInset("/base/quest", "user-1"),
      "calc(81px + env(safe-area-inset-top, 0px))",
    );
    assert.equal(
      getToastTopInset("/field/quest/", "user-1"),
      "calc(81px + env(safe-area-inset-top, 0px))",
    );
    assert.equal(
      getToastTopInset("/base/quest/npc-01", "user-1"),
      "calc(79px + env(safe-area-inset-top, 0px))",
    );
    assert.equal(
      getToastTopInset("/field/quest/npc-01", "user-1"),
      "calc(79px + env(safe-area-inset-top, 0px))",
    );
  });

  it("computes adjusted insets for staging, field, result, and default routes", () => {
    assert.equal(
      getToastTopInset("/base/staging", "user-1"),
      "calc(77px + env(safe-area-inset-top, 0px))",
    );
    assert.equal(
      getToastTopInset("/field", "user-1"),
      "calc(89px + env(safe-area-inset-top, 0px))",
    );
    assert.equal(
      getToastTopInset("/field/result", "user-1"),
      "calc(16px + env(safe-area-inset-top, 0px))",
    );
    assert.equal(
      getToastTopInset("/base", "user-1"),
      "calc(81px + env(safe-area-inset-top, 0px))",
    );
    assert.equal(
      getToastTopInset("/field/user", "user-1"),
      "calc(81px + env(safe-area-inset-top, 0px))",
    );
  });
});
