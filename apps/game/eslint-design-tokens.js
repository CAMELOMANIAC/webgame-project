const HUD_BLUR_ALLOWLIST = [
  "src/styles/theme.css.ts",
  "src/components/common/GlobalNav.css.ts",
  "src/components/field/MapGraphCanvas.css.ts",
];

const PX_VALUE_RE = /^(\d+(?:\.\d+)?)px$/i;
const INLINE_FONT_SIZE_RE = /font-size\s*:\s*(\d+(?:\.\d+)?)px/gi;
const INLINE_FONT_WEIGHT_300_RE = /font-weight\s*:\s*300\b/i;
const OFF_TOKEN_RED_RE = /#ff716c\b|rgba?\(\s*255\s*,\s*113\s*,\s*108\b/i;
const CAPSULE_RADIUS_RE = /\b9999?px\b/i;

function getPropertyKeyName(key) {
  if (!key) return null;
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return null;
}

function isHudBlurAllowed(filename) {
  if (!filename) return false;
  const normalized = filename.replace(/\\/g, "/");
  return HUD_BLUR_ALLOWLIST.some((allowed) => normalized.endsWith(allowed));
}

function checkTextForInlineViolations(context, node, text) {
  if (typeof text !== "string" || text.length === 0) return;

  if (OFF_TOKEN_RED_RE.test(text)) {
    context.report({
      node,
      message:
        "Off-token red '#ff716c' / 'rgba(255, 113, 108, ...)' is forbidden by DESIGN.md. Use vars.color.negative / rawColors.negative (#ff7162).",
    });
  }

  if (CAPSULE_RADIUS_RE.test(text)) {
    context.report({
      node,
      message:
        "Capsule border radius '999px' / '9999px' is forbidden by DESIGN.md. Use vars.radius.badge (4px) or vars.radius.control (6px).",
    });
  }

  if (INLINE_FONT_WEIGHT_300_RE.test(text)) {
    context.report({
      node,
      message:
        "Font weight 300 is forbidden by DESIGN.md. Use font weights 400-700 (vars.fontWeight).",
    });
  }

  INLINE_FONT_SIZE_RE.lastIndex = 0;
  let match = INLINE_FONT_SIZE_RE.exec(text);
  while (match !== null) {
    const px = Number.parseFloat(match[1]);
    if (px < 11) {
      context.report({
        node,
        message: `Inline font-size ${px}px violates the 11px minimum floor in DESIGN.md. Use 11px (micro) or 12px (ui) and above.`,
      });
    }
    match = INLINE_FONT_SIZE_RE.exec(text);
  }
}

export const designTokensPlugin = {
  rules: {
    "enforce-design-tokens": {
      meta: {
        type: "problem",
        docs: {
          description:
            "Enforce DESIGN.md typography floor (>=11px), font weight (>=400), semantic red (#ff7162), non-capsule radii, and HUD-only backdropFilter.",
        },
        schema: [],
      },
      create(context) {
        const allowBlur = isHudBlurAllowed(context.filename);

        return {
          Property(node) {
            const keyName = getPropertyKeyName(node.key);
            if (!keyName) return;

            if (keyName === "fontSize") {
              if (
                node.value.type === "Literal" &&
                typeof node.value.value === "number" &&
                node.value.value < 11
              ) {
                context.report({
                  node: node.value,
                  message: `fontSize ${node.value.value}px violates the 11px minimum floor in DESIGN.md. Use vars.fontSize.micro (11px) or rawFontSizePx.micro.`,
                });
              } else if (
                node.value.type === "Literal" &&
                typeof node.value.value === "string"
              ) {
                const match = PX_VALUE_RE.exec(node.value.value.trim());
                if (match && Number.parseFloat(match[1]) < 11) {
                  context.report({
                    node: node.value,
                    message: `fontSize "${node.value.value}" violates the 11px minimum floor in DESIGN.md. Use vars.fontSize.micro (11px) or vars.fontSize.ui (12px).`,
                  });
                }
              }
            }

            if (keyName === "fontWeight") {
              if (
                node.value.type === "Literal" &&
                (node.value.value === 300 || node.value.value === "300")
              ) {
                context.report({
                  node: node.value,
                  message:
                    "fontWeight 300 is forbidden by DESIGN.md. Use vars.fontWeight (400-700).",
                });
              }
            }

            if (
              (keyName === "backdropFilter" ||
                keyName === "WebkitBackdropFilter" ||
                keyName === "backdrop-filter" ||
                keyName === "-webkit-backdrop-filter") &&
              !allowBlur
            ) {
              context.report({
                node,
                message:
                  "backdropFilter blur is restricted by DESIGN.md to field floating HUD widgets (theme.css.ts, MapGraphCanvas.css.ts) and GlobalNav.css.ts.",
              });
            }
          },

          Literal(node) {
            if (typeof node.value === "string") {
              checkTextForInlineViolations(context, node, node.value);
            } else if (
              typeof node.value === "number" &&
              node.value === 0xff716c
            ) {
              context.report({
                node,
                message:
                  "Off-token red 0xff716c is forbidden by DESIGN.md. Use rawColors.negative (#ff7162) or 0xff7162.",
              });
            }
          },

          TemplateElement(node) {
            checkTextForInlineViolations(context, node, node.value.raw);
          },
        };
      },
    },
  },
};
