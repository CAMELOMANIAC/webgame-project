import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import {
  buildListingStatusMap,
  hasSettledListingTransition,
} from "../marketSettlement.ts";

describe("hasSettledListingTransition", () => {
  test("초기 로드(이전 스냅샷 없음)에서는 정산 전환으로 판단하지 않는다", () => {
    assert.equal(
      hasSettledListingTransition(null, [
        { id: "l-1", status: "SOLD" },
        { id: "l-2", status: "EXPIRED" },
      ]),
      false,
    );
    assert.equal(
      hasSettledListingTransition(new Map(), [{ id: "l-1", status: "SOLD" }]),
      false,
    );
  });

  test("ACTIVE 상태였던 매물이 SOLD 또는 EXPIRED로 바뀌면 true를 반환한다", () => {
    const prev = buildListingStatusMap([
      { id: "l-1", status: "ACTIVE" },
      { id: "l-2", status: "ACTIVE" },
    ]);

    assert.equal(
      hasSettledListingTransition(prev, [
        { id: "l-1", status: "SOLD" },
        { id: "l-2", status: "ACTIVE" },
      ]),
      true,
    );

    assert.equal(
      hasSettledListingTransition(prev, [
        { id: "l-1", status: "ACTIVE" },
        { id: "l-2", status: "EXPIRED" },
      ]),
      true,
    );
  });

  test("ACTIVE 유지·CANCELLED·이미 정산된 매물 유지 시 false를 반환한다", () => {
    const prev = buildListingStatusMap([
      { id: "l-1", status: "ACTIVE" },
      { id: "l-2", status: "SOLD" },
    ]);

    assert.equal(
      hasSettledListingTransition(prev, [
        { id: "l-1", status: "ACTIVE" },
        { id: "l-2", status: "SOLD" },
      ]),
      false,
    );

    assert.equal(
      hasSettledListingTransition(prev, [
        { id: "l-1", status: "CANCELLED" },
        { id: "l-2", status: "SOLD" },
      ]),
      false,
    );
  });
});

describe("거래소 폴링·창고 쿼리 분리 회귀 검증", () => {
  test("MarketScreen은 useMarket 대신 useMarketAuctions({ poll: true })와 비폴링 useMarketStash를 분리 사용한다", () => {
    const marketScreenSource = readFileSync(
      new URL("../../routes/base/market.tsx", import.meta.url),
      "utf8",
    );
    const marketHookSource = readFileSync(
      new URL("./useMarket.ts", import.meta.url),
      "utf8",
    );

    assert.match(marketScreenSource, /useMarketAuctions\(\{\s*poll:\s*true\s*\}\)/);
    assert.match(marketScreenSource, /useMarketStash\(\)/);
    assert.doesNotMatch(marketScreenSource, /\buseMarket\(/);
    assert.match(marketScreenSource, /hasSettledListingTransition/);
    assert.match(marketScreenSource, /marketStashQueryKey/);

    assert.match(marketHookSource, /\/market\/auctions/);
    assert.match(marketHookSource, /\/market\/stash/);
    assert.match(
      marketHookSource,
      /export function useMarketStash\(\)[\s\S]*?staleTime:\s*Infinity/,
    );
    const stashHookMatch = marketHookSource.match(
      /export function useMarketStash\(\)[\s\S]*?\n\}/,
    );
    assert.ok(stashHookMatch, "useMarketStash 함수 정의를 찾을 수 있어야 한다");
    assert.doesNotMatch(
      stashHookMatch[0],
      /refetchInterval/,
      "useMarketStash는 폴링(refetchInterval)을 설정하지 않아야 한다",
    );
  });
});
