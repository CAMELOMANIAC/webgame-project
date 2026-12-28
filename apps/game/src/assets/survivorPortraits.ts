import legacySurvivorPortrait from "./survivor-portrait-tranparent.png";

export interface SurvivorPortraitInput {
  variantId?: string | null;
  definitionId?: string | null;
  displayName?: string | null;
  variant?: {
    id?: string | null;
    definition?: {
      id?: string | null;
      name?: string | null;
    } | null;
  } | null;
}

export type SurvivorPortraitResolution =
  | {
      kind: "image";
      src: string;
      variantKey: string;
      label: string;
    }
  | {
      kind: "fallback";
      variantKey: string;
      monogram: string;
      code: string;
      label: string;
    };

const SURVIVOR_PORTRAIT_BY_VARIANT_ID: Record<string, string> = {
  "legacy-origin": legacySurvivorPortrait,
};

const SURVIVOR_PORTRAIT_BY_DEFINITION_ID: Record<string, string> = {
  "legacy-survivor": legacySurvivorPortrait,
};

interface FallbackMeta {
  variantKey: string;
  code: string;
  defaultName: string;
}

const FALLBACK_META_BY_VARIANT_ID: Record<string, FallbackMeta> = {
  "haerin-origin": {
    variantKey: "haerin-origin",
    code: "HR-02",
    defaultName: "서해린",
  },
  "jiwon-origin": {
    variantKey: "jiwon-origin",
    code: "JW-03",
    defaultName: "한지원",
  },
};

const FALLBACK_META_BY_DEFINITION_ID: Record<string, FallbackMeta> = {
  "survivor-haerin": FALLBACK_META_BY_VARIANT_ID["haerin-origin"],
  "survivor-jiwon": FALLBACK_META_BY_VARIANT_ID["jiwon-origin"],
};

const HANGUL_ONLY_RE = /^[가-힣]+$/;

function extractMonogram(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "생";
  if (HANGUL_ONLY_RE.test(trimmed)) {
    if (trimmed.length >= 3) {
      return trimmed.slice(-2);
    }
    return trimmed;
  }
  const tokens = trimmed.split(/[\s_-]+/).filter(Boolean);
  if (tokens.length >= 2) {
    return `${tokens[0][0] ?? ""}${tokens[1][0] ?? ""}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

function buildFallbackCode(
  variantId?: string | null,
  definitionId?: string | null,
): string {
  const source = (variantId ?? definitionId ?? "").trim();
  if (!source) return "SV-00";
  const letters = source
    .replace(/^survivor[-_]/i, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 2)
    .toUpperCase();
  return letters ? `${letters}-00` : "SV-00";
}

export function resolveSurvivorPortrait(
  input?: SurvivorPortraitInput | null,
): SurvivorPortraitResolution {
  const variantId = input?.variantId ?? input?.variant?.id ?? null;
  const definitionId =
    input?.definitionId ?? input?.variant?.definition?.id ?? null;
  const fallbackMeta =
    (variantId ? FALLBACK_META_BY_VARIANT_ID[variantId] : undefined) ??
    (definitionId ? FALLBACK_META_BY_DEFINITION_ID[definitionId] : undefined);
  const label =
    input?.displayName?.trim() ||
    input?.variant?.definition?.name?.trim() ||
    fallbackMeta?.defaultName ||
    "생존자";

  if (variantId && SURVIVOR_PORTRAIT_BY_VARIANT_ID[variantId]) {
    return {
      kind: "image",
      src: SURVIVOR_PORTRAIT_BY_VARIANT_ID[variantId],
      variantKey: variantId,
      label,
    };
  }

  if (definitionId && SURVIVOR_PORTRAIT_BY_DEFINITION_ID[definitionId]) {
    return {
      kind: "image",
      src: SURVIVOR_PORTRAIT_BY_DEFINITION_ID[definitionId],
      variantKey: variantId ?? definitionId,
      label,
    };
  }

  if (!variantId && !definitionId && label === "강도윤") {
    return {
      kind: "image",
      src: legacySurvivorPortrait,
      variantKey: "legacy-origin",
      label,
    };
  }

  return {
    kind: "fallback",
    variantKey:
      fallbackMeta?.variantKey ?? variantId ?? definitionId ?? "unknown",
    monogram: extractMonogram(label),
    code: fallbackMeta?.code ?? buildFallbackCode(variantId, definitionId),
    label,
  };
}
