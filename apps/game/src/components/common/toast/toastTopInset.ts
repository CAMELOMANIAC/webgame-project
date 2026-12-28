export function getToastTopInset(
  pathname: string,
  userId: string | null,
  isDev = false,
): string {
  const path = pathname.replace(/\/$/, "");

  if ((isDev && path.startsWith("/dev/")) || !userId) {
    return "calc(16px + env(safe-area-inset-top, 0px))";
  }

  // 각 화면 상단 헤더·뒤로가기·위치 바 아래 안전 여백
  if (
    path === "/base/stash" ||
    path === "/base/quarters" ||
    path === "/base/lab" ||
    path === "/base/market"
  ) {
    return "calc(133px + env(safe-area-inset-top, 0px))";
  }
  if (path === "/base/quest" || path === "/field/quest") {
    return "calc(81px + env(safe-area-inset-top, 0px))";
  }
  if (path.startsWith("/base/quest/") || path.startsWith("/field/quest/")) {
    return "calc(79px + env(safe-area-inset-top, 0px))";
  }
  if (path === "/base/staging") {
    return "calc(77px + env(safe-area-inset-top, 0px))";
  }
  if (path === "/field") {
    return "calc(89px + env(safe-area-inset-top, 0px))";
  }
  if (path === "/field/result") {
    return "calc(16px + env(safe-area-inset-top, 0px))";
  }

  return "calc(81px + env(safe-area-inset-top, 0px))";
}
