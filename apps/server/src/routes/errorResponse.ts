import type { ApiErrorCode, ApiErrorPayload } from "@webgame/types";
import type { FastifyReply } from "fastify";

export function createApiErrorPayload(
  code: ApiErrorCode,
  error: string,
  details?: unknown,
): ApiErrorPayload {
  return details !== undefined ? { code, error, details } : { code, error };
}

export function sendApiError(
  reply: FastifyReply,
  statusCode: number,
  code: ApiErrorCode,
  error: string,
  details?: unknown,
) {
  return reply
    .status(statusCode)
    .send(createApiErrorPayload(code, error, details));
}

export function inferApiErrorCode(
  statusCode: number,
  message: string,
): ApiErrorCode {
  const normalized = message.trim();

  // Auth & Ownership
  if (
    normalized.includes("X-Dev-User-Id") ||
    normalized === "Select a development account" ||
    normalized === "User header required"
  ) {
    return "AUTH_REQUIRED";
  }
  if (normalized === "Development account not found") {
    return "AUTH_ACCOUNT_NOT_FOUND";
  }
  if (
    normalized.includes("does not own") ||
    normalized.includes("does not belong") ||
    normalized === "Snapshot owner mismatch" ||
    normalized.includes("본인이 등록한 경매만")
  ) {
    return "FORBIDDEN_RESOURCE";
  }

  // Characters & Genes
  if (normalized === "Character not found") {
    return "CHARACTER_NOT_FOUND";
  }
  if (normalized === "Character variant not found") {
    return "CHARACTER_VARIANT_NOT_FOUND";
  }
  if (normalized === "Failed to create character") {
    return "CHARACTER_CREATE_FAILED";
  }
  if (normalized.includes("유효하지 않은 유전자 슬롯")) {
    return "GENE_SLOT_INVALID";
  }
  if (normalized.includes("유효하지 않은 유전자 앰플")) {
    return "GENE_AMPOULE_INVALID";
  }
  if (normalized.includes("대기 중인 유전자 재조합")) {
    return normalized.includes("없습니다")
      ? "GENE_REROLL_NOT_PENDING"
      : "GENE_REROLL_PENDING";
  }
  if (normalized.includes("대체 유전자가 없습니다")) {
    return "GENE_NO_ALTERNATIVES";
  }
  if (normalized.includes("유전자 후보가 아닙니다")) {
    return "GENE_CANDIDATE_INVALID";
  }
  if (normalized.includes("고등급 유전자 장착 제한")) {
    return "GENE_GRADE_LIMIT_EXCEEDED";
  }

  // Market
  if (normalized.includes("경매 매물을 찾을 수 없습니다")) {
    return "MARKET_LISTING_NOT_FOUND";
  }
  if (
    normalized.includes("이미 마감된 경매") ||
    normalized.includes("이미 종료된 경매")
  ) {
    return "MARKET_LISTING_CLOSED";
  }
  if (normalized.includes("본인이 등록한 경매에는 입찰")) {
    return "MARKET_SELF_BID_FORBIDDEN";
  }
  if (normalized.includes("이미 현재 최고 입찰자")) {
    return "MARKET_ALREADY_HIGHEST_BIDDER";
  }
  if (normalized.includes("입찰가")) {
    return "MARKET_BID_TOO_LOW";
  }
  if (normalized.includes("입찰이 진행된 경매는 취소")) {
    return "MARKET_LISTING_HAS_BIDS";
  }
  if (
    normalized.includes("경매 매물 등록에 실패") ||
    normalized.includes("등록된 경매 정보를 불러오지")
  ) {
    return "MARKET_LISTING_CREATE_FAILED";
  }

  // Raid, Combat, Building & Loot
  if (normalized.includes("전투 결과를 먼저 확정해야")) {
    return "RAID_BATTLE_PENDING";
  }
  if (normalized.includes("전투 결과를 찾을 수 없습니다")) {
    return "RAID_BATTLE_NOT_FOUND";
  }
  if (normalized === "Raid not found") {
    return "RAID_NOT_FOUND";
  }
  if (normalized === "Raid is not active") {
    return "RAID_NOT_ACTIVE";
  }
  if (
    normalized === "Another character is already in a raid" ||
    normalized === "Character is not ready to start a raid" ||
    normalized.includes("탐사 중인 생존자")
  ) {
    return "RAID_ALREADY_ACTIVE";
  }
  if (normalized === "Raid map version is not supported") {
    return "RAID_MAP_VERSION_UNSUPPORTED";
  }
  if (
    normalized === "Invalid path payload" ||
    normalized === "Path must start at the current node" ||
    normalized === "Path contains disconnected nodes" ||
    normalized.includes("진입 지점")
  ) {
    return "RAID_INVALID_PATH";
  }
  if (normalized.includes("봉쇄된 건물")) {
    return "RAID_BUILDING_LOCKED";
  }
  if (normalized === "This node is not an extraction point") {
    return "RAID_NOT_EXTRACTION_POINT";
  }
  if (normalized.includes("건물 내부에 있지 않습니다")) {
    return "RAID_BUILDING_NOT_ENTERED";
  }
  if (normalized.includes("건물 정보를 찾을 수 없습니다")) {
    return "RAID_BUILDING_NOT_FOUND";
  }
  if (
    normalized.includes("수색") ||
    normalized.includes("건물 내부 상황") ||
    normalized.includes("이벤트를 완료") ||
    normalized.includes("선택지 실행 조건") ||
    normalized.includes("조합 설비") ||
    normalized.includes("기반 장비가 없습니다") ||
    normalized.includes("조합할 수 없")
  ) {
    return "RAID_BUILDING_ACTION_UNAVAILABLE";
  }
  if (normalized.includes("전리품")) {
    return statusCode === 404
      ? "RAID_LOOT_NOT_FOUND"
      : statusCode === 400
        ? "INVALID_REQUEST"
        : "RAID_LOOT_FULL";
  }
  if (normalized === "Failed to create raid session") {
    return "RAID_CREATE_FAILED";
  }
  if (normalized === "Failed to update raid session") {
    return "RAID_UPDATE_FAILED";
  }
  if (
    normalized.includes("탐사 상태가 변경") ||
    normalized.includes("Request id was already used")
  ) {
    return "RAID_CONFLICT";
  }

  // Inventory & Consumables
  if (normalized === "Maximum carrying weight exceeded") {
    return "INVENTORY_WEIGHT_EXCEEDED";
  }
  if (
    normalized === "Invalid item quantity" ||
    normalized === "Invalid stash quantity"
  ) {
    return "INVENTORY_QUANTITY_INVALID";
  }
  if (normalized === "Item quantities must be preserved") {
    return "INVENTORY_QUANTITY_MISMATCH";
  }
  if (normalized === "Consumable items cannot be equipped") {
    return "INVENTORY_NOT_EQUIPPABLE";
  }
  if (normalized === "Item is not consumable") {
    return "INVENTORY_NOT_CONSUMABLE";
  }
  if (normalized === "Stash is unavailable during a raid") {
    return "INVENTORY_STASH_UNAVAILABLE";
  }
  if (normalized === "Cannot use base consumable endpoint while raiding") {
    return "INVENTORY_BASE_CONSUMABLE_IN_RAID";
  }
  if (normalized === "Backpack slot already occupied") {
    return "INVENTORY_SLOT_OCCUPIED";
  }
  if (
    normalized.includes("Item not found") ||
    normalized === "Item not in inventory" ||
    normalized.includes("아이템 정보를 찾을 수 없습니다") ||
    normalized.includes("슬롯에 아이템이 없습니다")
  ) {
    return "INVENTORY_ITEM_NOT_FOUND";
  }
  if (
    normalized.includes("Insufficient") ||
    normalized.includes("부족합니다")
  ) {
    return "INSUFFICIENT_RESOURCES";
  }

  // Quests
  if (normalized === "Unknown mission") {
    return "QUEST_NOT_FOUND";
  }
  if (
    normalized === "Previous mission must be completed first" ||
    normalized === "Mission is not available yet" ||
    normalized === "Mission progress unavailable"
  ) {
    return "QUEST_NOT_AVAILABLE";
  }
  if (normalized === "Recover the record and extract before reporting") {
    return "QUEST_REPORT_REQUIREMENT_UNMET";
  }

  // Fallback by HTTP status code
  switch (statusCode) {
    case 400:
      return "INVALID_REQUEST";
    case 401:
      return "AUTH_REQUIRED";
    case 403:
      return "FORBIDDEN_RESOURCE";
    case 404:
      return "NOT_FOUND";
    case 405:
      return "METHOD_NOT_ALLOWED";
    case 409:
      return "CONFLICT";
    default:
      return "INTERNAL_ERROR";
  }
}
