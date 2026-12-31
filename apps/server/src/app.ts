import type { IncomingMessage, ServerResponse } from "node:http";
import cors from "@fastify/cors";
import Fastify, { type FastifyServerOptions } from "fastify";
import { closeDb, type Database, db as defaultDatabase } from "./db";
import { registerDevelopmentIdentity } from "./auth";
import { registerGameRoutes } from "./routes/game";
import { registerGhostRoutes } from "./routes/ghosts";
import { registerCharacterRoutes } from "./routes/characters";
import { registerGeneRoutes } from "./routes/genes";
import { registerInventoryRoutes } from "./routes/inventory";
import { registerMarketRoutes } from "./routes/market";
import { registerRaidRoutes } from "./routes/raid";
import {
  runMarketMaintenance,
  shutdownNpcBaseSupplyReplenish,
} from "./services/market";
import { expireRaidBattles } from "./services/raid";
import { registerQuestRoutes } from "./routes/quests";
import { registerSimulationRoutes } from "./routes/simulation";

const DEFAULT_DEV_CORS_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
] as const;

function normalizeOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin === "null" ? null : parsed.origin;
  } catch {
    return null;
  }
}

function parseCorsOrigins(origins: string | readonly string[]): Set<string> {
  const rawEntries = typeof origins === "string" ? origins.split(",") : origins;
  const normalized = new Set<string>();
  for (const entry of rawEntries) {
    const origin = normalizeOrigin(entry);
    if (origin) {
      normalized.add(origin);
    }
  }
  return normalized;
}

function resolveAllowedCorsOrigins(
  corsOrigins?: string | readonly string[],
): Set<string> {
  if (corsOrigins !== undefined) {
    return parseCorsOrigins(corsOrigins);
  }
  const envOrigins = process.env.CORS_ALLOWED_ORIGINS;
  if (envOrigins !== undefined && envOrigins.trim() !== "") {
    return parseCorsOrigins(envOrigins);
  }
  if (process.env.NODE_ENV === "production") {
    return new Set<string>();
  }
  return parseCorsOrigins(DEFAULT_DEV_CORS_ORIGINS);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const DNS_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i;
const WILDCARD_PREFIX_PATTERN = /^[a-z0-9][a-z0-9-]*$/i;
const WILDCARD_SUFFIX_PATTERN = /^[a-z0-9-]*[a-z0-9]$/i;

function parseCorsOriginPattern(value: string): RegExp | null {
  const trimmed = value.trim().replace(/\/$/, "");
  if (!trimmed.startsWith("https://")) {
    return null;
  }
  const host = trimmed.slice("https://".length);
  if (!host || /[/?#@:\s]/.test(host)) {
    return null;
  }
  const labels = host.split(".");
  if (labels.length < 3) {
    return null;
  }
  const fixedLabels = labels.slice(1);
  if (
    fixedLabels.some(
      (label) => label.includes("*") || !DNS_LABEL_PATTERN.test(label),
    )
  ) {
    return null;
  }
  const firstLabelParts = labels[0]!.split("*");
  if (firstLabelParts.length !== 2) {
    return null;
  }
  const [prefix, suffix] = firstLabelParts as [string, string];
  if (!prefix || !WILDCARD_PREFIX_PATTERN.test(prefix)) {
    return null;
  }
  if (suffix && !WILDCARD_SUFFIX_PATTERN.test(suffix)) {
    return null;
  }
  const escapedFixedLabels = fixedLabels
    .map((label) => escapeRegExp(label.toLowerCase()))
    .join("\\.");
  return new RegExp(
    `^${escapeRegExp(prefix.toLowerCase())}[a-z0-9-]+${escapeRegExp(suffix.toLowerCase())}\\.${escapedFixedLabels}$`,
  );
}

function parseCorsOriginPatterns(
  patterns: string | readonly string[],
): RegExp[] {
  const rawEntries =
    typeof patterns === "string" ? patterns.split(",") : patterns;
  const compiled: RegExp[] = [];
  for (const entry of rawEntries) {
    const pattern = parseCorsOriginPattern(entry);
    if (pattern) {
      compiled.push(pattern);
    }
  }
  return compiled;
}

function resolveAllowedCorsOriginPatterns(
  corsOriginPatterns?: string | readonly string[],
  hasExplicitCorsOrigins = false,
): RegExp[] {
  if (corsOriginPatterns !== undefined) {
    return parseCorsOriginPatterns(corsOriginPatterns);
  }
  if (hasExplicitCorsOrigins) {
    return [];
  }
  const envPatterns = process.env.CORS_ALLOWED_ORIGIN_PATTERNS;
  if (envPatterns !== undefined && envPatterns.trim() !== "") {
    return parseCorsOriginPatterns(envPatterns);
  }
  return [];
}

function isOriginAllowedByPatterns(
  normalizedOrigin: string,
  patterns: readonly RegExp[],
): boolean {
  if (patterns.length === 0) {
    return false;
  }
  try {
    const parsed = new URL(normalizedOrigin);
    if (parsed.protocol !== "https:" || parsed.port !== "") {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return patterns.some((pattern) => pattern.test(hostname));
  } catch {
    return false;
  }
}

interface AppOptions {
  database?: Database;
  logger?: FastifyServerOptions["logger"];
  developmentAuth?: boolean;
  corsOrigins?: string | readonly string[];
  corsOriginPatterns?: string | readonly string[];
  internalCronSecret?: string;
  raidExpiryIntervalMs?: number;
  marketMaintenanceIntervalMs?: number;
  expireRaidBattlesFn?: (database: Database) => Promise<void>;
  runMarketMaintenanceFn?: (
    database: Database,
  ) => Promise<{ settledCount: number; replenishedCount: number }>;
}

const DEFAULT_RAID_EXPIRY_INTERVAL_MS = 1_000;
const DEFAULT_MARKET_MAINTENANCE_INTERVAL_MS = 5_000;

export function buildApp({
  database = defaultDatabase,
  logger = true,
  developmentAuth = true,
  corsOrigins,
  corsOriginPatterns,
  internalCronSecret,
  raidExpiryIntervalMs = DEFAULT_RAID_EXPIRY_INTERVAL_MS,
  marketMaintenanceIntervalMs = DEFAULT_MARKET_MAINTENANCE_INTERVAL_MS,
  expireRaidBattlesFn = expireRaidBattles,
  runMarketMaintenanceFn = runMarketMaintenance,
}: AppOptions = {}) {
  const fastify = Fastify({ logger });
  const allowedOrigins = resolveAllowedCorsOrigins(corsOrigins);
  const allowedOriginPatterns = resolveAllowedCorsOriginPatterns(
    corsOriginPatterns,
    corsOrigins !== undefined,
  );
  const allowedHeaders = developmentAuth
    ? ["Content-Type", "Authorization", "X-Dev-User-Id"]
    : ["Content-Type", "Authorization"];

  fastify.register(cors, {
    origin: (origin, cb) => {
      if (!origin) {
        cb(null, true);
        return;
      }
      const normalized = normalizeOrigin(origin);
      if (
        normalized &&
        (allowedOrigins.has(normalized) ||
          isOriginAllowedByPatterns(normalized, allowedOriginPatterns))
      ) {
        cb(null, normalized);
        return;
      }
      cb(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders,
    credentials: false,
  });

  // TODO: 운영 인증 구현 후 NODE_ENV !== "production" 조건을 복원한다.
  registerDevelopmentIdentity(fastify, database, developmentAuth);
  registerSimulationRoutes(fastify);
  registerGameRoutes(fastify, database);
  registerGhostRoutes(fastify, database);
  registerCharacterRoutes(fastify, database);
  registerGeneRoutes(fastify, database);
  registerInventoryRoutes(fastify, database);
  registerMarketRoutes(fastify, database, { internalCronSecret });
  registerRaidRoutes(fastify, database);
  registerQuestRoutes(fastify, database);
  fastify.get("/health", async () => ({ status: "ok" }));
  let raidExpiryTimer: ReturnType<typeof setInterval> | undefined;
  let marketMaintenanceTimer: ReturnType<typeof setInterval> | undefined;
  let raidExpiryCheck: Promise<void> | undefined;
  let marketMaintenanceCheck: Promise<void> | undefined;
  fastify.addHook("onListen", async () => {
    raidExpiryTimer = setInterval(() => {
      if (raidExpiryCheck) return;
      raidExpiryCheck = expireRaidBattlesFn(database)
        .then(() => undefined)
        .catch((error: unknown) => fastify.log.error(error))
        .finally(() => {
          raidExpiryCheck = undefined;
        });
    }, raidExpiryIntervalMs);
    raidExpiryTimer.unref();

    marketMaintenanceTimer = setInterval(() => {
      if (marketMaintenanceCheck) return;
      marketMaintenanceCheck = runMarketMaintenanceFn(database)
        .then(() => undefined)
        .catch((error: unknown) => fastify.log.error(error))
        .finally(() => {
          marketMaintenanceCheck = undefined;
        });
    }, marketMaintenanceIntervalMs);
    marketMaintenanceTimer.unref();
  });
  fastify.addHook("onClose", async () => {
    clearInterval(raidExpiryTimer);
    clearInterval(marketMaintenanceTimer);
    await Promise.allSettled([
      raidExpiryCheck,
      marketMaintenanceCheck,
      shutdownNpcBaseSupplyReplenish(database),
    ]);
    await closeDb(database);
  });

  return fastify;
}

let cachedApp: ReturnType<typeof buildApp> | undefined;

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  const app = (cachedApp ??= buildApp());
  await app.ready();
  await new Promise<void>((resolve) => {
    const done = () => {
      res.off("finish", done);
      res.off("close", done);
      resolve();
    };
    res.once("finish", done);
    res.once("close", done);
    app.server.emit("request", req, res);
  });
}
