import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { getDefaultStore } from "jotai";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");
const mapGraphPath = resolve(
  gameRoot,
  "../../packages/types/src/assets/map_graph.json",
);
const mapGraph = JSON.parse(readFileSync(mapGraphPath, "utf8"));

let viteServer;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    logLevel: "error",
    resolve: {
      alias: {
        "@webgame/types": resolve(gameRoot, "../../packages/types/src/index.ts"),
      },
    },
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

function requestMiddleware(url) {
  return new Promise((resolvePromise, rejectPromise) => {
    const chunks = [];
    const headers = new Map();
    const req = { url, method: "GET", headers: {} };
    const res = {
      statusCode: 200,
      setHeader(name, value) {
        headers.set(name.toLowerCase(), value);
      },
      getHeader(name) {
        return headers.get(name.toLowerCase());
      },
      write(chunk) {
        chunks.push(Buffer.from(chunk));
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.from(chunk));
        resolvePromise({
          statusCode: this.statusCode,
          headers,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      },
    };
    viteServer.middlewares(req, res, (err) => {
      if (err) rejectPromise(err);
      else
        resolvePromise({
          statusCode: 404,
          headers,
          body: "",
        });
    });
  });
}

test("Vite dev 서버는 virtual:map-graph-assets URL을 제공하고 buildings/water JSON을 정상 서빙한다", async () => {
  const virtualAssets = await viteServer.ssrLoadModule(
    "virtual:map-graph-assets",
  );
  assert.equal(virtualAssets.buildingsUrl, "/@map-graph-assets/buildings.json");
  assert.equal(virtualAssets.waterUrl, "/@map-graph-assets/water.json");

  const buildingsRes = await requestMiddleware(virtualAssets.buildingsUrl);
  assert.equal(buildingsRes.statusCode, 200);
  assert.match(
    String(buildingsRes.headers.get("content-type")),
    /application\/json/,
  );
  const parsedBuildings = JSON.parse(buildingsRes.body);
  assert.equal(parsedBuildings.length, mapGraph.buildings.length);

  const waterRes = await requestMiddleware(virtualAssets.waterUrl);
  assert.equal(waterRes.statusCode, 200);
  assert.match(
    String(waterRes.headers.get("content-type")),
    /application\/json/,
  );
  const parsedWater = JSON.parse(waterRes.body);
  assert.equal(parsedWater.length, mapGraph.water.length);
});

test("recommendedDestinations 인덱스는 미로드 빈 상태와 로드 완료 상태 모두 안전하게 동작한다", async () => {
  const recommended = await viteServer.ssrLoadModule(
    "/src/utils/recommendedDestinations.ts",
  );

  const emptyIndex = recommended.getBuildingDestinationIndex([]);
  assert.equal(emptyIndex.allBuildingsById.size, 0);
  assert.equal(emptyIndex.landmarkBuildingById.size, 0);
  assert.equal(emptyIndex.landmarkBuildingByRoadNode.size, 0);
  assert.equal(emptyIndex.staticRecommendedDestinations.length, 0);

  const loadedIndex = recommended.getBuildingDestinationIndex(
    mapGraph.buildings,
  );
  assert.equal(loadedIndex.allBuildingsById.size, mapGraph.buildings.length);
  assert.ok(loadedIndex.staticRecommendedDestinations.length > 0);
  const firstLandmark = loadedIndex.staticRecommendedDestinations[0];
  assert.ok(loadedIndex.landmarkBuildingById.has(firstLandmark.buildingId));
  assert.ok(loadedIndex.landmarkBuildingByRoadNode.has(firstLandmark.nodeId));
});

test("raidOutro.beginRaidOutro는 playerCoordsAtom 부재 시 등록된 노드 좌표 리더로 폴백한다", async () => {
  const prevStorage = globalThis.sessionStorage;
  const memoryStorage = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => memoryStorage.get(key) ?? null,
    setItem: (key, value) => {
      memoryStorage.set(key, String(value));
    },
    removeItem: (key) => {
      memoryStorage.delete(key);
    },
    clear: () => {
      memoryStorage.clear();
    },
    key: (index) => [...memoryStorage.keys()][index] ?? null,
    get length() {
      return memoryStorage.size;
    },
  };

  try {
    const raidAtom = await viteServer.ssrLoadModule("/src/atoms/raidAtom.ts");
    const raidOutro = await viteServer.ssrLoadModule("/src/utils/raidOutro.ts");
    const store = getDefaultStore();

    store.set(raidAtom.playerCoordsAtom, null);
    store.set(raidAtom.currentNodeIdAtom, 42);
    store.set(raidAtom.raidOutroAtom, null);

    // 리더 미등록 상태에서는 예외 없이 무시
    raidOutro.beginRaidOutro();
    assert.equal(store.get(raidAtom.raidOutroAtom), null);

    // 필드 지도 노드 좌표 리더 등록 시 폴백 좌표로 아웃트로 시작
    const unregister = raidOutro.registerLiveMapNodeCoordsReader((nodeId) =>
      nodeId === 42 ? { x: 123.5, y: 456.25 } : null,
    );
    try {
      raidOutro.beginRaidOutro();
      const outro = store.get(raidAtom.raidOutroAtom);
      assert.ok(outro);
      assert.deepEqual(outro.focus, { x: 123.5, y: 456.25 });
      assert.equal(outro.phase, "fadeHud");
    } finally {
      unregister();
      store.set(raidAtom.raidOutroAtom, null);
    }
  } finally {
    if (prevStorage === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = prevStorage;
  }
});
