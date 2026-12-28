export type SystemFaultKind = "not-found" | "route-error" | "runtime-error";

export interface SystemFaultInfo {
  code: string;
  title: string;
  description: string;
}

export class PixiInitError extends Error {
  constructor(cause: unknown) {
    const message =
      cause instanceof Error && cause.message.trim()
        ? cause.message
        : String(cause);
    super(message);
    this.name = "PixiInitError";
  }
}

const WEBGL_OR_PIXI_ERROR_RE = /webgl|pixi|canvas context|gpu/i;

export function isWebglOrPixiError(error: unknown): boolean {
  if (error instanceof PixiInitError) return true;
  if (error instanceof Error) {
    return (
      error.name === "PixiInitError" ||
      WEBGL_OR_PIXI_ERROR_RE.test(error.message)
    );
  }
  if (typeof error === "string") {
    return WEBGL_OR_PIXI_ERROR_RE.test(error);
  }
  return false;
}

export function resolveSystemFaultInfo(
  kind: SystemFaultKind,
  error?: unknown,
): SystemFaultInfo {
  if (kind === "not-found") {
    return {
      code: "ERR-404",
      title: "유효하지 않은 경로입니다",
      description:
        "현재 경로를 불러올 수 없어 안전 복구 화면으로 전환했습니다.",
    };
  }

  if (isWebglOrPixiError(error)) {
    return {
      code: "ERR-WEBGL",
      title: "전투 그래픽 초기화에 실패했습니다",
      description:
        "전투 캔버스 렌더링을 초기화할 수 없어 안전 복구 화면으로 전환했습니다.",
    };
  }

  if (kind === "route-error") {
    return {
      code: "ERR-ROUTE",
      title: "화면을 불러오는 중 오류가 발생했습니다",
      description:
        "요청한 경로를 표시할 수 없어 안전 복구 화면으로 전환했습니다.",
    };
  }

  return {
    code: "ERR-RUNTIME",
    title: "예기치 않은 시스템 오류가 발생했습니다",
    description: "실행 중 오류가 감지되어 안전 복구 화면으로 전환했습니다.",
  };
}

export function formatFaultPath(hash?: string, pathname?: string): string {
  const trimmedHash = hash?.trim();
  if (trimmedHash) {
    return trimmedHash.startsWith("#") ? trimmedHash : `#${trimmedHash}`;
  }
  const trimmedPathname = pathname?.trim();
  if (trimmedPathname && trimmedPathname !== "/") {
    return `#${trimmedPathname}`;
  }
  return "#/";
}

export function formatFaultTimestamp(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "UNKNOWN";
  }
  return date.toISOString();
}
