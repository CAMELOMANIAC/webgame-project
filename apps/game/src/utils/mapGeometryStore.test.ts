import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { MapBuilding, MapPoint } from "@webgame/types";

import {
  createMapGeometryLoader,
  EMPTY_MAP_BUILDINGS,
  EMPTY_MAP_WATER,
} from "./mapGeometryStore.ts";

const SAMPLE_BUILDINGS: MapBuilding[] = [
  {
    id: 101,
    roadNodeId: 12,
    height: 20,
    name: "중앙 병원",
    category: "MEDICAL",
    coordinates: [
      { x: 10, y: 10 },
      { x: 20, y: 10 },
      { x: 20, y: 20 },
      { x: 10, y: 20 },
    ],
  },
];

const SAMPLE_WATER: MapPoint[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 50 },
];

function createJsonResponse(payload: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => payload,
  } as Response;
}

describe("createMapGeometryLoader", () => {
  it("로드 전에는 빈 스냅샷과 null 캐시를 안전하게 반환한다", () => {
    const loader = createMapGeometryLoader({
      buildingsUrl: "/assets/buildings.json",
      waterUrl: "/assets/water.json",
      fetcher: async () => createJsonResponse([]),
    });

    assert.equal(loader.getCachedBuildings(), null);
    assert.equal(loader.getCachedWater(), null);
    const snapshot = loader.getSnapshot();
    assert.equal(snapshot.buildings, EMPTY_MAP_BUILDINGS);
    assert.equal(snapshot.water, EMPTY_MAP_WATER);
    assert.equal(snapshot.buildingsLoaded, false);
    assert.equal(snapshot.waterLoaded, false);
    assert.equal(snapshot.isLoaded, false);
  });

  it("동시·반복 호출 시 싱글톤 Promise와 메모리 캐시로 각 에셋을 1회만 fetch한다", async () => {
    const calls: string[] = [];
    const loader = createMapGeometryLoader({
      buildingsUrl: "/assets/buildings.json",
      waterUrl: "/assets/water.json",
      fetcher: (async (input: string | URL | Request) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith("buildings.json")) {
          return createJsonResponse(SAMPLE_BUILDINGS);
        }
        return createJsonResponse(SAMPLE_WATER);
      }) as typeof fetch,
    });

    let notifications = 0;
    const unsubscribe = loader.subscribe(() => {
      notifications += 1;
    });

    const [p1, p2, b1] = await Promise.all([
      loader.preload(),
      loader.preload(),
      loader.loadBuildings(),
    ]);

    assert.equal(calls.filter((u) => u.endsWith("buildings.json")).length, 1);
    assert.equal(calls.filter((u) => u.endsWith("water.json")).length, 1);
    assert.deepEqual(p1.buildings, SAMPLE_BUILDINGS);
    assert.deepEqual(p2.water, SAMPLE_WATER);
    assert.equal(b1, p1.buildings);
    assert.equal(loader.getSnapshot().isLoaded, true);
    assert.ok(notifications >= 2);

    // 캐시된 상태에서 재호출해도 추가 fetch가 발생하지 않는다.
    const cachedAgain = await loader.preload();
    assert.equal(cachedAgain.buildings, SAMPLE_BUILDINGS);
    assert.equal(calls.length, 2);

    unsubscribe();
  });

  it("에셋 로드 실패 시 캐시된 실패 Promise를 초기화해 이후 재시도에 성공한다", async () => {
    let buildingAttempts = 0;
    let waterAttempts = 0;
    const loader = createMapGeometryLoader({
      buildingsUrl: "/assets/buildings.json",
      waterUrl: "/assets/water.json",
      fetcher: (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.endsWith("buildings.json")) {
          buildingAttempts += 1;
          if (buildingAttempts === 1) {
            return createJsonResponse(null, false, 503);
          }
          return createJsonResponse(SAMPLE_BUILDINGS);
        }
        waterAttempts += 1;
        if (waterAttempts === 1) {
          throw new Error("network down");
        }
        return createJsonResponse(SAMPLE_WATER);
      }) as typeof fetch,
    });

    await assert.rejects(
      () => loader.loadBuildings(),
      /Failed to load map geometry asset \(buildings\): HTTP 503/,
    );
    await assert.rejects(() => loader.loadWater(), /network down/);

    assert.equal(loader.getCachedBuildings(), null);
    assert.equal(loader.getCachedWater(), null);
    assert.equal(loader.getSnapshot().isLoaded, false);

    // 재시도 시 정상 로드
    const retried = await loader.preload();
    assert.equal(buildingAttempts, 2);
    assert.equal(waterAttempts, 2);
    assert.deepEqual(retried.buildings, SAMPLE_BUILDINGS);
    assert.deepEqual(retried.water, SAMPLE_WATER);
    assert.equal(loader.getSnapshot().isLoaded, true);
  });
});
