import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createTestViteServer } from "./helpers/createTestViteServer.mjs";

function createMockDocument() {
  let canvasCreateCount = 0;
  let measureTextCount = 0;
  let setTransformCount = 0;
  let clearRectCount = 0;
  let fillTextCount = 0;
  const measuredTexts = [];
  const filledTexts = [];
  const canvases = [];

  const mockDocument = {
    createElement(tag) {
      if (tag === "canvas") {
        canvasCreateCount += 1;
        const ctx = {
          font: "",
          textAlign: "left",
          textBaseline: "alphabetic",
          lineJoin: "miter",
          lineCap: "butt",
          strokeStyle: "",
          fillStyle: "",
          lineWidth: 1,
          shadowColor: "",
          shadowBlur: 0,
          setTransform() {
            setTransformCount += 1;
          },
          clearRect() {
            clearRectCount += 1;
          },
          save() {},
          restore() {},
          translate() {},
          rotate() {},
          scale() {},
          beginPath() {},
          closePath() {},
          moveTo() {},
          lineTo() {},
          quadraticCurveTo() {},
          arc() {},
          fill() {},
          stroke() {},
          fillRect() {},
          strokeRect() {},
          measureText(text) {
            measureTextCount += 1;
            const value = String(text);
            measuredTexts.push(value);
            return { width: value.length * 10 };
          },
          fillText(text) {
            fillTextCount += 1;
            filledTexts.push(String(text));
          },
        };
        const canvas = {
          width: 0,
          height: 0,
          getContext() {
            return ctx;
          },
        };
        canvases.push(canvas);
        return canvas;
      }
      return {};
    },
  };

  return {
    document: mockDocument,
    canvases,
    measuredTexts,
    filledTexts,
    get canvasCreateCount() {
      return canvasCreateCount;
    },
    get measureTextCount() {
      return measureTextCount;
    },
    get setTransformCount() {
      return setTransformCount;
    },
    get clearRectCount() {
      return clearRectCount;
    },
    get fillTextCount() {
      return fillTextCount;
    },
    resetCounts() {
      canvasCreateCount = 0;
      measureTextCount = 0;
      setTransformCount = 0;
      clearRectCount = 0;
      fillTextCount = 0;
      measuredTexts.length = 0;
      filledTexts.length = 0;
    },
  };
}

let viteServer;
let standeesMod;

before(async () => {
  viteServer = await createTestViteServer();
  standeesMod = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/unitStandees.ts",
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("CombatStandee3D nameplate canvas and CanvasTexture in-place reuse", () => {
  it("reuses the nameplate canvas and CanvasTexture across HP ticks with 0 canvas allocations and no name re-truncation", () => {
    const mock = createMockDocument();
    const prevDoc = globalThis.document;
    globalThis.document = mock.document;

    try {
      const { CombatStandee3D } = standeesMod;
      const longUnitName = "VeryLongTacticalUnitNameForTruncationCheck";
      const standee = new CombatStandee3D(
        {
          id: "enemy-1",
          name: longUnitName,
          team: "enemy",
          isSummon: false,
          vitals: { hp: 120, maxHp: 120 },
        },
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 0 },
      );

      // Initial construction truncated the long name with ellipsis during init
      assert.ok(
        mock.measuredTexts.some((t) => t.endsWith("…")),
        "expected name ellipsis measurement during initial construction",
      );

      const initialTexture = standee.nameplateSprite.material.map;
      assert.ok(initialTexture, "nameplate texture should exist");
      const initialVersion = initialTexture.version;

      let disposeCount = 0;
      const origDispose = initialTexture.dispose.bind(initialTexture);
      initialTexture.dispose = () => {
        disposeCount += 1;
        origDispose();
      };

      mock.resetCounts();

      // Repeated HP ticks should redraw in-place without allocating canvases or textures
      const hpSequence = [110, 95, 72, 40, 12, 0];
      for (let i = 0; i < hpSequence.length; i++) {
        standee.setVitals({ hp: hpSequence[i], maxHp: 120 });
        assert.equal(
          standee.nameplateSprite.material.map,
          initialTexture,
          "nameplate texture instance must stay identical across HP ticks",
        );
        assert.equal(
          initialTexture.version,
          initialVersion + i + 1,
          "needsUpdate = true should increment texture.version on each HP tick",
        );
      }

      assert.equal(
        mock.canvasCreateCount,
        0,
        "HP ticks must not create any new HTMLCanvasElement",
      );
      assert.equal(
        disposeCount,
        0,
        "HP ticks must not dispose the reused CanvasTexture",
      );
      assert.equal(
        mock.setTransformCount,
        hpSequence.length,
        "each HP redraw should reset canvas transform via setTransform",
      );
      assert.equal(
        mock.clearRectCount,
        hpSequence.length,
        "each HP redraw should clear the canvas via clearRect",
      );
      assert.equal(
        mock.measuredTexts.some(
          (t) => t.includes("…") || t.includes("VeryLong"),
        ),
        false,
        "name ellipsis measureText loop must not re-run on HP ticks",
      );

      // Identical vitals signature should be a complete no-op
      mock.resetCounts();
      const versionBeforeNoop = initialTexture.version;
      standee.setVitals({ hp: 0, maxHp: 120 });
      assert.equal(mock.canvasCreateCount, 0);
      assert.equal(mock.clearRectCount, 0);
      assert.equal(initialTexture.version, versionBeforeNoop);

      // Standee disposal disposes the nameplate texture once
      standee.dispose();
      assert.equal(disposeCount, 1);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it("resizes canvas and safely recreates CanvasTexture only when maxHp expands card width", () => {
    const mock = createMockDocument();
    const prevDoc = globalThis.document;
    globalThis.document = mock.document;

    try {
      const { CombatStandee3D } = standeesMod;
      // Omit vitals so standee starts with DEFAULT_UNIT_VITALS ({ hp: 1, maxHp: 1 })
      const standee = new CombatStandee3D(
        {
          id: "ally-1",
          name: "Bot",
          team: "ally",
          isSummon: false,
        },
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 0 },
      );

      const initialTexture = standee.nameplateSprite.material.map;
      const initialCanvas = initialTexture.image;
      const initialCanvasWidth = initialCanvas.width;

      let initialDisposeCount = 0;
      const origDispose = initialTexture.dispose.bind(initialTexture);
      initialTexture.dispose = () => {
        initialDisposeCount += 1;
        origDispose();
      };

      mock.resetCounts();

      // Expanding maxHp to a large digit count increases logical width
      standee.setVitals({ hp: 12000, maxHp: 99999 });
      const resizedTexture = standee.nameplateSprite.material.map;

      assert.equal(
        mock.canvasCreateCount,
        0,
        "resizing nameplate should reuse the existing HTMLCanvasElement",
      );
      assert.equal(
        resizedTexture.image,
        initialCanvas,
        "resized CanvasTexture should wrap the same canvas element",
      );
      assert.ok(
        initialCanvas.width > initialCanvasWidth,
        "canvas pixel width should expand for wider maxHp text",
      );
      assert.notEqual(
        resizedTexture,
        initialTexture,
        "width change should recreate CanvasTexture to avoid WebGL size mismatch",
      );
      assert.equal(
        initialDisposeCount,
        1,
        "previous CanvasTexture should be disposed on resize",
      );

      // Subsequent HP changes at the new maxHp reuse the resized texture in-place
      let resizedDisposeCount = 0;
      const origResizedDispose = resizedTexture.dispose.bind(resizedTexture);
      resizedTexture.dispose = () => {
        resizedDisposeCount += 1;
        origResizedDispose();
      };
      const versionAfterResize = resizedTexture.version;

      standee.setVitals({ hp: 8500, maxHp: 99999 });
      assert.equal(standee.nameplateSprite.material.map, resizedTexture);
      assert.equal(resizedTexture.version, versionAfterResize + 1);
      assert.equal(resizedDisposeCount, 0);
      assert.equal(mock.canvasCreateCount, 0);

      standee.dispose();
      assert.equal(resizedDisposeCount, 1);
    } finally {
      globalThis.document = prevDoc;
    }
  });
});
