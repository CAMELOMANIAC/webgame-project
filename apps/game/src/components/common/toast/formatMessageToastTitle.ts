const HANGUL_SYLLABLE_START = 0xac00;
const HANGUL_SYLLABLE_END = 0xd7a3;
const JONGSEONG_COUNT = 28;
const RIEUL_JONGSEONG_INDEX = 8;

export function formatMessageToastTitle(
  speakerName?: string | null,
): string {
  const trimmed = speakerName?.trim() ?? "";
  if (trimmed.length === 0) {
    return "새 메시지";
  }

  const lastCode = trimmed.charCodeAt(trimmed.length - 1);
  if (lastCode >= HANGUL_SYLLABLE_START && lastCode <= HANGUL_SYLLABLE_END) {
    const jongseong = (lastCode - HANGUL_SYLLABLE_START) % JONGSEONG_COUNT;
    const particle =
      jongseong !== 0 && jongseong !== RIEUL_JONGSEONG_INDEX
        ? "으로부터"
        : "로부터";
    return `${trimmed}${particle} 메시지`;
  }

  return `${trimmed}로부터 메시지`;
}
