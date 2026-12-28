import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatMessageToastTitle } from "./formatMessageToastTitle.ts";

describe("formatMessageToastTitle", () => {
  it("uses 으로부터 for Hangul names ending in a non-ㄹ batchim", () => {
    assert.equal(formatMessageToastTitle("한서진"), "한서진으로부터 메시지");
    assert.equal(formatMessageToastTitle("박민석"), "박민석으로부터 메시지");
  });

  it("uses 로부터 for Hangul names ending in a ㄹ batchim", () => {
    assert.equal(formatMessageToastTitle("김하늘"), "김하늘로부터 메시지");
    assert.equal(formatMessageToastTitle("이솔"), "이솔로부터 메시지");
  });

  it("uses 로부터 for Hangul names without a batchim", () => {
    assert.equal(formatMessageToastTitle("민수"), "민수로부터 메시지");
    assert.equal(formatMessageToastTitle("최유리"), "최유리로부터 메시지");
  });

  it("returns 새 메시지 for empty, whitespace-only, or nullish names", () => {
    assert.equal(formatMessageToastTitle(""), "새 메시지");
    assert.equal(formatMessageToastTitle("   "), "새 메시지");
    assert.equal(formatMessageToastTitle(undefined), "새 메시지");
    assert.equal(formatMessageToastTitle(null), "새 메시지");
  });

  it("trims surrounding whitespace before checking batchim", () => {
    assert.equal(
      formatMessageToastTitle("  한서진  "),
      "한서진으로부터 메시지",
    );
    assert.equal(formatMessageToastTitle(" 민수\t"), "민수로부터 메시지");
  });

  it("falls back safely to 로부터 for non-Hangul trailing characters", () => {
    assert.equal(formatMessageToastTitle("HQ"), "HQ로부터 메시지");
    assert.equal(formatMessageToastTitle("NPC-01"), "NPC-01로부터 메시지");
    assert.equal(
      formatMessageToastTitle("한서진 (통신) "),
      "한서진 (통신)로부터 메시지",
    );
  });
});
