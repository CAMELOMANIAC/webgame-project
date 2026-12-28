export interface RaidRouteGuardInput {
  path: string;
  inRaid: boolean;
  activeRaid: boolean;
  hasResult: boolean;
  isFadingOutroHud: boolean;
  isFaultRecovery: boolean;
}

export function resolveRaidRouteRedirect(
  input: RaidRouteGuardInput,
): string | null {
  const {
    path,
    inRaid,
    activeRaid,
    hasResult,
    isFadingOutroHud,
    isFaultRecovery,
  } = input;
  const fieldRoute = path === "/field" || path.startsWith("/field/");

  if (hasResult && !isFadingOutroHud && path !== "/field/result") {
    return "/field/result";
  }

  if (inRaid && !hasResult) {
    // 치명적 오류 복구 직후에는 /base -> /field 자동 재진입 루프를 막고
    // 3D 캔버스를 마운트하지 않는 안전한 거점 미리보기(/field/user)로 유도한다.
    if (isFaultRecovery) {
      if (
        path === "/field/user" ||
        path === "/field" ||
        path.startsWith("/field/quest")
      ) {
        return null;
      }
      return "/field/user";
    }

    if (
      !fieldRoute ||
      path === "/field/result" ||
      (!activeRaid && path !== "/field")
    ) {
      return "/field";
    }
  }

  if (!inRaid && fieldRoute) {
    return path.startsWith("/field/quest")
      ? path.replace("/field/quest", "/base/quest")
      : "/base";
  }

  return null;
}
