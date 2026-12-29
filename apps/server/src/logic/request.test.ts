import assert from "node:assert/strict";
import { test } from "node:test";
import { API_ERROR_CODES } from "@webgame/types";
import {
  API_ERROR_MESSAGES,
  ApiError,
  readApiResponse,
  requestJsonWithTimeout,
} from "../../../game/src/utils/request";
import {
  formatBuildingTooltipTitle,
  formatFoodBuffLabel,
  STAT_LABELS,
} from "../../../game/src/utils/uiCopy";

test("통신 성공은 서버 응답을 반환한다", async () => {
  const result = await requestJsonWithTimeout<{ version: number }>(async () =>
    Response.json({ version: 2 }),
  );
  assert.equal(result.version, 2);
});

test("서버의 상태 충돌은 재시도 정책에서 구분할 수 있다", async () => {
  await assert.rejects(
    () =>
      readApiResponse(
        Response.json(
          { code: "RAID_CONFLICT", error: "state changed" },
          { status: 409 },
        ),
      ),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 409 &&
      error.code === "RAID_CONFLICT" &&
      error.message === API_ERROR_MESSAGES.RAID_CONFLICT &&
      !error.message.includes("state changed"),
  );
});

test("모든 ApiErrorCode가 한국어 메시지로 매핑되며 영문 data.error를 노출하지 않는다", async () => {
  for (const code of API_ERROR_CODES) {
    const rawEnglish = `Raw internal server error for ${code}`;
    await assert.rejects(
      () =>
        readApiResponse(
          Response.json({ code, error: rawEnglish }, { status: 400 }),
        ),
      (error: unknown) =>
        error instanceof ApiError &&
        error.code === code &&
        error.status === 400 &&
        error.message === API_ERROR_MESSAGES[code] &&
        error.message.trim().length > 0 &&
        !error.message.includes(rawEnglish),
    );
  }
});

test("알 수 없는 코드나 코드 누락 응답은 HTTP 상태별 한국어 문구로 폴백한다", async () => {
  await assert.rejects(
    () =>
      readApiResponse(
        Response.json(
          { error: "Missing X-Dev-User-Id header" },
          { status: 401 },
        ),
      ),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 401 &&
      error.code === undefined &&
      !error.message.includes("Missing X-Dev-User-Id header") &&
      error.message.includes("계정"),
  );

  await assert.rejects(
    () =>
      readApiResponse(
        Response.json({ error: "DB Connection Failed" }, { status: 500 }),
      ),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 500 &&
      !error.message.includes("DB Connection Failed"),
  );
});

test("식량 버프, 건물 툴팁 제목, 스탯 라벨이 한국어 규칙을 준수한다", () => {
  const buffText = formatFoodBuffLabel({
    id: "food-1",
    name: "전투식량",
    maxHpBonus: 10,
    meleeDamageBonus: 2,
    rangedCooldownReductionTicks: 1,
    critChanceBonus: 0.15,
    tagDamageBonus: { tag: "BLADE", amount: 3 },
  });
  assert.equal(
    buffText,
    "최대 체력 +10 · 근접 피해 +2 · 원거리 재사용 -1초 · 치명타 +15% · 도검 피해 +3",
  );
  assert.equal(formatBuildingTooltipTitle(null, null), "미확인 건물");
  assert.equal(
    formatBuildingTooltipTitle(undefined, "의료"),
    "미확인 건물 · 의료",
  );
  assert.equal(
    formatBuildingTooltipTitle("서포약국", "의료"),
    "서포약국 · 의료",
  );
  assert.equal(STAT_LABELS.hp, "체력");
  assert.equal(STAT_LABELS.stamina, "스태미나");
  assert.equal(STAT_LABELS.fatigue, "피로도");
  assert.equal(STAT_LABELS.weight, "무게");
});

test("응답 지연은 요청을 취소하고 전투 없는 성공으로 바꾸지 않는다", async () => {
  let aborted = false;
  await assert.rejects(
    () =>
      requestJsonWithTimeout(
        (signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              aborted = true;
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
        5,
      ),
    (error: unknown) => error instanceof ApiError && error.status === 408,
  );
  assert.equal(aborted, true);
});

test("연결 실패는 결과 확인이 필요한 오류로 유지한다", async () => {
  await assert.rejects(
    () =>
      requestJsonWithTimeout(async () => {
        throw new TypeError("Failed to fetch");
      }),
    (error: unknown) => error instanceof ApiError && error.status === 0,
  );
});
