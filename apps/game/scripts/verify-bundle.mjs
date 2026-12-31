import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ALL_CATALOG_ITEMS,
  ENEMY_ARCHETYPES,
  GENE_CATALOG,
  MAP_DISTRICTS,
  STORY_BUILDING_EVENTS,
} from "@webgame/types";

const gameDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const distDir = path.join(gameDir, "dist");
const assetsDir = path.join(distDir, "assets");
const mapGraphPath = path.resolve(
  gameDir,
  "../../packages/types/src/assets/map_graph.json",
);

const mapGraph = JSON.parse(fs.readFileSync(mapGraphPath, "utf8"));

const BUILDING_IMAGE_PATTERN =
  /(apartment|commercial_street|commercial|cultural|factory|infra|lab_building|logistics|luxury_house|medical|office_building|public|utility_facility|villa|warehouse)-[A-Za-z0-9_-]+\.jpg/;

function getStaticImports(code) {
  const imports = new Set();
  for (const match of code.matchAll(/from\s*["']\.\/([^"']+\.js)["']/g)) {
    imports.add(match[1]);
  }
  for (const match of code.matchAll(
    /(?:^|[;,\n])\s*import\s*["']\.\/([^"']+\.js)["']/g,
  )) {
    imports.add(match[1]);
  }
  return [...imports];
}

function getDynamicImports(code) {
  const imports = new Set();
  for (const match of code.matchAll(
    /import\(\s*["']\.\/([^"']+\.js)["']\s*\)/g,
  )) {
    imports.add(match[1]);
  }
  return [...imports];
}

function collectStaticGraph(rootChunkName) {
  const visited = new Map();
  const queue = [rootChunkName];
  while (queue.length > 0) {
    const name = queue.shift();
    if (visited.has(name)) continue;
    const code = fs.readFileSync(path.join(assetsDir, name), "utf8");
    visited.set(name, code);
    for (const dep of getStaticImports(code)) {
      if (!visited.has(dep)) queue.push(dep);
    }
  }
  return visited;
}

function combinedCode(chunkMap) {
  return [...chunkMap.values()].join("\n");
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let pos = 0;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count++;
    pos += needle.length;
  }
  return count;
}

// Unique literal fingerprints from map_graph.json
const sampleNode = mapGraph.nodes[169];
const nodeFingerprint = `${sampleNode.x}`;
const sampleBuilding = mapGraph.buildings.find((b) => b.name && b.category);
const buildingFingerprint = sampleBuilding.name;
const buildingHeightFingerprint = `${sampleBuilding.height}`;
const sampleWater = mapGraph.water.find((pt) => String(pt.y).length >= 12);
const waterFingerprint = `${sampleWater.y}`;
const edgeFingerprint = `{source:${mapGraph.edges[0].source},target:${mapGraph.edges[0].target},type:"${mapGraph.edges[0].type}"}`;

// Unique literal fingerprints from @webgame/types runtime catalogs that must be tree-shaken out of the entry chunk
const sampleItem = ALL_CATALOG_ITEMS[0];
assert.ok(sampleItem, "Expected at least one entry in ALL_CATALOG_ITEMS");
const sampleEnemy = ENEMY_ARCHETYPES[0];
assert.ok(sampleEnemy, "Expected at least one entry in ENEMY_ARCHETYPES");
const sampleBuildingEvent = STORY_BUILDING_EVENTS[0];
assert.ok(
  sampleBuildingEvent,
  "Expected at least one entry in STORY_BUILDING_EVENTS",
);
const sampleGene = GENE_CATALOG[0];
assert.ok(sampleGene, "Expected at least one entry in GENE_CATALOG");
const sampleDistrict = MAP_DISTRICTS[0];
assert.ok(sampleDistrict, "Expected at least one entry in MAP_DISTRICTS");

// 1. Entry chunk check
const indexHtml = fs.readFileSync(path.join(distDir, "index.html"), "utf8");
const entryMatch = indexHtml.match(/src="\.\/assets\/(index-[^"]+\.js)"/);
assert.ok(entryMatch, "Could not find entry script in dist/index.html");
const entryChunkName = entryMatch[1];

const entryGraph = collectStaticGraph(entryChunkName);
const entryCombined = combinedCode(entryGraph);

assert.ok(
  countOccurrences(entryCombined, "roadNodeId") < 10,
  `Entry chunk (${entryChunkName}) must not contain map_graph.json buildings`,
);
assert.ok(
  !entryCombined.includes(buildingFingerprint) &&
    !entryCombined.includes(buildingHeightFingerprint),
  `Entry chunk (${entryChunkName}) must not contain landmark building "${buildingFingerprint}"`,
);
assert.ok(
  !entryCombined.includes(nodeFingerprint),
  `Entry chunk (${entryChunkName}) must not contain map_graph.json nodes`,
);
assert.ok(
  !entryCombined.includes(edgeFingerprint),
  `Entry chunk (${entryChunkName}) must not contain map_graph.json edges`,
);
assert.ok(
  !entryCombined.includes(waterFingerprint),
  `Entry chunk (${entryChunkName}) must not contain map_graph.json water`,
);
assert.ok(
  !BUILDING_IMAGE_PATTERN.test(entryCombined),
  `Entry chunk (${entryChunkName}) must not reference building .jpg assets`,
);
assert.ok(
  !entryCombined.includes(sampleEnemy.id) &&
    !entryCombined.includes(sampleEnemy.name),
  `Entry chunk (${entryChunkName}) must not include enemyCatalog data (${sampleEnemy.id})`,
);
assert.ok(
  !entryCombined.includes(sampleBuildingEvent.id) &&
    !entryCombined.includes(sampleBuildingEvent.title),
  `Entry chunk (${entryChunkName}) must not include buildingEvents data (${sampleBuildingEvent.id})`,
);
assert.ok(
  !entryCombined.includes(sampleGene.id) &&
    !entryCombined.includes(sampleGene.name),
  `Entry chunk (${entryChunkName}) must not include genes data (${sampleGene.id})`,
);
for (const motionSymbol of ["onDragStart", "dragConstraints", "layoutId"]) {
  assert.ok(
    !entryCombined.includes(motionSymbol),
    `Entry chunk (${entryChunkName}) must not statically include motion runtime symbol "${motionSymbol}"`,
  );
}
assert.ok(
  !entryCombined.includes(sampleItem.id) &&
    !entryCombined.includes(sampleItem.name),
  `Entry chunk (${entryChunkName}) must not include itemCatalog data (${sampleItem.id})`,
);
assert.ok(
  !entryCombined.includes("hasteReductionSinceLastCooldown") &&
    !entryCombined.includes("lastTargetSynergy") &&
    !entryCombined.includes("REACTIVE_PROC"),
  `Entry chunk (${entryChunkName}) must not include combatProjection runtime logic`,
);
assert.ok(
  !entryCombined.includes("fullTickTransitionDurationByTick.get") &&
    !entryCombined.includes("firstCooldownTickDurationByEventKey.get") &&
    countOccurrences(entryCombined, "firstCooldownTickDurationByEventKey") <= 1,
  `Entry chunk (${entryChunkName}) must not include battleTimelineIndex runtime logic`,
);

// 2. /base/staging chunk check (Step 1 must not statically load Step 2/3 or map_graph)
const allJsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith(".js"));
const stagingChunkName = allJsFiles.find((f) => /^staging-[^/]+\.js$/.test(f));
assert.ok(stagingChunkName, "Could not find staging-*.js route chunk");

const stagingGraph = collectStaticGraph(stagingChunkName);
const stagingCombined = combinedCode(stagingGraph);
const stagingDynamicImports = getDynamicImports(
  stagingGraph.get(stagingChunkName),
);

assert.ok(
  !stagingCombined.includes(nodeFingerprint),
  `/base/staging (${stagingChunkName}) must not statically include map_graph.json nodes`,
);
assert.ok(
  !stagingCombined.includes(edgeFingerprint),
  `/base/staging (${stagingChunkName}) must not statically include map_graph.json edges`,
);
assert.ok(
  countOccurrences(stagingCombined, "roadNodeId") < 10,
  `/base/staging (${stagingChunkName}) must not include map_graph.json buildings`,
);
assert.ok(
  !stagingCombined.includes(buildingFingerprint) &&
    !stagingCombined.includes(buildingHeightFingerprint),
  `/base/staging (${stagingChunkName}) must not include landmark building "${buildingFingerprint}"`,
);
assert.ok(
  !stagingCombined.includes(waterFingerprint),
  `/base/staging (${stagingChunkName}) must not include map_graph.json water`,
);
assert.ok(
  !stagingCombined.includes("THREE.WebGLRenderer") &&
    !stagingCombined.includes("PerspectiveCamera"),
  `/base/staging (${stagingChunkName}) must not statically import Three.js`,
);
assert.ok(
  !stagingCombined.includes(sampleBuildingEvent.id) &&
    !stagingCombined.includes(sampleBuildingEvent.title),
  `/base/staging (${stagingChunkName}) must not statically include buildingEvents data`,
);
assert.ok(
  !stagingCombined.includes(sampleEnemy.id) &&
    !stagingCombined.includes(sampleEnemy.name),
  `/base/staging (${stagingChunkName}) must not statically include enemyCatalog data`,
);
assert.ok(
  !stagingCombined.includes(sampleDistrict.name),
  `/base/staging (${stagingChunkName}) must not statically include MAP_DISTRICTS data`,
);
assert.ok(
  stagingDynamicImports.some((dep) => dep.startsWith("StagingLoadoutStep-")),
  `/base/staging (${stagingChunkName}) must dynamically import StagingLoadoutStep chunk`,
);
const stagingEntryStepChunkName = stagingDynamicImports.find((dep) =>
  dep.startsWith("StagingEntryStep-"),
);
assert.ok(
  stagingEntryStepChunkName,
  `/base/staging (${stagingChunkName}) must dynamically import StagingEntryStep chunk`,
);

const stagingEntryStepGraph = collectStaticGraph(stagingEntryStepChunkName);
const stagingEntryStepCombined = combinedCode(stagingEntryStepGraph);
assert.ok(
  stagingEntryStepCombined.includes(nodeFingerprint),
  `StagingEntryStep (${stagingEntryStepChunkName}) should include map_graph.json nodes`,
);
assert.ok(
  stagingEntryStepCombined.includes(edgeFingerprint),
  `StagingEntryStep (${stagingEntryStepChunkName}) should include map_graph.json edges`,
);

// 2b. /base/market and ItemDetailModal lazy source checks
const marketChunkName = allJsFiles.find((f) => {
  if (!/^market-[^/]+\.js$/.test(f)) return false;
  const code = fs.readFileSync(path.join(assetsDir, f), "utf8");
  return /\bas component\b/.test(code);
});
assert.ok(marketChunkName, "Could not find /base/market route chunk");
const marketGraph = collectStaticGraph(marketChunkName);
const marketCombined = combinedCode(marketGraph);
const marketDynamicImports = getDynamicImports(
  marketGraph.get(marketChunkName),
);

assert.ok(
  !marketCombined.includes(sampleBuildingEvent.id) &&
    !marketCombined.includes(sampleBuildingEvent.title),
  `/base/market (${marketChunkName}) must not statically include buildingEvents data`,
);
assert.ok(
  !marketCombined.includes(sampleEnemy.id) &&
    !marketCombined.includes(sampleEnemy.name),
  `/base/market (${marketChunkName}) must not statically include enemyCatalog data`,
);
assert.ok(
  !marketCombined.includes(sampleDistrict.name),
  `/base/market (${marketChunkName}) must not statically include MAP_DISTRICTS data`,
);
assert.ok(
  marketDynamicImports.some((dep) => dep.startsWith("ItemDetailModal-")),
  `/base/market (${marketChunkName}) must dynamically import ItemDetailModal chunk`,
);

const itemDetailModalChunkName = allJsFiles.find((f) =>
  /^ItemDetailModal-[^/]+\.js$/.test(f),
);
assert.ok(
  itemDetailModalChunkName,
  "Could not find ItemDetailModal-*.js chunk",
);
const itemDetailModalGraph = collectStaticGraph(itemDetailModalChunkName);
const itemDetailModalCombined = combinedCode(itemDetailModalGraph);
const itemDetailModalDynamicImports = getDynamicImports(
  itemDetailModalGraph.get(itemDetailModalChunkName),
);
assert.ok(
  !itemDetailModalCombined.includes(sampleBuildingEvent.id) &&
    !itemDetailModalCombined.includes(sampleBuildingEvent.title),
  `ItemDetailModal (${itemDetailModalChunkName}) must not statically include buildingEvents data`,
);
assert.ok(
  itemDetailModalDynamicImports.some((dep) =>
    dep.startsWith("resolveItemSource-"),
  ),
  `ItemDetailModal (${itemDetailModalChunkName}) must dynamically import resolveItemSource chunk`,
);

// 3. /field/result chunk check
const resultChunkName = allJsFiles.find((f) => /^result-[^/]+\.js$/.test(f));
assert.ok(resultChunkName, "Could not find result-*.js route chunk");

const resultGraph = collectStaticGraph(resultChunkName);
const resultCombined = combinedCode(resultGraph);
const resultDynamicImports = getDynamicImports(
  resultGraph.get(resultChunkName),
);

assert.ok(
  !resultCombined.includes("THREE.WebGLRenderer") &&
    !resultCombined.includes("PerspectiveCamera"),
  `/field/result (${resultChunkName}) must not statically import Three.js`,
);
assert.ok(
  !resultCombined.includes(nodeFingerprint),
  `/field/result (${resultChunkName}) must not statically include map_graph.json nodes`,
);
assert.ok(
  !resultCombined.includes(edgeFingerprint),
  `/field/result (${resultChunkName}) must not statically include map_graph.json edges`,
);
assert.ok(
  countOccurrences(resultCombined, "roadNodeId") < 10,
  `/field/result (${resultChunkName}) must not statically include map_graph.json buildings`,
);
assert.ok(
  !resultCombined.includes(waterFingerprint),
  `/field/result (${resultChunkName}) must not statically include map_graph.json water`,
);
assert.ok(
  resultDynamicImports.some((dep) => dep.startsWith("RaidOutro-")),
  `/field/result (${resultChunkName}) must dynamically import RaidOutro chunk`,
);

// 4. /base/ and /base/stash chunk checks (no map_graph.nodes leak)
const stashChunkName = allJsFiles.find((f) => /^stash-[^/]+\.js$/.test(f));
assert.ok(stashChunkName, "Could not find stash-*.js route chunk");
const stashGraph = collectStaticGraph(stashChunkName);
const stashCombined = combinedCode(stashGraph);
assert.ok(
  !stashCombined.includes(nodeFingerprint),
  `/base/stash (${stashChunkName}) must not statically include map_graph.json nodes`,
);
assert.ok(
  !stashCombined.includes(edgeFingerprint),
  `/base/stash (${stashChunkName}) must not statically include map_graph.json edges`,
);

const baseIndexChunkName = allJsFiles.find((f) => {
  if (!/^index-[^/]+\.js$/.test(f) || f === entryChunkName) return false;
  const code = fs.readFileSync(path.join(assetsDir, f), "utf8");
  return code.includes("임시 대피 구역") && code.includes("/base/stash");
});
assert.ok(baseIndexChunkName, "Could not find /base/ route chunk");
const baseIndexGraph = collectStaticGraph(baseIndexChunkName);
const baseIndexCombined = combinedCode(baseIndexGraph);
assert.ok(
  !baseIndexCombined.includes(nodeFingerprint),
  `/base/ (${baseIndexChunkName}) must not statically include map_graph.json nodes`,
);
assert.ok(
  !baseIndexCombined.includes(edgeFingerprint),
  `/base/ (${baseIndexChunkName}) must not statically include map_graph.json edges`,
);

// 5. Static JSON asset emission & no inlined buildings/water in any JS chunk
const allJsonFiles = fs
  .readdirSync(assetsDir)
  .filter((f) => f.endsWith(".json"));
const buildingsJsonName = allJsonFiles.find((f) =>
  /^map-graph-buildings-[^/]+\.json$/.test(f),
);
const waterJsonName = allJsonFiles.find((f) =>
  /^map-graph-water-[^/]+\.json$/.test(f),
);
assert.ok(
  buildingsJsonName,
  "Expected hashed map-graph-buildings-*.json static asset in dist/assets",
);
assert.ok(
  waterJsonName,
  "Expected hashed map-graph-water-*.json static asset in dist/assets",
);

const emittedBuildings = JSON.parse(
  fs.readFileSync(path.join(assetsDir, buildingsJsonName), "utf8"),
);
const emittedWater = JSON.parse(
  fs.readFileSync(path.join(assetsDir, waterJsonName), "utf8"),
);
assert.equal(
  emittedBuildings.length,
  mapGraph.buildings.length,
  "Emitted buildings JSON asset must match map_graph.json buildings count",
);
assert.equal(
  emittedWater.length,
  mapGraph.water.length,
  "Emitted water JSON asset must match map_graph.json water count",
);

let fieldCoreChunkName = null;
let fieldCoreChunkBytes = 0;
for (const jsFile of allJsFiles) {
  const code = fs.readFileSync(path.join(assetsDir, jsFile), "utf8");
  assert.ok(
    countOccurrences(code, "roadNodeId") < 10,
    `JS chunk (${jsFile}) must not inline map_graph.json buildings`,
  );
  assert.ok(
    !code.includes(buildingFingerprint) &&
      !code.includes(buildingHeightFingerprint),
    `JS chunk (${jsFile}) must not inline landmark building "${buildingFingerprint}"`,
  );
  assert.ok(
    !code.includes(waterFingerprint),
    `JS chunk (${jsFile}) must not inline map_graph.json water`,
  );
  if (code.includes("PerspectiveCamera") && code.length > fieldCoreChunkBytes) {
    fieldCoreChunkName = jsFile;
    fieldCoreChunkBytes = code.length;
  }
}

assert.ok(fieldCoreChunkName, "Could not locate Three.js field core JS chunk");
assert.ok(
  fieldCoreChunkBytes < 700 * 1024,
  `Field core JS chunk (${fieldCoreChunkName}) must be reduced by >1 MiB from baseline 1,717.6 KiB (actual: ${(fieldCoreChunkBytes / 1024).toFixed(1)} KiB)`,
);

console.log(
  `Bundle verification passed: entry=${entryChunkName} (${entryGraph.get(entryChunkName).length} B), base=${baseIndexChunkName}, stash=${stashChunkName}, staging=${stagingChunkName}, result=${resultChunkName} (lazy=${resultDynamicImports.join(", ")}), fieldCore=${fieldCoreChunkName} (${(fieldCoreChunkBytes / 1024).toFixed(1)} KiB), assets=[${buildingsJsonName}, ${waterJsonName}]`,
);
