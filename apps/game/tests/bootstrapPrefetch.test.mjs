import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { getDefaultStore } from "jotai";
import React, { useEffect } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

function createMinimalDomRoot() {
  const doc = {
    nodeType: 9,
    createElement(tag) {
      return createElementNode(tag.toUpperCase());
    },
    createTextNode(text) {
      return {
        nodeType: 3,
        nodeValue: String(text),
        parentNode: null,
        ownerDocument: doc,
      };
    },
    createComment(text) {
      return {
        nodeType: 8,
        data: String(text),
        parentNode: null,
        ownerDocument: doc,
      };
    },
    addEventListener() {},
    removeEventListener() {},
    activeElement: null,
    defaultView: null,
  };

  function createElementNode(tagName) {
    return {
      nodeType: 1,
      tagName,
      nodeName: tagName,
      namespaceURI: "http://www.w3.org/1999/xhtml",
      ownerDocument: doc,
      parentNode: null,
      childNodes: [],
      style: {},
      attributes: new Map(),
      get firstChild() {
        return this.childNodes[0] ?? null;
      },
      get lastChild() {
        return this.childNodes[this.childNodes.length - 1] ?? null;
      },
      setAttribute(name, value) {
        this.attributes.set(name, String(value));
      },
      removeAttribute(name) {
        this.attributes.delete(name);
      },
      appendChild(child) {
        child.parentNode = this;
        this.childNodes.push(child);
        return child;
      },
      insertBefore(child, ref) {
        child.parentNode = this;
        const idx = this.childNodes.indexOf(ref);
        if (idx === -1) this.childNodes.push(child);
        else this.childNodes.splice(idx, 0, child);
        return child;
      },
      removeChild(child) {
        const idx = this.childNodes.indexOf(child);
        if (idx !== -1) this.childNodes.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      addEventListener() {},
      removeEventListener() {},
      set textContent(val) {
        this.childNodes.length = 0;
        if (val) {
          this.appendChild(doc.createTextNode(val));
        }
      },
      get textContent() {
        return this.childNodes
          .map((c) => c.nodeValue ?? c.textContent)
          .join("");
      },
    };
  }

  const container = createElementNode("DIV");
  doc.body = container;
  doc.documentElement = container;

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevIFrame = globalThis.HTMLIFrameElement;
  globalThis.window = globalThis;
  globalThis.document = doc;
  if (!globalThis.HTMLIFrameElement) {
    globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
  }
  doc.defaultView = globalThis;

  return {
    container,
    cleanup() {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
      if (prevDocument === undefined) delete globalThis.document;
      else globalThis.document = prevDocument;
      if (prevIFrame === undefined) delete globalThis.HTMLIFrameElement;
      else globalThis.HTMLIFrameElement = prevIFrame;
    },
  };
}

function createDeferred() {
  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((res, rej) => {
    resolvePromise = res;
    rejectPromise = rej;
  });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeCharacter(id, userId, overrides = {}) {
  return {
    id,
    displayName: `생존자-${id}`,
    userId,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 5,
    fatigue: 0,
    maxFatigue: 100,
    weight: 0,
    maxWeight: 50,
    time: 0,
    isRaiding: false,
    currentNodeId: 0,
    activeRaidId: null,
    activeRaid: null,
    user: { nickname: "테스터" },
    equipment: [],
    inventory: [],
    ...overrides,
  };
}

async function flushMicrotasks(turns = 8) {
  for (let i = 0; i < turns; i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
}

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    clear() {
      data.clear();
    },
  };
}

let viteServer;
let authAtom;
let raidAtom;
let characterData;
let useGetCharacterMod;
let useCharacterCollectionMod;
let useJournalMod;
let bootstrapPrefetchMod;
let prevLocalStorage;
let prevSessionStorage;

before(async () => {
  prevLocalStorage = globalThis.localStorage;
  prevSessionStorage = globalThis.sessionStorage;
  globalThis.localStorage = createMemoryStorage();
  globalThis.sessionStorage = createMemoryStorage();

  viteServer = await createServer({
    root: gameRoot,
    logLevel: "error",
    resolve: {
      alias: {
        "@webgame/types": resolve(
          gameRoot,
          "../../packages/types/src/index.ts",
        ),
      },
    },
    server: { middlewareMode: true },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });

  authAtom = await viteServer.ssrLoadModule("/src/atoms/authAtom.ts");
  raidAtom = await viteServer.ssrLoadModule("/src/atoms/raidAtom.ts");
  characterData = await viteServer.ssrLoadModule("/src/utils/characterData.ts");
  useCharacterCollectionMod = await viteServer.ssrLoadModule(
    "/src/utils/hooks/useCharacterCollection.ts",
  );
  useJournalMod = await viteServer.ssrLoadModule(
    "/src/utils/hooks/useJournal.ts",
  );
  useGetCharacterMod = await viteServer.ssrLoadModule(
    "/src/utils/hooks/useGetCharacter.ts",
  );
  bootstrapPrefetchMod = await viteServer.ssrLoadModule(
    "/src/utils/bootstrapPrefetch.ts",
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
  if (prevLocalStorage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = prevLocalStorage;
  if (prevSessionStorage === undefined) delete globalThis.sessionStorage;
  else globalThis.sessionStorage = prevSessionStorage;
});

test("초기 부팅 시 GET /user/:userId/character, /characters, /journal, 경로 쿼리가 직렬 대기 없이 병렬 시작되고 characterKey 캐시에 동기화된다", async () => {
  const dom = createMinimalDomRoot();
  const prevFetch = globalThis.fetch;
  const store = getDefaultStore();
  store.set(authAtom.selectedUserIdAtom, "user-1");

  const requestedPaths = [];
  const deferreds = {
    selectedChar: createDeferred(),
    roster: createDeferred(),
    journal: createDeferred(),
    stash: createDeferred(),
    credits: createDeferred(),
  };

  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedPaths.push(url.pathname);
    if (url.pathname === "/user/user-1/character") {
      return deferreds.selectedChar.promise;
    }
    if (url.pathname === "/user/user-1/characters") {
      return deferreds.roster.promise;
    }
    if (url.pathname === "/user/user-1/journal") {
      return deferreds.journal.promise;
    }
    if (url.pathname === "/user/user-1/stash") {
      return deferreds.stash.promise;
    }
    if (url.pathname === "/user/user-1/credits") {
      return deferreds.credits.promise;
    }
    throw new Error(`Unexpected fetch: ${url.pathname}`);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  let latestCharacter = null;

  function BootHarness() {
    useEffect(() => {
      bootstrapPrefetchMod.prefetchBootstrapQueries(
        queryClient,
        "user-1",
        "/base/lab",
      );
    }, []);
    latestCharacter = useGetCharacterMod.useGetCharacter();
    return null;
  }

  const root = createRoot(dom.container);
  try {
    flushSync(() => {
      root.render(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(BootHarness),
        ),
      );
    });
    await flushMicrotasks();

    // 모든 부팅 쿼리가 단 하나의 응답도 기다리지 않고 병렬 발행되어야 한다
    assert.ok(requestedPaths.includes("/user/user-1/character"));
    assert.ok(requestedPaths.includes("/user/user-1/characters"));
    assert.ok(requestedPaths.includes("/user/user-1/journal"));
    assert.ok(requestedPaths.includes("/user/user-1/stash"));
    assert.ok(requestedPaths.includes("/user/user-1/credits"));
    assert.equal(
      requestedPaths.some((p) => p.startsWith("/character/")),
      false,
      "초기 부팅 시 GET /character/:id 직렬 요청이 발생해서는 안 된다",
    );
    assert.equal(latestCharacter.isLoading, true);

    // 로스터가 아직 대기 중이어도 선택 생존자 응답만으로 즉시 로딩이 끝나야 한다
    deferreds.selectedChar.resolve(
      jsonResponse(makeCharacter("char-1", "user-1")),
    );
    await flushMicrotasks();

    assert.equal(latestCharacter.isLoading, false);
    assert.equal(latestCharacter.data?.raw.id, "char-1");
    assert.equal(
      queryClient.getQueryData(characterData.characterKey("user-1", "char-1"))
        ?.raw.id,
      "char-1",
    );

    // 나머지 응답이 도착해도 GET /character/char-1 중복 요청이 없어야 한다
    deferreds.roster.resolve(
      jsonResponse({
        selectedCharacterId: "char-1",
        characters: [{ id: "char-1", displayName: "생존자-char-1" }],
      }),
    );
    deferreds.journal.resolve(
      jsonResponse({ missions: [], contacts: [], unreadMessages: [] }),
    );
    deferreds.stash.resolve(jsonResponse([]));
    deferreds.credits.resolve(jsonResponse({ credits: 100 }));
    await flushMicrotasks();

    assert.equal(
      requestedPaths.filter((p) => p === "/character/char-1").length,
      0,
    );
  } finally {
    flushSync(() => root.unmount());
    queryClient.clear();
    globalThis.fetch = prevFetch;
    dom.cleanup();
  }
});

test("로스터 응답이 선택 생존자 응답보다 먼저 도착해도 GET /character/:id 중복 요청을 발행하지 않는다", async () => {
  const dom = createMinimalDomRoot();
  const prevFetch = globalThis.fetch;
  const store = getDefaultStore();
  store.set(authAtom.selectedUserIdAtom, "user-race");

  const requestedPaths = [];
  const selectedDeferred = createDeferred();
  const rosterDeferred = createDeferred();

  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedPaths.push(url.pathname);
    if (url.pathname === "/user/user-race/character") {
      return selectedDeferred.promise;
    }
    if (url.pathname === "/user/user-race/characters") {
      return rosterDeferred.promise;
    }
    throw new Error(`Unexpected fetch: ${url.pathname}`);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  let latestCharacter = null;

  function RaceHarness() {
    latestCharacter = useGetCharacterMod.useGetCharacter();
    return null;
  }

  const root = createRoot(dom.container);
  try {
    flushSync(() => {
      root.render(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(RaceHarness),
        ),
      );
    });
    await flushMicrotasks();

    // 로스터 먼저 완료
    rosterDeferred.resolve(
      jsonResponse({
        selectedCharacterId: "char-race-1",
        characters: [{ id: "char-race-1", displayName: "생존자" }],
      }),
    );
    await flushMicrotasks();

    assert.equal(
      requestedPaths.includes("/character/char-race-1"),
      false,
      "선택 생존자 요청 진행 중에는 GET /character/:id를 중복 발행하지 않아야 한다",
    );
    assert.equal(latestCharacter.isLoading, true);

    // 선택 생존자 응답 도착
    selectedDeferred.resolve(
      jsonResponse(makeCharacter("char-race-1", "user-race")),
    );
    await flushMicrotasks();

    assert.equal(latestCharacter.isLoading, false);
    assert.equal(latestCharacter.data?.raw.id, "char-race-1");
    assert.equal(requestedPaths.includes("/character/char-race-1"), false);
  } finally {
    flushSync(() => root.unmount());
    queryClient.clear();
    globalThis.fetch = prevFetch;
    dom.cleanup();
  }
});

test("selectedCharacterIdOverride 호출은 기존 GET /character/:characterId 경로와 캐시 키를 유지한다", async () => {
  const dom = createMinimalDomRoot();
  const prevFetch = globalThis.fetch;
  const store = getDefaultStore();
  store.set(authAtom.selectedUserIdAtom, "user-override");

  const requestedPaths = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedPaths.push(url.pathname);
    if (url.pathname === "/character/char-override-2") {
      return jsonResponse(makeCharacter("char-override-2", "user-override"));
    }
    throw new Error(`Unexpected fetch: ${url.pathname}`);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  let latestCharacter = null;

  function OverrideHarness() {
    latestCharacter = useGetCharacterMod.useGetCharacter(
      undefined,
      "char-override-2",
      { enabled: true },
    );
    return null;
  }

  const root = createRoot(dom.container);
  try {
    flushSync(() => {
      root.render(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(OverrideHarness),
        ),
      );
    });
    await flushMicrotasks();

    assert.deepEqual(requestedPaths, ["/character/char-override-2"]);
    assert.equal(latestCharacter.data?.raw.id, "char-override-2");
    assert.equal(
      queryClient.getQueryData(
        characterData.characterKey("user-override", "char-override-2"),
      )?.raw.id,
      "char-override-2",
    );
  } finally {
    flushSync(() => root.unmount());
    queryClient.clear();
    globalThis.fetch = prevFetch;
    dom.cleanup();
  }
});

test("createSelectedCharacterQueryOptions는 비정상 레이드 자동 복구(raid/recover)와 isInventoryDirtyAtom 보호 로직을 유지한다", async () => {
  const prevFetch = globalThis.fetch;
  const store = getDefaultStore();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  // 1) 비정상 레이드 자동 복구 검증
  const calls = [];
  let charFetchCount = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if (url.pathname === "/user/user-rec/character") {
      charFetchCount += 1;
      if (charFetchCount === 1) {
        return jsonResponse(
          makeCharacter("char-rec", "user-rec", {
            isRaiding: true,
            activeRaidId: "raid-dead",
            activeRaid: { id: "raid-dead", status: "EXTRACTED" },
          }),
        );
      }
      return jsonResponse(
        makeCharacter("char-rec", "user-rec", {
          isRaiding: false,
          activeRaidId: null,
          activeRaid: null,
        }),
      );
    }
    if (
      url.pathname === "/character/char-rec/raid/recover" &&
      init?.method === "POST"
    ) {
      return jsonResponse({ recovered: true });
    }
    throw new Error(`Unexpected fetch: ${url.pathname}`);
  };

  try {
    const recovered = await queryClient.fetchQuery(
      characterData.createSelectedCharacterQueryOptions(
        queryClient,
        "user-rec",
      ),
    );
    assert.deepEqual(calls, [
      "GET /user/user-rec/character",
      "POST /character/char-rec/raid/recover",
      "GET /user/user-rec/character",
    ]);
    assert.equal(recovered.raw.isRaiding, false);
    assert.equal(
      queryClient.getQueryData(
        characterData.characterKey("user-rec", "char-rec"),
      )?.raw.isRaiding,
      false,
    );

    // 2) isInventoryDirtyAtom 보호 로직 검증
    queryClient.removeQueries({
      queryKey: characterData.selectedCharacterKey("user-rec"),
      exact: true,
    });
    const weaponMaster = {
      id: "wpn-1",
      name: "단검",
      iconKey: "DAGGER",
      weight: 1.5,
      value: 10,
    };
    const cachedChar = characterData.normalizeCharacterData(
      makeCharacter("char-rec", "user-rec", {
        isRaiding: true,
        activeRaidId: "raid-live",
        activeRaid: { id: "raid-live", status: "ACTIVE" },
        weight: 1.5,
        equipment: [{ id: "eq-1", slotIndex: 2, weaponMaster }],
        inventory: [],
      }),
    );
    queryClient.setQueryData(
      characterData.characterKey("user-rec", "char-rec"),
      cachedChar,
    );
    store.set(raidAtom.isInventoryDirtyAtom, true);

    globalThis.fetch = async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/user/user-rec/character") {
        return jsonResponse(
          makeCharacter("char-rec", "user-rec", {
            isRaiding: true,
            activeRaidId: "raid-live",
            activeRaid: { id: "raid-live", status: "ACTIVE" },
            weight: 1.5,
            equipment: [{ id: "eq-1", slotIndex: 0, weaponMaster }],
            inventory: [],
          }),
        );
      }
      throw new Error(`Unexpected fetch: ${url.pathname}`);
    };

    const protectedResult = await queryClient.fetchQuery(
      characterData.createSelectedCharacterQueryOptions(
        queryClient,
        "user-rec",
      ),
    );
    assert.equal(
      protectedResult.raw.equipment[2]?.weaponMaster?.id,
      "wpn-1",
      "isInventoryDirtyAtom이 true이고 동일 아이템 풀이면 로컬 슬롯 배치를 유지해야 한다",
    );
    assert.equal(store.get(raidAtom.isInventoryDirtyAtom), true);
  } finally {
    store.set(raidAtom.isInventoryDirtyAtom, false);
    queryClient.clear();
    globalThis.fetch = prevFetch;
  }
});

test("useCharacterRoster와 useJournal은 staleTime: Infinity와 refetchOnWindowFocus: false로 라우트 재마운트 및 창 포커스 시 중복 요청을 발생시키지 않는다", async () => {
  const dom = createMinimalDomRoot();
  const prevFetch = globalThis.fetch;
  const store = getDefaultStore();
  store.set(authAtom.selectedUserIdAtom, "user-cache");

  const rosterOpts =
    useCharacterCollectionMod.createCharacterRosterQueryOptions("user-cache");
  const journalOpts = useJournalMod.createJournalQueryOptions("user-cache");
  assert.equal(rosterOpts.staleTime, Infinity);
  assert.equal(rosterOpts.refetchOnWindowFocus, false);
  assert.equal(journalOpts.staleTime, Infinity);
  assert.equal(journalOpts.refetchOnWindowFocus, false);

  const counts = { characters: 0, journal: 0 };
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/user/user-cache/characters") {
      counts.characters += 1;
      return jsonResponse({
        selectedCharacterId: "char-1",
        characters: [{ id: "char-1", displayName: "생존자" }],
      });
    }
    if (url.pathname === "/user/user-cache/journal") {
      counts.journal += 1;
      return jsonResponse({ missions: [], contacts: [], unreadMessages: [] });
    }
    throw new Error(`Unexpected fetch: ${url.pathname}`);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  function RouteView() {
    useCharacterCollectionMod.useCharacterRoster();
    useJournalMod.useJournal();
    return null;
  }

  const root = createRoot(dom.container);
  try {
    // 첫 마운트
    flushSync(() => {
      root.render(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(RouteView, { key: "route-a" }),
        ),
      );
    });
    await flushMicrotasks();
    assert.deepEqual(counts, { characters: 1, journal: 1 });

    // 라우트 전환 시뮬레이션 (언마운트 후 재마운트)
    flushSync(() => {
      root.render(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(RouteView, { key: "route-b" }),
        ),
      );
    });
    await flushMicrotasks();

    // 브라우저 창 포커스 복귀 시뮬레이션
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await flushMicrotasks();

    assert.deepEqual(
      counts,
      { characters: 1, journal: 1 },
      "라우트 재마운트와 창 포커스 복귀 후 중복 요청이 0건이어야 한다",
    );
  } finally {
    await queryClient.cancelQueries();
    flushSync(() => root.unmount());
    queryClient.clear();
    await flushMicrotasks(2);
    globalThis.fetch = prevFetch;
    dom.cleanup();
  }
});

test("생존자 교체(select)와 계정 변경(queryClient.clear) 시 캐시 불일치가 발생하지 않는다", async () => {
  const dom = createMinimalDomRoot();
  const prevFetch = globalThis.fetch;
  const store = getDefaultStore();
  store.set(authAtom.selectedUserIdAtom, "user-switch-1");

  const requestedPaths = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    requestedPaths.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if (url.pathname === "/user/user-switch-1/character") {
      return jsonResponse(makeCharacter("char-a", "user-switch-1"));
    }
    if (url.pathname === "/user/user-switch-1/characters") {
      return jsonResponse({
        selectedCharacterId: "char-a",
        characters: [
          { id: "char-a", displayName: "생존자-A" },
          { id: "char-b", displayName: "생존자-B" },
        ],
      });
    }
    if (url.pathname === "/character/char-b") {
      return jsonResponse(makeCharacter("char-b", "user-switch-1"));
    }
    if (
      url.pathname === "/user/user-switch-1/characters/char-b/select" &&
      init?.method === "POST"
    ) {
      return jsonResponse({ selectedCharacterId: "char-b" });
    }
    if (url.pathname === "/user/user-switch-2/character") {
      return jsonResponse(makeCharacter("char-z", "user-switch-2"));
    }
    if (url.pathname === "/user/user-switch-2/characters") {
      return jsonResponse({
        selectedCharacterId: "char-z",
        characters: [{ id: "char-z", displayName: "생존자-Z" }],
      });
    }
    throw new Error(`Unexpected fetch: ${url.pathname}`);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  let latestCharacter = null;
  let actions = null;

  function SwitchHarness() {
    latestCharacter = useGetCharacterMod.useGetCharacter();
    actions = useCharacterCollectionMod.useCharacterCollectionActions();
    return null;
  }

  const root = createRoot(dom.container);
  try {
    flushSync(() => {
      root.render(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(SwitchHarness),
        ),
      );
    });
    await flushMicrotasks();
    assert.equal(latestCharacter.data?.raw.id, "char-a");

    // 생존자 교체: char-a -> char-b
    await actions.select.mutateAsync("char-b");
    await flushMicrotasks();

    assert.equal(latestCharacter.data?.raw.id, "char-b");
    assert.equal(
      queryClient.getQueryData(
        characterData.selectedCharacterKey("user-switch-1"),
      )?.raw.id,
      "char-b",
    );

    // 계정 변경: queryClient.clear() 후 user-switch-2 진입
    await queryClient.cancelQueries();
    queryClient.clear();
    flushSync(() => {
      store.set(authAtom.selectedUserIdAtom, "user-switch-2");
    });
    await flushMicrotasks();

    assert.equal(latestCharacter.data?.raw.id, "char-z");
    assert.ok(requestedPaths.includes("GET /user/user-switch-2/character"));
    assert.ok(requestedPaths.includes("GET /user/user-switch-2/characters"));
  } finally {
    await queryClient.cancelQueries();
    flushSync(() => root.unmount());
    queryClient.clear();
    await flushMicrotasks(2);
    globalThis.fetch = prevFetch;
    dom.cleanup();
  }
});
