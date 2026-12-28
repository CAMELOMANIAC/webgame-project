import { useQueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  Navigate,
  Outlet,
  useBlocker,
  useLocation,
} from "@tanstack/react-router";
import { getDefaultStore, useAtom, useAtomValue } from "jotai";
import { motion, useReducedMotion } from "motion/react";
import { type CSSProperties, type MouseEvent, useEffect } from "react";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import { pendingNavigationAtom } from "@/atoms/pendingNavigationAtom";
import {
  faultRecoveryModeAtom,
  isCombatAtom,
  isNavigatingAtom,
  raidOutroAtom,
  unacknowledgedRaidResultsAtom,
} from "@/atoms/raidAtom";
import DevelopmentAccountGate from "@/components/common/DevelopmentAccountGate";
import GlobalNav from "@/components/common/GlobalNav";
import { QuestMessageNotifier } from "@/components/common/QuestMessageNotifier";
import { ToastViewport } from "@/components/common/toast/ToastViewport";
import { BaseScreen } from "@/components/lobby/BaseScreen";
import * as baseStyles from "@/components/lobby/BaseScreen.css";
import { prefetchBootstrapQueries } from "@/utils/bootstrapPrefetch";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { OUTRO_HUD_FADE_SECONDS } from "@/utils/raidOutroConstants";
import { resolveRaidRouteRedirect } from "@/utils/raidRouteGuard";

import * as styles from "./__root.css";

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RouteComponent,
});

type RouterContext = {
  moveDirection: "left" | "right";
};

const APP_TITLE = "회성시";
const DEFAULT_DOCUMENT_TITLE = "회성시 — 생존 탐사";

function getDocumentTitle(
  pathname: string,
  tab: unknown,
  userId: string | null,
): string {
  const path = pathname.replace(/\/$/, "");

  if (import.meta.env.DEV && path.startsWith("/dev/")) {
    if (path === "/dev/battle-sandbox") return `전투 샌드박스 | ${APP_TITLE}`;
    return `개발 도구 | ${APP_TITLE}`;
  }

  if (!userId) {
    return `생존자 선택 | ${APP_TITLE}`;
  }

  if (path === "" || path === "/base") return `임시 대피 구역 | ${APP_TITLE}`;
  if (path === "/base/staging") return `원정 탐사 준비 | ${APP_TITLE}`;
  if (path === "/base/stash" || path === "/base/quarters")
    return `거점 | ${APP_TITLE}`;
  if (path === "/base/lab") return `연구소 | ${APP_TITLE}`;
  if (path === "/base/market") return `거래소 | ${APP_TITLE}`;
  if (path === "/base/quest") return `임무 통신 | ${APP_TITLE}`;
  if (path.startsWith("/base/quest/")) return `임무 대화 | ${APP_TITLE}`;
  if (path === "/field") {
    return tab === "backpack"
      ? `가방 | ${APP_TITLE}`
      : `전술지도 | ${APP_TITLE}`;
  }
  if (path === "/field/quest") return `임무 통신 | ${APP_TITLE}`;
  if (path.startsWith("/field/quest/")) return `임무 대화 | ${APP_TITLE}`;
  if (path === "/field/user") return `거점 미리보기 | ${APP_TITLE}`;
  if (path === "/field/result") return `탐사 결과 | ${APP_TITLE}`;

  return DEFAULT_DOCUMENT_TITLE;
}

function getToastTopInset(pathname: string, userId: string | null): string {
  const path = pathname.replace(/\/$/, "");

  if ((import.meta.env.DEV && path.startsWith("/dev/")) || !userId) {
    return "calc(16px + env(safe-area-inset-top, 0px))";
  }

  // 계정 바(DevelopmentAccountGate) + 각 화면 상단 헤더·뒤로가기·위치 바 아래 안전 여백
  if (
    path === "/base/stash" ||
    path === "/base/quarters" ||
    path === "/base/lab" ||
    path === "/base/market"
  ) {
    return "calc(168px + env(safe-area-inset-top, 0px))";
  }
  if (path === "/base/quest" || path === "/field/quest") {
    return "calc(136px + env(safe-area-inset-top, 0px))";
  }
  if (path.startsWith("/base/quest/") || path.startsWith("/field/quest/")) {
    return "calc(114px + env(safe-area-inset-top, 0px))";
  }
  if (path === "/base/staging") {
    return "calc(112px + env(safe-area-inset-top, 0px))";
  }
  if (path === "/field") {
    return "calc(124px + env(safe-area-inset-top, 0px))";
  }
  if (path === "/field/result") {
    return "calc(48px + env(safe-area-inset-top, 0px))";
  }

  return "calc(116px + env(safe-area-inset-top, 0px))";
}

function SkipToMainLink() {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const mainElement = document.getElementById("main-content");
    mainElement?.focus();
  };

  return (
    <a href="#main-content" className={styles.skipLink} onClick={handleClick}>
      본문으로 건너뛰기
    </a>
  );
}

function RouteComponent() {
  const { pathname, search } = useLocation();
  const tab =
    typeof search === "object" && search !== null && "tab" in search
      ? (search as { tab?: unknown }).tab
      : undefined;
  const userId = useAtomValue(selectedUserIdAtom);

  useEffect(() => {
    document.title = getDocumentTitle(pathname, tab, userId);
  }, [pathname, tab, userId]);

  const toastTopInsetStyle = {
    "--toast-top-inset": getToastTopInset(pathname, userId),
  } as CSSProperties;

  if (import.meta.env.DEV && pathname.startsWith("/dev/")) {
    return (
      <div className={styles.main} style={toastTopInsetStyle}>
        <SkipToMainLink />
        <main id="main-content" tabIndex={-1} className={styles.devMain}>
          <Outlet />
        </main>
        <ToastViewport />
      </div>
    );
  }
  return (
    <div className={styles.main} style={toastTopInsetStyle}>
      <SkipToMainLink />
      <DevelopmentAccountGate>
        <GameLayout />
      </DevelopmentAccountGate>
      <ToastViewport />
    </div>
  );
}

function GameLayout() {
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const reduceMotion = useReducedMotion();
  const path = pathname.replace(/\/$/, "");
  const userId = useAtomValue(selectedUserIdAtom);

  useEffect(() => {
    if (!userId) return;
    prefetchBootstrapQueries(queryClient, userId, path);
  }, [path, queryClient, userId]);
  const pending = useAtomValue(pendingNavigationAtom);
  const isCombat = useAtomValue(isCombatAtom);
  const isNavigating = useAtomValue(isNavigatingAtom);
  const [isFaultRecovery, setIsFaultRecovery] = useAtom(faultRecoveryModeAtom);
  const outro = useAtomValue(raidOutroAtom);
  const raidResults = useAtomValue(unacknowledgedRaidResultsAtom);
  const result = userId ? raidResults[userId] : undefined;
  const character = useGetCharacter();
  const hasPendingResult = Object.values(pending).some(
    (entry) => entry.actorUserId === userId,
  );
  const activeRaid = character.data?.raw.activeRaid?.status === "ACTIVE";
  const inRaid =
    activeRaid || hasPendingResult || isCombat || isNavigating || !!result;
  const fieldRoute = path === "/field" || path.startsWith("/field/");

  useEffect(() => {
    if (!isFaultRecovery) return;
    if (!inRaid || path === "/field") {
      setIsFaultRecovery(false);
    }
  }, [inRaid, isFaultRecovery, path, setIsFaultRecovery]);

  useBlocker({
    enableBeforeUnload: false,
    shouldBlockFn: ({ current, next }) => {
      const store = getDefaultStore();
      const currentPath = current.pathname.replace(/\/$/, "");
      const nextPath = next.pathname.replace(/\/$/, "");
      const hasUnacknowledgedResult = !!(
        userId && store.get(unacknowledgedRaidResultsAtom)[userId]
      );

      if (hasUnacknowledgedResult) {
        return nextPath !== "/field/result";
      }

      return (
        currentPath === "/field" &&
        nextPath !== "/field" &&
        (store.get(isCombatAtom) || store.get(isNavigatingAtom))
      );
    },
  });

  if (!result && character.isLoading) {
    return (
      <main id="main-content" tabIndex={-1} className={styles.outletWrapper}>
        <BaseScreen
          title="데이터 동기화 중"
          description="선택한 생존자의 탐사 상태를 확인합니다."
        />
      </main>
    );
  }
  if (!result && character.error && !character.data) {
    return (
      <main id="main-content" tabIndex={-1} className={styles.outletWrapper}>
        <BaseScreen
          title="생존자 정보를 불러오지 못했습니다"
          description={character.error.message}
        >
          <button
            type="button"
            className={baseStyles.smallAction}
            onClick={() => void character.refetch()}
          >
            다시 불러오기
          </button>
        </BaseScreen>
      </main>
    );
  }

  const isFadingOutroHud = outro?.phase === "fadeHud";
  const redirectTarget = resolveRaidRouteRedirect({
    path,
    inRaid,
    activeRaid,
    hasResult: Boolean(result),
    isFadingOutroHud,
    isFaultRecovery,
  });

  if (redirectTarget) {
    return <Navigate to={redirectTarget} replace />;
  }

  const animateRouteTransition = !reduceMotion && !fieldRoute;

  return (
    <>
      <QuestMessageNotifier inRaid={inRaid} />
      <main
        id="main-content"
        tabIndex={-1}
        className={`${styles.outletWrapper} content-container`}
      >
        <motion.div
          key={fieldRoute ? "field" : path}
          initial={animateRouteTransition ? { opacity: 0, y: 8 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: animateRouteTransition ? 0.2 : 0,
            ease: [0.22, 1, 0.36, 1],
          }}
          style={{ width: "100%", height: "100%" }}
        >
          <Outlet />
        </motion.div>
      </main>
      {(!result || isFadingOutroHud) &&
        (() => {
          const hideGlobalNav = isFadingOutroHud || (fieldRoute && isCombat);
          return (
            <motion.div
              animate={{
                opacity: hideGlobalNav ? 0 : 1,
                y: hideGlobalNav && !reduceMotion ? 20 : 0,
              }}
              transition={{
                duration: reduceMotion
                  ? 0
                  : isFadingOutroHud
                    ? OUTRO_HUD_FADE_SECONDS
                    : 0.25,
                ease: "easeOut",
              }}
              style={hideGlobalNav ? { pointerEvents: "none" } : undefined}
              aria-hidden={hideGlobalNav}
            >
              <GlobalNav
                mode={inRaid ? "raid" : "base"}
                fieldBusy={isCombat || isNavigating}
              />
            </motion.div>
          );
        })()}
    </>
  );
}
