import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

let viteServer;
let marketListingMod;
let marketCssMod;
let survivorPortraitsMod;
let characterCardMod;
let characterCardCssMod;

function makeCharacter(overrides = {}) {
  return {
    id: "char-1",
    displayName: "강도윤",
    variant: {
      id: "legacy-origin",
      definition: { id: "legacy-survivor", name: "강도윤" },
    },
    userId: "user-1",
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    fatigue: 100,
    maxFatigue: 100,
    weight: 6,
    maxWeight: 50,
    time: 0,
    isRaiding: false,
    currentNodeId: 0,
    activeRaidId: null,
    activeRaid: null,
    user: { nickname: "테스터" },
    equipment: [
      {
        id: "eq-0",
        slotIndex: 0,
        weaponMaster: {
          id: "hanlim-relief-carbine",
          name: "기업 구호용 카빈",
          iconKey: "hanlim-relief-carbine",
          weight: 4,
          value: 280,
        },
      },
      {
        id: "eq-1",
        slotIndex: 1,
        weaponMaster: {
          id: "wpn_dagger",
          name: "전술 단검",
          iconKey: "wpn_dagger",
          weight: 2,
          value: 138,
        },
      },
    ],
    inventory: [],
    ...overrides,
  };
}

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    logLevel: "error",
    resolve: {
      alias: {
        "@webgame/types": resolve(
          gameRoot,
          "../../packages/types/src/index.ts",
        ),
      },
    },
    server: { middlewareMode: true },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });

  marketListingMod = await viteServer.ssrLoadModule(
    "/src/utils/marketListing.ts",
  );
  marketCssMod = await viteServer.ssrLoadModule(
    "/src/routes/base/market.css.ts",
  );
  survivorPortraitsMod = await viteServer.ssrLoadModule(
    "/src/assets/survivorPortraits.ts",
  );
  characterCardMod = await viteServer.ssrLoadModule(
    "/src/components/lobby/CharacterCard.tsx",
  );
  characterCardCssMod = await viteServer.ssrLoadModule(
    "/src/components/lobby/CharacterCard.css.ts",
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("거래소 무기 태그 분리 및 스타일 회귀 검증", () => {
  test("장비 매물은 itemMeta에 ATK·WT만 표시하고 WEAPON_TAG_LABELS 칩 목록을 별도로 해석한다", () => {
    const carbineMeta = marketListingMod.formatAuctionItemMeta({
      itemKind: "EQUIPMENT",
      damage: 16,
      weight: 4,
    });
    assert.equal(carbineMeta, "ATK 16 · WT 4");

    const carbineTags = marketListingMod.resolveAuctionTagLabels([
      "RANGED",
      "FIREARM",
    ]);
    assert.deepEqual(carbineTags, ["원거리", "총기"]);

    const daggerTags = marketListingMod.resolveAuctionTagLabels([
      "MELEE",
      "BLADE",
    ]);
    assert.deepEqual(daggerTags, ["근접", "도검"]);

    const multiTags = marketListingMod.resolveAuctionTagLabels([
      "RANGED",
      "FIREARM",
      "TECH",
      "ARMOR",
    ]);
    assert.equal(multiTags.length, 4);
  });

  test("태그가 없는 소모품·재료 매물은 WT만 표시하고 빈 태그 배열을 반환한다", () => {
    const consumableMeta = marketListingMod.formatAuctionItemMeta({
      itemKind: "CONSUMABLE",
      damage: 0,
      weight: 1,
    });
    assert.equal(consumableMeta, "WT 1");
    assert.deepEqual(marketListingMod.resolveAuctionTagLabels([]), []);
  });

  test("market.css.ts는 itemTagRow의 flexWrap: wrap과 rowHeader의 alignItems: flex-start를 정의한다", () => {
    assert.ok(marketCssMod.itemTagRow);
    assert.ok(marketCssMod.itemTagChip);
    const cssSource = readFileSync(
      resolve(gameRoot, "src/routes/base/market.css.ts"),
      "utf8",
    );
    assert.match(cssSource, /rowHeader[\s\S]*?alignItems:\s*"flex-start"/);
    assert.match(cssSource, /itemTagRow[\s\S]*?display:\s*"flex"/);
    assert.match(cssSource, /itemTagRow[\s\S]*?flexWrap:\s*"wrap"/);
  });
});

describe("생존자 변형별 초상화 해석기 및 CharacterCard 회귀 검증", () => {
  test("legacy-origin은 기본 초상화 이미지를 반환하고 haerin-origin·jiwon-origin·미지 변형은 전용 폴백을 반환한다", () => {
    const doyun = survivorPortraitsMod.resolveSurvivorPortrait({
      displayName: "강도윤",
      variant: {
        id: "legacy-origin",
        definition: { id: "legacy-survivor", name: "강도윤" },
      },
    });
    assert.equal(doyun.kind, "image");
    assert.ok(doyun.src.length > 0);

    const haerin = survivorPortraitsMod.resolveSurvivorPortrait({
      displayName: "서해린",
      variant: {
        id: "haerin-origin",
        definition: { id: "survivor-haerin", name: "서해린" },
      },
    });
    assert.equal(haerin.kind, "fallback");
    assert.equal(haerin.variantKey, "haerin-origin");
    assert.equal(haerin.monogram, "해린");
    assert.equal(haerin.code, "HR-02");

    const jiwon = survivorPortraitsMod.resolveSurvivorPortrait({
      displayName: "한지원",
      variant: {
        id: "jiwon-origin",
        definition: { id: "survivor-jiwon", name: "한지원" },
      },
    });
    assert.equal(jiwon.kind, "fallback");
    assert.equal(jiwon.variantKey, "jiwon-origin");
    assert.equal(jiwon.monogram, "지원");
    assert.equal(jiwon.code, "JW-03");

    const futureVariant = survivorPortraitsMod.resolveSurvivorPortrait({
      displayName: "김노바",
      variant: {
        id: "nova-origin",
        definition: { id: "survivor-nova", name: "김노바" },
      },
    });
    assert.equal(futureVariant.kind, "fallback");
    assert.equal(futureVariant.variantKey, "nova-origin");
    assert.equal(futureVariant.monogram, "노바");
  });

  test("CharacterCard는 legacy-origin에 이미지를, haerin-origin에 변형 폴백을 렌더링하고 무기별 nowrap 스팬과 keep-all 스타일을 적용한다", () => {
    const doyunHtml = renderToStaticMarkup(
      React.createElement(characterCardMod.CharacterCard, {
        character: makeCharacter(),
        onRaidAction: () => {},
      }),
    );
    assert.match(doyunHtml, /<img\b/);
    assert.doesNotMatch(doyunHtml, /data-portrait-fallback=/);
    assert.ok(doyunHtml.includes(characterCardCssMod.loadoutText));
    assert.ok(
      doyunHtml.includes(
        `<span class="${characterCardCssMod.loadoutWeaponName}">기업 구호용 카빈</span>`,
      ),
    );
    assert.ok(
      doyunHtml.includes(
        `<span class="${characterCardCssMod.loadoutWeaponName}">전술 단검</span>`,
      ),
    );

    const haerinHtml = renderToStaticMarkup(
      React.createElement(characterCardMod.CharacterCard, {
        character: makeCharacter({
          id: "char-2",
          displayName: "서해린",
          variant: {
            id: "haerin-origin",
            definition: { id: "survivor-haerin", name: "서해린" },
          },
        }),
        onRaidAction: () => {},
      }),
    );
    assert.doesNotMatch(haerinHtml, /<img\b/);
    assert.match(haerinHtml, /data-portrait-fallback="haerin-origin"/);
    assert.ok(haerinHtml.includes("해린"));
    assert.ok(haerinHtml.includes("HR-02"));

    const cssSource = readFileSync(
      resolve(gameRoot, "src/components/lobby/CharacterCard.css.ts"),
      "utf8",
    );
    assert.match(cssSource, /loadoutText[\s\S]*?wordBreak:\s*"keep-all"/);
    assert.match(cssSource, /loadoutText[\s\S]*?overflowWrap:\s*"break-word"/);
    assert.match(cssSource, /loadoutWeaponName[\s\S]*?whiteSpace:\s*"nowrap"/);
  });

  test("CharacterCard는 0-HP 생존자일 때 회복 사유, 카운트다운, /base/stash 링크를 렌더링한다", () => {
    const nowIso = new Date().toISOString();
    const zeroHpHtml = renderToStaticMarkup(
      React.createElement(characterCardMod.CharacterCard, {
        character: makeCharacter({
          hp: 0,
          maxHp: 100,
          returnedAt: nowIso,
          serverTime: nowIso,
        }),
        onRaidAction: () => {},
        onHealAction: () => {},
        disabled: true,
      }),
    );

    assert.ok(zeroHpHtml.includes("체력 0 · 출격 불가"));
    assert.ok(zeroHpHtml.includes("출격 가능(1 HP)까지"));
    assert.ok(zeroHpHtml.includes('href="#/base/stash"'));
    assert.ok(zeroHpHtml.includes("거점 창고에서 회복"));
  });
});
