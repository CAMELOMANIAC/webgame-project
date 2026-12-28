import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { findUnusedCssExports } from "../scripts/check-unused-css-exports.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gameSrcDir = path.resolve(__dirname, "../src");

function withTempSrc(files, run) {
  const tempRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "check-unused-css-exports-"),
  );
  try {
    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = path.join(tempRoot, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, "utf8");
    }
    return run(tempRoot);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

test("named import 및 @/ 별칭 import로 참조되는 export는 사용 중으로 판별한다", () => {
  withTempSrc(
    {
      "styles/theme.css.ts": `
        export const vars = { color: "red" };
        export const unusedToken = "dead";
      `,
      "components/Card.css.ts": `
        import { vars } from "@/styles/theme.css";
        export const card = { color: vars.color };
        export const cardTitle = { fontSize: "14px" };
        export const unusedCardFooter = { marginTop: "8px" };
      `,
      "components/Card.tsx": `
        import { card, cardTitle as titleClass } from "./Card.css";
        export function Card() {
          return <div className={card}><h1 className={titleClass} /></div>;
        }
      `,
    },
    (srcDir) => {
      const result = findUnusedCssExports({ srcDir });
      assert.equal(result.checkedFileCount, 2);
      assert.deepEqual(
        result.unusedExports.map((item) => `${item.relativePath}:${item.name}`),
        ["components/Card.css.ts:unusedCardFooter", "styles/theme.css.ts:unusedToken"],
      );
    },
  );
});

test("* as styles 네임스페이스 프로퍼티 접근과 문자열 리터럴 인덱싱을 정확히 판별한다", () => {
  withTempSrc(
    {
      "Panel.css.ts": `
        export const container = "a";
        export const literalIndexed = "b";
        export const unusedBox = "c";
      `,
      "Panel.tsx": `
        import * as styles from "./Panel.css";
        export function Panel() {
          return <div className={styles.container}><span className={styles["literalIndexed"]} /></div>;
        }
      `,
    },
    (srcDir) => {
      const result = findUnusedCssExports({ srcDir });
      assert.deepEqual(
        result.unusedExports.map((item) => item.name),
        ["unusedBox"],
      );
    },
  );
});

test("styles[dynamicKey] 동적 인덱싱과 네임스페이스 값 전달/구조 분해에서 오탐이 발생하지 않는다", () => {
  withTempSrc(
    {
      "Dynamic.css.ts": `
        export const alpha = "a";
        export const beta = "b";
      `,
      "Dynamic.tsx": `
        import * as styles from "./Dynamic.css";
        export function Dynamic({ variant }: { variant: "alpha" | "beta" }) {
          return <div className={styles[variant]} />;
        }
      `,
      "Destructured.css.ts": `
        export const usedA = "a";
        export const unusedB = "b";
      `,
      "Destructured.tsx": `
        import * as styles from "./Destructured.css";
        const { usedA } = styles;
        export const className = usedA;
      `,
      "PassThrough.css.ts": `
        export const one = "1";
        export const two = "2";
      `,
      "PassThrough.tsx": `
        import * as styles from "./PassThrough.css";
        export const all = Object.values(styles);
      `,
    },
    (srcDir) => {
      const result = findUnusedCssExports({ srcDir });
      assert.deepEqual(
        result.unusedExports.map((item) => `${item.relativePath}:${item.name}`),
        ["Destructured.css.ts:unusedB"],
      );
    },
  );
});

test("동일 파일 내부 참조 export는 오탐으로 보고하지 않고, 미사용 재export는 탐지한다", () => {
  withTempSrc(
    {
      "tokens.ts": `
        export const rawColors = { primary: "#fafafa" };
        export const rawFontSizePx = { micro: 10 };
      `,
      "theme.css.ts": `
        import { rawColors, rawFontSizePx } from "./tokens";
        export { rawColors, rawFontSizePx };
        export const vars = { primary: rawColors.primary };
      `,
      "Loadout.css.ts": `
        export const equipmentStrip = { gap: "8px" };
        export const slotGrid = [equipmentStrip];
      `,
      "App.tsx": `
        import { vars } from "./theme.css";
        import * as loadout from "./Loadout.css";
        export const out = [vars, loadout.slotGrid];
      `,
    },
    (srcDir) => {
      const result = findUnusedCssExports({ srcDir });
      assert.deepEqual(
        result.unusedExports.map((item) => `${item.relativePath}:${item.name}`),
        ["theme.css.ts:rawFontSizePx"],
      );
    },
  );
});

test("비-CSS .ts/.tsx 파일의 미사용 export는 검사 대상에서 제외한다", () => {
  withTempSrc(
    {
      "utils/helper.ts": `
        export const unusedHelper = 42;
      `,
      "Button.css.ts": `
        export const button = "btn";
      `,
      "Button.tsx": `
        import * as styles from "./Button.css";
        export const unusedComponentExport = true;
        export function Button() {
          return <button className={styles.button} />;
        }
      `,
    },
    (srcDir) => {
      const result = findUnusedCssExports({ srcDir });
      assert.equal(result.checkedFileCount, 1);
      assert.deepEqual(result.unusedExports, []);
    },
  );
});

test("apps/game/src의 모든 *.css.ts 파일에 미사용 export가 0건이다", () => {
  const result = findUnusedCssExports({ srcDir: gameSrcDir });
  assert.ok(result.checkedFileCount > 0, "Expected *.css.ts files to be scanned");
  assert.deepEqual(result.unusedExports, []);
});
