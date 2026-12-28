import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { resolveRaidRouteRedirect } from "./raidRouteGuard.ts";

describe("resolveRaidRouteRedirect", () => {
  test("일반 활성 탐사 중 /base 진입 시 /field로 리다이렉트한다", () => {
    const target = resolveRaidRouteRedirect({
      path: "/base",
      inRaid: true,
      activeRaid: true,
      hasResult: false,
      isFadingOutroHud: false,
      isFaultRecovery: false,
    });
    assert.equal(target, "/field");
  });

  test("오류 복구 모드에서 활성 탐사 중 /base 복귀 시 /field 대신 안전한 /field/user로 이동한다", () => {
    const firstStep = resolveRaidRouteRedirect({
      path: "/base",
      inRaid: true,
      activeRaid: true,
      hasResult: false,
      isFadingOutroHud: false,
      isFaultRecovery: true,
    });
    assert.equal(firstStep, "/field/user");

    // /field/user 도착 후에는 추가 리다이렉트가 발생하지 않아야 한다 (무한 루프 방지)
    const settledStep = resolveRaidRouteRedirect({
      path: "/field/user",
      inRaid: true,
      activeRaid: true,
      hasResult: false,
      isFadingOutroHud: false,
      isFaultRecovery: true,
    });
    assert.equal(settledStep, null);
  });

  test("오류 복구 모드에서 activeRaid가 false여도 /field/user에 머물러 무한 리다이렉트를 방지한다", () => {
    const settled = resolveRaidRouteRedirect({
      path: "/field/user",
      inRaid: true,
      activeRaid: false,
      hasResult: false,
      isFadingOutroHud: false,
      isFaultRecovery: true,
    });
    assert.equal(settled, null);
  });

  test("오류 복구 모드에서 사용자가 명시적으로 /field로 돌아가면 차단하지 않는다", () => {
    const target = resolveRaidRouteRedirect({
      path: "/field",
      inRaid: true,
      activeRaid: true,
      hasResult: false,
      isFadingOutroHud: false,
      isFaultRecovery: true,
    });
    assert.equal(target, null);
  });

  test("미확인 정산 결과가 있으면 /field/result로 이동한다", () => {
    const target = resolveRaidRouteRedirect({
      path: "/base",
      inRaid: true,
      activeRaid: false,
      hasResult: true,
      isFadingOutroHud: false,
      isFaultRecovery: true,
    });
    assert.equal(target, "/field/result");
  });

  test("탐사 중이 아닐 때 /field 경로 접근 시 /base로 리다이렉트한다", () => {
    const target = resolveRaidRouteRedirect({
      path: "/field",
      inRaid: false,
      activeRaid: false,
      hasResult: false,
      isFadingOutroHud: false,
      isFaultRecovery: false,
    });
    assert.equal(target, "/base");
  });
});
