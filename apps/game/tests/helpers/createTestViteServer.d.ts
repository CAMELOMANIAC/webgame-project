import type { LogLevel, PluginOption, ViteDevServer } from "vite";

export interface CreateTestViteServerOptions {
  /**
   * `virtual:map-graph-assets` 가상 모듈과 `/@map-graph-assets/*.json`
   * 개발 미들웨어가 필요한 테스트에서만 `splitMapGraphJson()` 플러그인을 활성화한다.
   *
   * @default false
   */
  enableMapGraphAssets?: boolean;
  /**
   * Vite 서버 로그 레벨.
   *
   * @default "error"
   */
  logLevel?: LogLevel;
  /**
   * 테스트별 추가 Vite 플러그인.
   */
  plugins?: PluginOption[];
}

export function createTestViteServer(
  options?: CreateTestViteServerOptions,
): Promise<ViteDevServer>;
