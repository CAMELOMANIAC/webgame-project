import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  formatFaultPath,
  formatFaultTimestamp,
  isWebglError,
  resolveSystemFaultInfo,
} from "./systemFault.ts";

describe("resolveSystemFaultInfo", () => {
  test("not-found 유형은 ERR-404와 경로 안내 문구를 반환한다", () => {
    const info = resolveSystemFaultInfo("not-found");
    assert.equal(info.code, "ERR-404");
    assert.equal(info.title, "유효하지 않은 경로입니다");
    assert.ok(info.description.length > 0);
  });

  test("route-error 유형은 ERR-ROUTE와 라우트 오류 제목을 반환한다", () => {
    const info = resolveSystemFaultInfo(
      "route-error",
      new Error("Unexpected loader failure"),
    );
    assert.equal(info.code, "ERR-ROUTE");
    assert.equal(info.title, "화면을 불러오는 중 오류가 발생했습니다");
  });

  test("runtime-error 유형은 일반 예외에 대해 ERR-RUNTIME을 반환한다", () => {
    const info = resolveSystemFaultInfo(
      "runtime-error",
      new Error("Cannot read properties of undefined"),
    );
    assert.equal(info.code, "ERR-RUNTIME");
    assert.equal(info.title, "예기치 않은 시스템 오류가 발생했습니다");
  });

  test("WebGL·캔버스 컨텍스트·GPU 오류는 ERR-WEBGL로 분류한다", () => {
    const runtimeWebglInfo = resolveSystemFaultInfo(
      "runtime-error",
      new Error("WebGL context unavailable"),
    );
    assert.equal(runtimeWebglInfo.code, "ERR-WEBGL");
    assert.equal(runtimeWebglInfo.title, "전투 그래픽 초기화에 실패했습니다");

    const routeWebglInfo = resolveSystemFaultInfo(
      "route-error",
      new Error("Failed to create WebGL2 context"),
    );
    assert.equal(routeWebglInfo.code, "ERR-WEBGL");

    const gpuErrorInfo = resolveSystemFaultInfo(
      "runtime-error",
      new Error("GPU device lost"),
    );
    assert.equal(gpuErrorInfo.code, "ERR-WEBGL");

    const canvasContextInfo = resolveSystemFaultInfo(
      "runtime-error",
      "canvas context unavailable",
    );
    assert.equal(canvasContextInfo.code, "ERR-WEBGL");

    assert.equal(isWebglError("Failed to create WebGL context"), true);
    assert.equal(isWebglError("GPU device lost"), true);
    assert.equal(isWebglError("canvas context unavailable"), true);
    assert.equal(isWebglError(new Error("Network timeout")), false);
    assert.equal(isWebglError("Unexpected failure"), false);
  });
});

describe("formatFaultPath", () => {
  test("해시 경로가 있으면 정규화해 반환한다", () => {
    assert.equal(formatFaultPath("#/unknown-path", "/"), "#/unknown-path");
    assert.equal(formatFaultPath("/unknown-path", "/"), "#/unknown-path");
  });

  test("해시가 비어 있으면 pathname 또는 기본 루트 해시로 폴백한다", () => {
    assert.equal(formatFaultPath("", "/base"), "#/base");
    assert.equal(formatFaultPath("", "/"), "#/");
    assert.equal(formatFaultPath(undefined, undefined), "#/");
  });
});

describe("formatFaultTimestamp", () => {
  test("유효한 Date는 ISO 문자열로 포맷하고 잘못된 값은 UNKNOWN을 반환한다", () => {
    const date = new Date("2026-12-27T10:45:00.000Z");
    assert.equal(formatFaultTimestamp(date), "2026-12-27T10:45:00.000Z");
    assert.equal(formatFaultTimestamp(new Date("invalid")), "UNKNOWN");
  });
});
