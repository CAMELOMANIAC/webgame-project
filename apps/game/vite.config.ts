import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { tanstackRouter } from "@tanstack/router-plugin/vite";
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
const MAP_GRAPH_ASSETS_VIRTUAL_ID = "virtual:map-graph-assets";
const MAP_GRAPH_ASSETS_RESOLVED_ID = "\0virtual:map-graph-assets";
const MAP_GRAPH_DEV_ASSET_PREFIX = "/@map-graph-assets/";
const MAP_GRAPH_STATIC_ASSET_KEYS = ["buildings", "water"] as const;

type MapGraphStaticAssetKey = (typeof MAP_GRAPH_STATIC_ASSET_KEYS)[number];

function isMapGraphStaticAssetKey(key: string): key is MapGraphStaticAssetKey {
  return (MAP_GRAPH_STATIC_ASSET_KEYS as readonly string[]).includes(key);
}

/**
 * map_graph.json의 최상위 키(nodes, edges, buildings, water)를 개별 가상 모듈로 분리해
 * named import(nodes/edges)만 사용하는 라우트 청크(/base/staging 등)에서
 * buildings와 water가 제외되도록 하고, buildings/water는 해시가 부여된 정적 JSON 에셋과
 * URL 가상 모듈(virtual:map-graph-assets)로 제공한다.
 */
function splitMapGraphJson(): Plugin {
  let cached: Record<string, unknown> | null = null;
  let cachedSerialized: Partial<Record<MapGraphStaticAssetKey, string>> = {};
  let isBuild = false;

  const loadMapGraph = () => {
    if (!cached) {
      cached = JSON.parse(fs.readFileSync(MAP_GRAPH_PATH, "utf8")) as Record<
        string,
        unknown
      >;
    }
    return cached;
  };

  const getSerializedAsset = (key: MapGraphStaticAssetKey): string => {
    const existing = cachedSerialized[key];
    if (existing !== undefined) {
      return existing;
    }
    const data = loadMapGraph();
    const serialized = JSON.stringify(data[key] ?? []);
    cachedSerialized[key] = serialized;
    return serialized;
  };

  return {
    name: "split-map-graph-json",
    enforce: "pre",
    configResolved(config) {
      isBuild = config.command === "build";
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url?.split("?")[0];
        if (!rawUrl?.startsWith(MAP_GRAPH_DEV_ASSET_PREFIX)) {
          next();
          return;
        }
        const fileName = rawUrl.slice(MAP_GRAPH_DEV_ASSET_PREFIX.length);
        if (!fileName.endsWith(".json")) {
          next();
          return;
        }
        const key = fileName.slice(0, -".json".length);
        if (!isMapGraphStaticAssetKey(key)) {
          next();
          return;
        }
        const body = getSerializedAsset(key);
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(body);
      });
    },
    resolveId(source, importer) {
      if (source === MAP_GRAPH_ASSETS_VIRTUAL_ID) {
        return MAP_GRAPH_ASSETS_RESOLVED_ID;
      }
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
      if (id === MAP_GRAPH_ASSETS_RESOLVED_ID) {
        this.addWatchFile(MAP_GRAPH_PATH);
        if (isBuild) {
          const buildingsRefId = this.emitFile({
            type: "asset",
            name: "map-graph-buildings.json",
            source: getSerializedAsset("buildings"),
          });
          const waterRefId = this.emitFile({
            type: "asset",
            name: "map-graph-water.json",
            source: getSerializedAsset("water"),
          });
          return {
            code:
              [
                `export const buildingsUrl = import.meta.ROLLUP_FILE_URL_${buildingsRefId};`,
                `export const waterUrl = import.meta.ROLLUP_FILE_URL_${waterRefId};`,
              ].join("\n") + "\n",
            moduleSideEffects: false,
          };
        }
        return {
          code:
            [
              `export const buildingsUrl = ${JSON.stringify(`${MAP_GRAPH_DEV_ASSET_PREFIX}buildings.json`)};`,
              `export const waterUrl = ${JSON.stringify(`${MAP_GRAPH_DEV_ASSET_PREFIX}water.json`)};`,
            ].join("\n") + "\n",
          moduleSideEffects: false,
        };
      }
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
        cachedSerialized = {};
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
    tanstackRouter({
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
