import { type ApiErrorCode, isApiErrorCode } from "@webgame/types";

export const API_ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  // Auth & Access
  AUTH_REQUIRED:
    "계정 세션이 확인되지 않았습니다. 계정을 선택한 뒤 다시 시도하세요.",
  AUTH_ACCOUNT_NOT_FOUND:
    "선택한 계정 정보를 확인할 수 없습니다. 계정을 다시 선택하세요.",
  AUTH_NOT_CONFIGURED:
    "인증 구성이 완료되지 않았습니다. 잠시 후 다시 시도하세요.",
  DEV_ENDPOINT_DISABLED: "현재 환경에서는 해당 기능을 사용할 수 없습니다.",
  FORBIDDEN_RESOURCE: "요청한 대상에 대한 접근 권한이 없습니다.",

  // Validation, HTTP & System
  INVALID_REQUEST:
    "요청 형식이 올바르지 않습니다. 입력 내용을 확인한 뒤 다시 시도하세요.",
  NOT_FOUND: "요청한 정보를 찾을 수 없습니다.",
  CONFLICT:
    "서버 상태가 변경되어 요청을 처리할 수 없습니다. 최신 상태를 확인하세요.",
  METHOD_NOT_ALLOWED: "허용되지 않은 요청 방식입니다.",
  DB_CONNECTION_FAILED:
    "데이터베이스 연결에 실패했습니다. 잠시 후 다시 시도하세요.",
  INTERNAL_ERROR: "서버 처리 중 오류가 발생했습니다. 잠시 후 다시 시도하세요.",

  // Character & Genes
  CHARACTER_NOT_FOUND: "생존자 정보를 찾을 수 없습니다.",
  CHARACTER_VARIANT_NOT_FOUND: "선택한 생존자 유형을 찾을 수 없습니다.",
  CHARACTER_CREATE_FAILED:
    "생존자 등록에 실패했습니다. 잠시 후 다시 시도하세요.",
  CHARACTER_RAID_LOCKED: "탐사 중인 생존자가 있어 요청을 처리할 수 없습니다.",
  GENE_SLOT_INVALID: "유효하지 않은 유전자 슬롯입니다.",
  GENE_AMPOULE_INVALID: "유효하지 않은 유전자 앰플입니다.",
  GENE_REROLL_PENDING: "먼저 진행 중인 유전자 재조합 결과를 확정하세요.",
  GENE_REROLL_NOT_PENDING: "선택 대기 중인 유전자 재조합이 없습니다.",
  GENE_NO_ALTERNATIVES: "추출할 수 있는 대체 유전자가 없습니다.",
  GENE_CANDIDATE_INVALID: "유효한 유전자 후보가 아닙니다.",
  GENE_GRADE_LIMIT_EXCEEDED: "고등급 유전자 장착 제한을 초과합니다.",
  INSUFFICIENT_RESOURCES: "요청에 필요한 자원 또는 수량이 부족합니다.",

  // Inventory, Stash & Consumables
  INVENTORY_WEIGHT_EXCEEDED: "최대 적재 중량을 초과했습니다.",
  INVENTORY_QUANTITY_INVALID: "아이템 수량이 올바르지 않습니다.",
  INVENTORY_QUANTITY_MISMATCH:
    "보유 수량이 일치하지 않습니다. 최신 상태를 확인하세요.",
  INVENTORY_ITEM_NOT_FOUND: "대상 아이템을 찾을 수 없습니다.",
  INVENTORY_SLOT_OCCUPIED: "대상 배낭 슬롯이 이미 사용 중입니다.",
  INVENTORY_NOT_EQUIPPABLE: "소모품은 장비 슬롯에 장착할 수 없습니다.",
  INVENTORY_NOT_CONSUMABLE: "사용할 수 있는 소모품이 아닙니다.",
  INVENTORY_STASH_UNAVAILABLE: "탐사 중에는 거점 창고를 이용할 수 없습니다.",
  INVENTORY_BASE_CONSUMABLE_IN_RAID:
    "탐사 중에는 거점 소모품 사용 요청을 처리할 수 없습니다.",
  INVENTORY_UPDATE_FAILED:
    "장비 및 가방 상태를 갱신하지 못했습니다. 다시 시도하세요.",
  STASH_FETCH_FAILED:
    "보관함 정보를 불러오지 못했습니다. 잠시 후 다시 시도하세요.",

  // Market
  MARKET_LISTING_NOT_FOUND: "경매 매물을 찾을 수 없습니다.",
  MARKET_LISTING_CLOSED: "이미 종료된 경매입니다.",
  MARKET_SELF_BID_FORBIDDEN: "본인이 등록한 경매에는 입찰할 수 없습니다.",
  MARKET_ALREADY_HIGHEST_BIDDER: "이미 현재 최고 입찰자입니다.",
  MARKET_BID_TOO_LOW: "입찰 금액이 최소 입찰 기준보다 낮습니다.",
  MARKET_LISTING_HAS_BIDS: "입찰이 진행된 경매는 취소할 수 없습니다.",
  MARKET_LISTING_CREATE_FAILED:
    "경매 매물 등록에 실패했습니다. 잠시 후 다시 시도하세요.",

  // Raid, Combat, Building & Loot
  RAID_NOT_FOUND: "진행 중인 탐사 세션을 찾을 수 없습니다.",
  RAID_NOT_ACTIVE: "현재 활성 상태인 탐사가 아닙니다.",
  RAID_CONFLICT:
    "탐사 상태가 변경되었습니다. 최신 상태를 동기화했으니 다시 시도하세요.",
  RAID_BATTLE_PENDING: "전투 결과를 먼저 확정해야 합니다.",
  RAID_BATTLE_NOT_FOUND: "전투 결과를 찾을 수 없습니다.",
  RAID_ALREADY_ACTIVE: "이미 탐사가 진행 중이거나 출격 준비 상태가 아닙니다.",
  RAID_MAP_VERSION_UNSUPPORTED:
    "현재 지도 버전과 탐사 세션이 호환되지 않습니다.",
  RAID_INVALID_PATH: "유효하지 않은 이동 경로입니다.",
  RAID_BUILDING_LOCKED: "봉쇄된 건물에는 진입할 수 없습니다.",
  RAID_NOT_EXTRACTION_POINT: "탈출 지점이 아닙니다.",
  RAID_BUILDING_NOT_ENTERED: "현재 건물 내부에 있지 않습니다.",
  RAID_BUILDING_NOT_FOUND: "건물 정보를 찾을 수 없습니다.",
  RAID_BUILDING_ACTION_UNAVAILABLE:
    "현재 건물에서는 해당 행동을 수행할 수 없습니다.",
  RAID_LOOT_NOT_FOUND: "회수할 전리품을 찾을 수 없습니다.",
  RAID_LOOT_FULL: "가방 공간 또는 적재 한도가 부족해 회수할 수 없습니다.",
  RAID_CREATE_FAILED:
    "탐사 세션을 시작하지 못했습니다. 잠시 후 다시 시도하세요.",
  RAID_UPDATE_FAILED:
    "탐사 상태를 저장하지 못했습니다. 잠시 후 다시 시도하세요.",

  // Quests & Dialogue
  QUEST_NOT_FOUND: "임무 정보를 찾을 수 없습니다.",
  QUEST_NOT_AVAILABLE: "현재 진행할 수 없는 임무입니다.",
  QUEST_REPORT_REQUIREMENT_UNMET: "임무 기록을 확보하고 탈출한 뒤 보고하세요.",
  QUEST_DIALOGUE_CONFLICT:
    "임무 대화 상태가 갱신되었습니다. 최신 대화를 확인하세요.",

  // Monsters, Ghosts & Simulation
  MONSTER_NOT_FOUND: "조우할 적대 대상을 찾을 수 없습니다.",
  GHOST_NOT_FOUND: "일치하는 기록 대상을 찾을 수 없습니다.",
  SIMULATION_INVALID_REQUEST: "전투 시뮬레이션 입력 형식이 올바르지 않습니다.",
};

export const HTTP_STATUS_MESSAGES: Record<number, string> = {
  400: "요청 형식이 올바르지 않습니다. 입력 내용을 확인한 뒤 다시 시도하세요.",
  401: "계정 세션이 확인되지 않았습니다. 계정을 선택한 뒤 다시 시도하세요.",
  403: "요청한 대상에 대한 접근 권한이 없습니다.",
  404: "요청한 정보를 찾을 수 없습니다.",
  405: "허용되지 않은 요청 방식입니다.",
  408: "서버 응답 시간이 초과되었습니다. 상태를 확인한 뒤 다시 시도하세요.",
  409: "서버 상태가 변경되어 요청을 처리할 수 없습니다. 최신 상태를 확인하세요.",
  500: "서버 처리 중 오류가 발생했습니다. 잠시 후 다시 시도하세요.",
  502: "서버와 연결이 원활하지 않습니다. 잠시 후 다시 시도하세요.",
  503: "서버가 일시적으로 요청을 처리할 수 없습니다. 잠시 후 다시 시도하세요.",
  504: "서버 응답이 지연되고 있습니다. 잠시 후 다시 시도하세요.",
};

export const SESSION_REQUIRED_MESSAGE = API_ERROR_MESSAGES.AUTH_REQUIRED;

export class ApiError extends Error {
  readonly status: number;
  readonly code?: ApiErrorCode;
  constructor(message: string, status: number, code?: ApiErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function resolveApiErrorMessage(
  code: unknown,
  status: number,
  fallbackMessage = "서버 요청을 처리하지 못했습니다.",
): { message: string; code?: ApiErrorCode } {
  if (isApiErrorCode(code)) {
    return { message: API_ERROR_MESSAGES[code], code };
  }
  const statusMessage = HTTP_STATUS_MESSAGES[status];
  if (statusMessage) {
    return { message: statusMessage };
  }
  return { message: fallbackMessage };
}

export async function readApiResponse<T>(
  response: Response,
  fallbackMessage = "서버 요청을 처리하지 못했습니다.",
): Promise<T> {
  if (!response.ok) {
    const data: { code?: unknown; error?: unknown } = await response
      .json()
      .catch(() => ({}));
    const resolved = resolveApiErrorMessage(
      data.code,
      response.status,
      fallbackMessage,
    );
    throw new ApiError(resolved.message, response.status, resolved.code);
  }
  return response.json();
}

export function getLocalizedErrorMessage(
  error: unknown,
  fallback = "네트워크 상태를 확인한 뒤 다시 불러오세요.",
): string {
  if (error instanceof ApiError && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

const RAID_RESYNC_ERROR_CODES = new Set<ApiErrorCode>([
  "RAID_CONFLICT",
  "INVENTORY_ITEM_NOT_FOUND",
  "INVENTORY_QUANTITY_MISMATCH",
  "RAID_LOOT_NOT_FOUND",
]);

export function shouldResyncCharacterOnRaidError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 409 || error.status === 408) return true;
  return error.code !== undefined && RAID_RESYNC_ERROR_CODES.has(error.code);
}

export interface RequestTimeoutOptions {
  timeoutMs?: number;
  timeoutMessage?: string;
  networkErrorMessage?: string;
  fallbackMessage?: string;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 15000;
export const DEFAULT_REQUEST_TIMEOUT_MESSAGE =
  "서버 응답 시간이 초과되었습니다. 상태를 확인한 뒤 다시 시도하세요.";
export const DEFAULT_REQUEST_NETWORK_ERROR_MESSAGE =
  "서버에 연결할 수 없습니다. 네트워크 상태를 확인한 뒤 다시 시도하세요.";

export async function requestJsonWithTimeout<T>(
  perform: (signal: AbortSignal) => Promise<Response>,
  timeoutOrOptions: number | RequestTimeoutOptions = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<T> {
  const options: RequestTimeoutOptions =
    typeof timeoutOrOptions === "number"
      ? { timeoutMs: timeoutOrOptions }
      : timeoutOrOptions;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const timeoutMessage =
    options.timeoutMessage ?? DEFAULT_REQUEST_TIMEOUT_MESSAGE;
  const networkErrorMessage =
    options.networkErrorMessage ?? DEFAULT_REQUEST_NETWORK_ERROR_MESSAGE;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await readApiResponse<T>(
      await perform(controller.signal),
      options.fallbackMessage,
    );
  } catch (error) {
    if (controller.signal.aborted) throw new ApiError(timeoutMessage, 408);
    if (error instanceof TypeError) throw new ApiError(networkErrorMessage, 0);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
