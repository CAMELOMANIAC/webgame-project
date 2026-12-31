import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { vanillaExtractPlugin } from "@vanilla-extract/vite-plugin";
import { createServer } from "vite";

import { splitMapGraphJson } from "../../vite-plugins/splitMapGraphJson.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "../..");
const repoRoot = resolve(gameRoot, "../..");
const srcRoot = resolve(gameRoot, "src");
const typesEntry = resolve(repoRoot, "packages/types/src/index.ts");

/**
 * `apps/game` 단위 테스트용 경량 Vite 서버 팩토리.
 * `configFile: false` 기반으로 프로덕션 전용 플러그인(tanstackRouter,
 * ViteImageOptimizer, tsconfigPaths)을 배제하고 HMR/WS 포트 충돌 및
 * 백그라운드 dep-scan을 원천 차단한다.
 *
 * @param {import("./createTestViteServer.d.ts").CreateTestViteServerOptions} [options]
 */
export async function createTestViteServer(options = {}) {
  const {
    enableMapGraphAssets = false,
    logLevel = "error",
    plugins: extraPlugins = [],
  } = options;

  const plugins = [
    ...(enableMapGraphAssets ? [splitMapGraphJson()] : []),
    vanillaExtractPlugin(),
    ...extraPlugins,
  ];

  return createServer({
    configFile: false,
    root: gameRoot,
    appType: "custom",
    logLevel,
    resolve: {
      alias: {
        "@webgame/types": typesEntry,
        "@": srcRoot,
        src: srcRoot,
      },
    },
    esbuild: {
      jsx: "automatic",
    },
    server: {
      middlewareMode: true,
      hmr: false,
      ws: false,
      watch: null,
      fs: {
        allow: [repoRoot],
      },
    },
    optimizeDeps: {
      noDiscovery: true,
    },
    plugins,
  });
}
