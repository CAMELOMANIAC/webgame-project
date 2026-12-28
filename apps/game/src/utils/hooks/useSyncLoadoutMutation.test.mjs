import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("LoadoutEditor는 단일 useSyncLoadoutMutation을 사용하고 연쇄 변이 및 중간 가방 경유 헬퍼를 제거한다", () => {
  const editorSource = readFileSync(
    new URL("../../components/lobby/LoadoutEditor.tsx", import.meta.url),
    "utf8",
  );
  const hookSource = readFileSync(
    new URL("./useSyncLoadoutMutation.ts", import.meta.url),
    "utf8",
  );

  // LoadoutEditor: 단일 로드아웃 동기화 훅 사용 및 연쇄 변이 제거 검증
  assert.match(editorSource, /useSyncLoadoutMutation/);
  assert.match(editorSource, /syncLoadoutMutation\.mutate\(/);
  assert.doesNotMatch(editorSource, /isChainedMutating/);
  assert.doesNotMatch(editorSource, /buildUnequipToBackpackCharacter/);
  assert.doesNotMatch(editorSource, /syncMutation\.mutateAsync/);
  assert.doesNotMatch(editorSource, /moveItemMutation\.mutateAsync/);

  // deferred 모드와 단일 가방 이동 경로 유지 검증
  assert.match(editorSource, /commitMode === "deferred"/);
  assert.match(editorSource, /direction: "to_stash"/);
  assert.match(editorSource, /direction: "to_backpack"/);

  // useSyncLoadoutMutation: 단일 엔드포인트, 공용 mutationKey, 낙관적 갱신·확정·롤백 검증
  assert.match(hookSource, /\/loadout\/sync/);
  assert.match(hookSource, /inventoryMutationKey\(userId\)/);
  assert.match(hookSource, /prepareOptimisticInventoryStash/);
  assert.match(hookSource, /applyInventoryAndStashSnapshot/);
  assert.match(hookSource, /serializeLoadoutSlots/);
});
