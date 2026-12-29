import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const gameRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

let viteServer;
let ExtractionConfirmSheet;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    configFile: resolve(gameRoot, "vite.config.ts"),
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    logLevel: "error",
  });
  ExtractionConfirmSheet = (
    await viteServer.ssrLoadModule(
      "/src/components/field/ExtractionConfirmSheet.tsx",
    )
  ).default;
});

after(async () => {
  await viteServer?.close();
});

const render = (props) =>
  renderToStaticMarkup(
    React.createElement(ExtractionConfirmSheet, {
      isOpen: true,
      isPending: false,
      elapsedTime: 450,
      weight: 18,
      maxWeight: 55,
      pendingLootCount: 0,
      onConfirm: () => {},
      onClose: () => {},
      ...props,
    }),
  );

test("탈출 확인 시트는 경과 시간·무게와 확정·취소 버튼을 보여준다", () => {
  const html = render();
  assert.match(html, /<dialog\b/);
  assert.ok(html.includes("07:30"));
  assert.ok(html.includes("18 / 55 kg"));
  assert.ok(html.includes("탈출 확정"));
  assert.ok(html.includes("더 탐사하기"));
  assert.ok(!html.includes("미수령 전리품"));
});

test("미수령 전리품이 있으면 삭제 경고를 보여주고, 처리 중에는 버튼을 막는다", () => {
  assert.ok(
    render({ pendingLootCount: 2 }).includes(
      "미수령 전리품 2개가 영구 삭제됩니다",
    ),
  );
  const pending = render({ isPending: true });
  assert.ok(pending.includes("탈출 처리 중…"));
  assert.equal(pending.match(/disabled=""/g)?.length, 2);
});

test("필드 카드의 탈출하기는 바로 탈출하지 않고, 갈 곳이 없으면 목적지 선택을 보여준다", () => {
  const source = readFileSync(
    resolve(gameRoot, "src/components/field/FieldNavTargetSection.tsx"),
    "utf8",
  );
  assert.match(source, /onClick=\{openExtractConfirm\}\s*>\s*탈출하기/);
  assert.match(source, /onClick=\{openDestinationList\}\s*>\s*목적지 선택/);
});
