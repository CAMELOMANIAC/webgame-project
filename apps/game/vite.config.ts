import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import { vanillaExtractPlugin } from "@vanilla-extract/vite-plugin";
import react from "@vitejs/plugin-react-swc";
import { defineConfig, type Plugin } from "vite";
import { ViteImageOptimizer } from "vite-plugin-image-optimizer";
import tsconfigPaths from "vite-tsconfig-paths";

const MAP_GRAPH_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../packages/types/src/assets/map_graph.json",
);
const MAP_GRAPH_BARREL_ID = "\0map-graph-barrel";
const MAP_GRAPH_PART_PREFIX = "\0map-graph-part:";

/**
 * map_graph.json의 최상위 키(nodes, edges, buildings, water)를 개별 가상 모듈로 분리해
 * named import(nodes/edges)만 사용하는 라우트 청크(/base/staging 등)에서
 * buildings와 water가 별도 청크로 분리·제외되도록 한다.
 */
function splitMapGraphJson(): Plugin {
  let cached: Record<string, unknown> | null = null;
  const loadMapGraph = () => {
    if (!cached) {
      cached = JSON.parse(fs.readFileSync(MAP_GRAPH_PATH, "utf8")) as Record<
        string,
        unknown
      >;
    }
    return cached;
  };

  return {
    name: "split-map-graph-json",
    enforce: "pre",
    resolveId(source, importer) {
      if (
        source === MAP_GRAPH_BARREL_ID ||
        source.startsWith(MAP_GRAPH_PART_PREFIX)
      ) {
        return source;
      }
      const cleanSource = source.split("?")[0];
      if (cleanSource.endsWith("map_graph.json") && importer) {
        const resolved = path.resolve(
          path.dirname(importer.split("?")[0]),
          cleanSource,
        );
        if (resolved === MAP_GRAPH_PATH) {
          return MAP_GRAPH_BARREL_ID;
        }
      }
      return null;
    },
    load(id) {
      if (id === MAP_GRAPH_BARREL_ID) {
        this.addWatchFile(MAP_GRAPH_PATH);
        const data = loadMapGraph();
        const keys = Object.keys(data);
        const imports = keys
          .map(
            (key) =>
              `import ${key} from ${JSON.stringify(MAP_GRAPH_PART_PREFIX + key)};`,
          )
          .join("\n");
        const namedExports = `export { ${keys.join(", ")} };`;
        const defaultExport = `export default { ${keys.join(", ")} };`;
        return {
          code: `${imports}\n${namedExports}\n${defaultExport}\n`,
          moduleSideEffects: false,
        };
      }
      if (id.startsWith(MAP_GRAPH_PART_PREFIX)) {
        const key = id.slice(MAP_GRAPH_PART_PREFIX.length);
        const data = loadMapGraph();
        if (Object.prototype.hasOwnProperty.call(data, key)) {
          return {
            code: `export default ${JSON.stringify(data[key])};\n`,
            moduleSideEffects: false,
          };
        }
      }
      return null;
    },
    handleHotUpdate({ file }) {
      if (path.resolve(file) === MAP_GRAPH_PATH) {
        cached = null;
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: "./",
  // 예전 빌드 보관 폴더 대신 실제 앱 진입점만 의존성 탐색에 사용한다.
  optimizeDeps: {
    entries: ["index.html"],
    exclude: ["@tanstack/react-router-devtools"],
  },
  plugins: [
    splitMapGraphJson(),
    TanStackRouterVite({
      target: "react",
      autoCodeSplitting: true,
      routeFileIgnorePattern: "\\.css\\.ts$",
    }),
    vanillaExtractPlugin(),
    react(),
    tsconfigPaths(),
    ViteImageOptimizer({
      test: /\.(jpe?g|png|gif|tiff|webp|avif)$/i,
      jpg: { quality: 80, progressive: true },
      jpeg: { quality: 80, progressive: true },
      png: { quality: 80 },
      webp: { quality: 80 },
    }),
  ],
});
