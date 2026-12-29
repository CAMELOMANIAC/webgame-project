import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import {
  ALL_CATALOG_ITEMS,
  COMBAT_LABELS,
  formatSynergySummary,
  STAT_LABELS,
} from "@webgame/types";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

function readRepoFile(relativePath) {
  return readFileSync(resolve(REPO_ROOT, relativePath), "utf8");
}

describe("공용 한국어 스탯·전투 용어 사전 표준화", () => {
  it("@webgame/types의 STAT_LABELS와 COMBAT_LABELS가 표준 한국어 매핑을 모두 제공한다", () => {
    assert.deepEqual(STAT_LABELS, {
      hp: "체력",
      stamina: "스태미나",
      fatigue: "피로도",
      weight: "무게",
      shield: "보호막",
      damage: "피해",
      cooldown: "재사용",
      cast: "시전",
      value: "가치",
      quantity: "수량",
      crit: "치명타",
    });

    assert.deepEqual(COMBAT_LABELS, {
      crit: "치명타",
      critAlert: "치명타!",
      buff: "강화",
      overload: "과부하",
      system: "시스템",
    });
  });

  it("uiCopy.ts가 @webgame/types의 공용 사전을 재수출한다", () => {
    const uiCopySource = readRepoFile("apps/game/src/utils/uiCopy.ts");
    assert.match(
      uiCopySource,
      /export\s*\{\s*COMBAT_LABELS,\s*STAT_LABELS\s*\}/,
    );
    assert.doesNotMatch(uiCopySource, /"HP"|"STM"/);
  });

  it("itemCatalog.ts 아이템 설명과 formatSynergySummary 출력에 영문 스탯 약어와 '기력'이 노출되지 않는다", () => {
    const forbiddenSummaryTokens =
      /\b(FAT|MAXHP|MELEE|DMG|RANGED|CRIT|SHD|ENG|HP)\b|기력|시작SHD|소환DMG|잃은HP|DMG|SHD|ENG|CRIT/;

    for (const item of ALL_CATALOG_ITEMS) {
      assert.ok(
        !item.description.includes("기력"),
        `아이템 설명에 비표준 용어 '기력'이 남아 있음: ${item.id} (${item.name})`,
      );

      const summary = formatSynergySummary(item.effect);
      if (summary) {
        assert.ok(
          !forbiddenSummaryTokens.test(summary),
          `formatSynergySummary(${item.id})에 금지된 영문 약어 또는 '기력'이 포함됨: "${summary}"`,
        );
      }
    }
  });

  it("주요 HUD·모달·전투 UI 파일에 금지된 영문 스탯 약어와 '기력'이 하드코딩되지 않는다", () => {
    const checks = [
      {
        path: "apps/game/src/components/field/FieldStatusSection.tsx",
        forbidden: [/>WGT</, /"WGT"/, /기력/],
      },
      {
        path: "apps/game/src/components/field/FieldCharacterInfo.tsx",
        forbidden: [/SHD\s*\+/, /기력/],
      },
      {
        path: "apps/game/src/components/itemSlot/ItemDetailModal.tsx",
        forbidden: [/>(DMG|CD|CAST|STM|WGT|VAL|QTY)</, /기력/],
      },
      {
        path: "apps/game/src/components/combat/CombatLog.tsx",
        forbidden: [/SHD\s*\+/, /\bHP\s+\{/, /OVERLOAD\s*·/, /기력/],
      },
      {
        path: "apps/game/src/utils/combatHudUtils.ts",
        forbidden: [/OVERLOAD\s*→/, /"SYSTEM"/, /기력/],
      },
      {
        path: "apps/game/src/components/itemSlot/EquipmentSlot.tsx",
        forbidden: [/DMG`/, /%CRIT`/, /SHD`/, /STM`/, /"BUFF"/, /기력/],
      },
      {
        path: "apps/game/src/utils/combat3d/combatSceneController.ts",
        forbidden: [/SHD\s*-/, /\bSHD`/, /CRIT!/, /\bHP`/, /기력/],
      },
      {
        path: "apps/game/src/routes/base/staging.tsx",
        forbidden: [/ENG\s*\(/, /기력/],
      },
      {
        path: "apps/game/src/routes/base/lab.tsx",
        forbidden: [/<span>무게\s/, /기력/],
      },
      {
        path: "apps/game/src/components/lobby/CharacterCollection.tsx",
        forbidden: [/^\s*무게\s+\{/m, /기력/],
      },
      {
        path: "apps/game/src/components/combat/CombatSummaryOverlay.tsx",
        forbidden: [/\bHP\s+\{/, /기력/],
      },
      {
        path: "apps/game/src/components/lobby/MarketActionSheet.tsx",
        forbidden: [/>(DMG|CD|CAST|STM|WGT|VAL|QTY|ATK|WT)</, /기력/],
      },
      {
        path: "apps/game/src/utils/marketListing.ts",
        forbidden: [/\bATK\b/, /\bWT\b/, /기력/],
      },
    ];

    for (const { path, forbidden } of checks) {
      const source = readRepoFile(path);
      for (const pattern of forbidden) {
        assert.ok(
          !pattern.test(source),
          `${path}에서 금지 패턴 ${pattern}이(가) 감지되었습니다.`,
        );
      }
    }
  });
});
