import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("GeneLabScreen은 useMarket 대신 경량 useGetCredits 훅을 사용하고 폴링하지 않는다", () => {
  const labSource = readFileSync(
    new URL("../../routes/base/lab.tsx", import.meta.url),
    "utf8",
  );
  const creditsHookSource = readFileSync(
    new URL("./useGetCredits.ts", import.meta.url),
    "utf8",
  );

  assert.match(labSource, /useGetCredits/);
  assert.doesNotMatch(labSource, /useMarket/);
  assert.doesNotMatch(labSource, /API_BASE_URL.*\/market|apiFetch.*\/market/);

  assert.match(creditsHookSource, /\/credits/);
  assert.doesNotMatch(creditsHookSource, /refetchInterval/);
});
