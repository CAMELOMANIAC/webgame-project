import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  API_ERROR_MESSAGES,
  ApiError,
  DEFAULT_REQUEST_NETWORK_ERROR_MESSAGE,
  DEFAULT_REQUEST_TIMEOUT_MESSAGE,
  getLocalizedErrorMessage,
  requestJsonWithTimeout,
  shouldResyncCharacterOnRaidError,
} from "./request.ts";

describe("request utilities", () => {
  it("uses generic non-movement default messages on timeout and network failure", async () => {
    await assert.rejects(
      () =>
        requestJsonWithTimeout(
          (signal) =>
            new Promise<Response>((_resolve, reject) => {
              signal.addEventListener("abort", () => {
                reject(new DOMException("Aborted", "AbortError"));
              });
            }),
          5,
        ),
      (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 408);
        assert.equal(error.message, DEFAULT_REQUEST_TIMEOUT_MESSAGE);
        assert.ok(!error.message.includes("이동을 멈췄습니다"));
        return true;
      },
    );

    await assert.rejects(
      () =>
        requestJsonWithTimeout(() =>
          Promise.reject(new TypeError("Failed to fetch")),
        ),
      (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 0);
        assert.equal(error.message, DEFAULT_REQUEST_NETWORK_ERROR_MESSAGE);
        assert.ok(!error.message.includes("이동 결과"));
        return true;
      },
    );
  });

  it("supports contextual timeout and network error messages via options", async () => {
    await assert.rejects(
      () =>
        requestJsonWithTimeout(
          (signal) =>
            new Promise<Response>((_resolve, reject) => {
              signal.addEventListener("abort", () => {
                reject(new DOMException("Aborted", "AbortError"));
              });
            }),
          {
            timeoutMs: 5,
            timeoutMessage: "커스텀 타임아웃 문구",
          },
        ),
      (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 408);
        assert.equal(error.message, "커스텀 타임아웃 문구");
        return true;
      },
    );

    await assert.rejects(
      () =>
        requestJsonWithTimeout(
          () => Promise.reject(new TypeError("NetworkError")),
          { networkErrorMessage: "커스텀 연결 실패 문구" },
        ),
      (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 0);
        assert.equal(error.message, "커스텀 연결 실패 문구");
        return true;
      },
    );
  });

  it("never exposes raw English error.message in getLocalizedErrorMessage", () => {
    const apiErr = new ApiError(
      API_ERROR_MESSAGES.RAID_CONFLICT,
      409,
      "RAID_CONFLICT",
    );
    assert.equal(
      getLocalizedErrorMessage(apiErr, "기본 오류"),
      API_ERROR_MESSAGES.RAID_CONFLICT,
    );

    assert.equal(
      getLocalizedErrorMessage(
        new Error("Unexpected token < in JSON at position 0"),
        "요청을 처리하지 못했습니다.",
      ),
      "요청을 처리하지 못했습니다.",
    );

    assert.equal(
      getLocalizedErrorMessage(
        new TypeError("Failed to fetch"),
        "요청을 처리하지 못했습니다.",
      ),
      "요청을 처리하지 못했습니다.",
    );
  });

  it("detects raid errors that require character cache resync", () => {
    assert.equal(
      shouldResyncCharacterOnRaidError(
        new ApiError("conflict", 409, "RAID_CONFLICT"),
      ),
      true,
    );
    assert.equal(
      shouldResyncCharacterOnRaidError(new ApiError("conflict", 409)),
      true,
    );
    assert.equal(
      shouldResyncCharacterOnRaidError(new ApiError("timeout", 408)),
      true,
    );
    assert.equal(
      shouldResyncCharacterOnRaidError(
        new ApiError("missing", 404, "INVENTORY_ITEM_NOT_FOUND"),
      ),
      true,
    );
    assert.equal(
      shouldResyncCharacterOnRaidError(
        new ApiError("mismatch", 400, "INVENTORY_QUANTITY_MISMATCH"),
      ),
      true,
    );
    assert.equal(
      shouldResyncCharacterOnRaidError(
        new ApiError("loot missing", 404, "RAID_LOOT_NOT_FOUND"),
      ),
      true,
    );

    assert.equal(
      shouldResyncCharacterOnRaidError(
        new ApiError("bad request", 400, "INVALID_REQUEST"),
      ),
      false,
    );
    assert.equal(
      shouldResyncCharacterOnRaidError(
        new ApiError("server error", 500, "INTERNAL_ERROR"),
      ),
      false,
    );
    assert.equal(
      shouldResyncCharacterOnRaidError(new Error("raw error")),
      false,
    );
  });
});
