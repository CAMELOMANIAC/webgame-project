import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { rawColors } from "./tokens.ts";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Rgba extends Rgb {
  a: number;
}

function parseColor(color: string): Rgba {
  const hexMatch = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hexMatch) {
    const hex = hexMatch[1]!;
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16),
      a: 1,
    };
  }

  const rgbaMatch =
    /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i.exec(
      color.trim(),
    );
  if (rgbaMatch) {
    return {
      r: Number(rgbaMatch[1]),
      g: Number(rgbaMatch[2]),
      b: Number(rgbaMatch[3]),
      a: Number(rgbaMatch[4]),
    };
  }

  throw new Error(`Unsupported color format: ${color}`);
}

function compositeOver(fg: Rgba, bg: Rgb): Rgb {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
  };
}

function channelLuminance(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(rgb: Rgb): number {
  return (
    0.2126 * channelLuminance(rgb.r) +
    0.7152 * channelLuminance(rgb.g) +
    0.0722 * channelLuminance(rgb.b)
  );
}

function contrastRatio(fgColor: string, bgColor: string): number {
  const bg = parseColor(bgColor);
  const fg = compositeOver(parseColor(fgColor), bg);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const DARK_SURFACES = [
  ["surfaceBase", rawColors.surfaceBase],
  ["surfaceLow", rawColors.surfaceLow],
  ["surfaceMid", rawColors.surfaceMid],
  ["surfaceHigh", rawColors.surfaceHigh],
] as const;

describe("rawColors WCAG 2.2 AA 명도 대비", () => {
  it("textMuted는 모든 어두운 표면에서 4.5:1 이상을 충족하고 textSecondary와 구분된다", () => {
    assert.notEqual(rawColors.textMuted, rawColors.textSecondary);
    assert.notEqual(rawColors.textMuted, rawColors.textPrimary);
    for (const [surfaceName, surfaceColor] of DARK_SURFACES) {
      const ratio = contrastRatio(rawColors.textMuted, surfaceColor);
      assert.ok(
        ratio >= 4.5,
        `textMuted on ${surfaceName} (${surfaceColor}) = ${ratio.toFixed(2)}:1 (< 4.5:1)`,
      );
    }
  });

  it("borderControl은 모든 어두운 표면에서 3:1 이상을 충족한다", () => {
    for (const [surfaceName, surfaceColor] of DARK_SURFACES) {
      const ratio = contrastRatio(rawColors.borderControl, surfaceColor);
      assert.ok(
        ratio >= 3.0,
        `borderControl on ${surfaceName} (${surfaceColor}) = ${ratio.toFixed(2)}:1 (< 3.0:1)`,
      );
    }
  });

  it("borderPositive, borderWarning, borderNegative, negativeMuted는 모든 어두운 표면에서 3:1 이상을 충족한다", () => {
    const tokens = [
      ["borderPositive", rawColors.borderPositive],
      ["borderWarning", rawColors.borderWarning],
      ["borderNegative", rawColors.borderNegative],
      ["negativeMuted", rawColors.negativeMuted],
    ] as const;

    for (const [tokenName, tokenColor] of tokens) {
      for (const [surfaceName, surfaceColor] of DARK_SURFACES) {
        const ratio = contrastRatio(tokenColor, surfaceColor);
        assert.ok(
          ratio >= 3.0,
          `${tokenName} on ${surfaceName} (${surfaceColor}) = ${ratio.toFixed(2)}:1 (< 3.0:1)`,
        );
      }
    }
  });

  it("warning 텍스트 토큰은 모든 어두운 표면에서 4.5:1 이상을 충족한다", () => {
    for (const [surfaceName, surfaceColor] of DARK_SURFACES) {
      const ratio = contrastRatio(rawColors.warning, surfaceColor);
      assert.ok(
        ratio >= 4.5,
        `warning on ${surfaceName} (${surfaceColor}) = ${ratio.toFixed(2)}:1 (< 4.5:1)`,
      );
    }
  });

  it("CharacterCard 보조 HP 텍스트(rgba(9, 9, 11, 0.6))는 ctaBg 위에서 4.5:1 이상을 충족한다", () => {
    const ratio = contrastRatio("rgba(9, 9, 11, 0.6)", rawColors.ctaBg);
    assert.ok(
      ratio >= 4.5,
      `CharacterCard secondary HP on ctaBg = ${ratio.toFixed(2)}:1 (< 4.5:1)`,
    );
  });
});
