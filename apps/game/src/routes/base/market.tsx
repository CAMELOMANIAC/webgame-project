import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  type ItemKind,
  type MarketAuctionListing,
  type MarketListingStatus,
  type MarketStashEntry,
} from "@webgame/types";
import { useAtomValue } from "jotai";
import { useEffect, useMemo, useRef, useState } from "react";

import choiPortrait from "@/assets/choi-portrait.png";
import { resolveItemImageSrc } from "@/assets/items";
import { selectedUserIdAtom } from "@/atoms/authAtom";
import ItemDetailModal, {
  type InspectedItem,
} from "@/components/itemSlot/ItemDetailModal";
import { BaseScreen } from "@/components/lobby/BaseScreen";
import * as baseStyles from "@/components/lobby/BaseScreen.css";
import {
  marketStashQueryKey,
  useCancelMarketListing,
  useCreateMarketListing,
  useInstantSellMarketItem,
  useMarketAuctions,
  useMarketStash,
  usePlaceMarketBid,
} from "@/utils/hooks/useMarket";
import { useQueryErrorToast } from "@/utils/hooks/useQueryErrorToast";
import { useResultToast } from "@/utils/hooks/useResultToast";
import {
  computeMarketExpiryRefetchDelayMs,
  computeServerClockOffsetMs,
  formatRemainingTime,
} from "@/utils/marketClock";
import {
  formatAuctionItemMeta,
  resolveAuctionTagLabels,
} from "@/utils/marketListing";
import {
  buildListingStatusMap,
  hasSettledListingTransition,
} from "@/utils/marketSettlement";
import { useSharedSecondClock } from "@/utils/sharedClock";

import * as styles from "./market.css";

type MarketTab = "AUCTIONS" | "SELL" | "MY_TRADES";
type FilterableMarketTab = "AUCTIONS" | "SELL";
type CategoryFilter = "ALL" | ItemKind;

interface TabFilterState {
  category: CategoryFilter;
  searchText: string;
}

const DEFAULT_TAB_FILTERS: Record<FilterableMarketTab, TabFilterState> = {
  AUCTIONS: { category: "ALL", searchText: "" },
  SELL: { category: "ALL", searchText: "" },
};

const CATEGORY_FILTERS: { id: CategoryFilter; label: string }[] = [
  { id: "ALL", label: "전체" },
  { id: "EQUIPMENT", label: "장비" },
  { id: "CONSUMABLE", label: "소모품" },
  { id: "MATERIAL", label: "재료" },
];

function AuctionCountdown({
  endsAt,
  serverClockOffsetMs,
}: {
  endsAt: string;
  serverClockOffsetMs: number;
}) {
  const endsAtMs = Date.parse(endsAt);
  const isActive =
    Number.isFinite(endsAtMs) && endsAtMs > Date.now() + serverClockOffsetMs;
  const nowMs = useSharedSecondClock(isActive);

  return <>{formatRemainingTime(endsAt, nowMs + serverClockOffsetMs)}</>;
}

function getBidValidationMessage(
  parsedBid: number,
  minNextBid: number,
  credits: number,
): string | null {
  if (!Number.isFinite(parsedBid) || parsedBid < minNextBid) {
    return `최소 입찰가 ${minNextBid.toLocaleString()} CR`;
  }
  if (credits < parsedBid) {
    return "보유 크레딧 부족";
  }
  return null;
}

function getStatusLabel(listing: MarketAuctionListing): {
  label: string;
  tone: "neutral" | "positive" | "negative";
} {
  if (listing.status === "ACTIVE") {
    if (listing.isHighestBidder) {
      return { label: "최고 입찰중", tone: "positive" };
    }
    if (!listing.isMine) {
      return { label: "상회 입찰됨", tone: "negative" };
    }
    return { label: "진행중", tone: "neutral" };
  }
  if (listing.status === "SOLD") {
    return listing.settledByNpc
      ? { label: "최 사장 매입", tone: "positive" }
      : { label: "낙찰 완료", tone: "positive" };
  }
  if (listing.status === "CANCELLED") {
    return { label: "취소됨", tone: "neutral" };
  }
  return { label: "유찰 반환", tone: "negative" };
}

export const Route = createFileRoute("/base/market")({
  component: MarketScreen,
});

function MarketScreen() {
  const userId = useAtomValue(selectedUserIdAtom);
  const queryClient = useQueryClient();
  const auctionsQuery = useMarketAuctions({ poll: true });
  const stashQuery = useMarketStash();
  useQueryErrorToast(auctionsQuery.error, {
    key: "market-query-error",
    onRetry: () => void auctionsQuery.refetch(),
  });
  useQueryErrorToast(stashQuery.error, {
    key: "market-stash-query-error",
    onRetry: () => void stashQuery.refetch(),
  });
  const createListingMutation = useCreateMarketListing();
  const bidMutation = usePlaceMarketBid();
  const cancelMutation = useCancelMarketListing();
  const instantSellMutation = useInstantSellMarketItem();

  const [tab, setTab] = useState<MarketTab>("AUCTIONS");
  const [tabFilters, setTabFilters] =
    useState<Record<FilterableMarketTab, TabFilterState>>(DEFAULT_TAB_FILTERS);
  const [bidInputs, setBidInputs] = useState<Record<string, string>>({});
  const [sellQtyMap, setSellQtyMap] = useState<Record<string, number>>({});
  const [sellStartBidMap, setSellStartBidMap] = useState<
    Record<string, string>
  >({});
  const [sellCustomBidMap, setSellCustomBidMap] = useState<
    Record<string, boolean>
  >({});
  const [armedInstantSellId, setArmedInstantSellId] = useState<string | null>(
    null,
  );
  const [inspectedItem, setInspectedItem] = useState<InspectedItem | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    tone: "positive" | "negative";
    message: string;
  } | null>(null);
  useResultToast(feedback?.message, () => setFeedback(null), feedback?.tone);

  const credits = auctionsQuery.data?.credits ?? 0;
  const serverTime = auctionsQuery.data?.serverTime;
  const dataUpdatedAt = auctionsQuery.dataUpdatedAt;
  const listings = useMemo(
    () => auctionsQuery.data?.listings ?? [],
    [auctionsQuery.data?.listings],
  );
  const myListings = useMemo(
    () => auctionsQuery.data?.myListings ?? [],
    [auctionsQuery.data?.myListings],
  );
  const stash = useMemo(
    () => stashQuery.data?.stash ?? [],
    [stashQuery.data?.stash],
  );

  // 계정 전환 시 이전 정산 상태 스냅샷 초기화
  const prevMyListingStatusesRef = useRef<Map<
    string,
    MarketListingStatus
  > | null>(null);
  useEffect(() => {
    prevMyListingStatusesRef.current = null;
  }, [userId]);

  // 백그라운드 정산으로 ACTIVE -> SOLD/EXPIRED 전환 감지 시 거래소 창고 쿼리 자동 무효화
  useEffect(() => {
    if (!auctionsQuery.data) {
      return;
    }
    const nextListings = auctionsQuery.data.myListings;
    if (
      hasSettledListingTransition(
        prevMyListingStatusesRef.current,
        nextListings,
      )
    ) {
      void queryClient.invalidateQueries({
        queryKey: marketStashQueryKey(userId),
      });
      void queryClient.invalidateQueries({ queryKey: ["stash", userId] });
    }
    prevMyListingStatusesRef.current = buildListingStatusMap(nextListings);
  }, [auctionsQuery.data, queryClient, userId]);

  const serverClockOffsetMs = useMemo(
    () => computeServerClockOffsetMs(serverTime, dataUpdatedAt),
    [serverTime, dataUpdatedAt],
  );

  const responseKey =
    auctionsQuery.data && dataUpdatedAt > 0
      ? `${dataUpdatedAt}:${serverTime ?? ""}`
      : null;
  const refetchedResponseKeyRef = useRef<string | null>(null);
  const refetchRef = useRef(auctionsQuery.refetch);
  refetchRef.current = auctionsQuery.refetch;

  // 가장 빠른 활성 경매 만료 시점(+500ms)에 맞춰 응답당 최대 1회 자동 갱신
  useEffect(() => {
    if (!responseKey || refetchedResponseKeyRef.current === responseKey) {
      return;
    }

    const delayMs = computeMarketExpiryRefetchDelayMs({
      listings,
      serverTime,
      dataUpdatedAt,
      nowMs: Date.now(),
    });
    if (delayMs === null) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (refetchedResponseKeyRef.current === responseKey) {
        return;
      }
      refetchedResponseKeyRef.current = responseKey;
      void refetchRef.current();
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [responseKey, listings, serverTime, dataUpdatedAt]);

  const auctionFilter = tabFilters.AUCTIONS;
  const sellFilter = tabFilters.SELL;
  const activeFilter = tab === "SELL" ? sellFilter : auctionFilter;

  const auctionNormalizedQuery = auctionFilter.searchText.trim().toLowerCase();
  const sellNormalizedQuery = sellFilter.searchText.trim().toLowerCase();

  const hasAuctionFilter =
    auctionFilter.category !== "ALL" || auctionNormalizedQuery.length > 0;
  const hasSellFilter =
    sellFilter.category !== "ALL" || sellNormalizedQuery.length > 0;

  const filteredListings = useMemo(() => {
    return listings.filter((item) => {
      if (
        auctionFilter.category !== "ALL" &&
        item.itemKind !== auctionFilter.category
      ) {
        return false;
      }
      if (
        auctionNormalizedQuery &&
        !item.name.toLowerCase().includes(auctionNormalizedQuery) &&
        !item.weaponMasterId.toLowerCase().includes(auctionNormalizedQuery)
      ) {
        return false;
      }
      return true;
    });
  }, [listings, auctionFilter.category, auctionNormalizedQuery]);

  const filteredStash = useMemo(() => {
    return stash.filter((item) => {
      if (
        sellFilter.category !== "ALL" &&
        item.itemKind !== sellFilter.category
      ) {
        return false;
      }
      if (
        sellNormalizedQuery &&
        !item.name.toLowerCase().includes(sellNormalizedQuery) &&
        !item.weaponMasterId.toLowerCase().includes(sellNormalizedQuery)
      ) {
        return false;
      }
      return true;
    });
  }, [stash, sellFilter.category, sellNormalizedQuery]);

  const isBusy =
    createListingMutation.isPending ||
    bidMutation.isPending ||
    cancelMutation.isPending ||
    instantSellMutation.isPending;

  const handleTabChange = (nextTab: MarketTab) => {
    setTab(nextTab);
    setArmedInstantSellId(null);
    if (nextTab === "SELL" && tab !== "SELL") {
      void queryClient.invalidateQueries({
        queryKey: marketStashQueryKey(userId),
      });
    }
  };

  const updateActiveFilter = (patch: Partial<TabFilterState>) => {
    if (tab === "MY_TRADES") return;
    setArmedInstantSellId(null);
    setTabFilters((prev) => ({
      ...prev,
      [tab]: {
        ...prev[tab],
        ...patch,
      },
    }));
  };

  const resetTabFilter = (targetTab: FilterableMarketTab) => {
    setArmedInstantSellId(null);
    setTabFilters((prev) => ({
      ...prev,
      [targetTab]: { category: "ALL", searchText: "" },
    }));
  };

  const openListingDetail = (listing: MarketAuctionListing) => {
    setInspectedItem({
      id: listing.id,
      masterId: listing.weaponMasterId,
      name: listing.name,
      iconKey: listing.iconKey,
      weight: listing.weight,
      value: listing.value,
      quantity: listing.quantity,
    });
  };

  const openStashDetail = (item: MarketStashEntry) => {
    setInspectedItem({
      id: item.weaponMasterId,
      masterId: item.weaponMasterId,
      name: item.name,
      iconKey: item.iconKey,
      weight: item.weight,
      value: item.value,
      quantity: item.quantity,
    });
  };

  const getSellQty = (id: string, max: number) => {
    const raw = sellQtyMap[id] ?? 1;
    return Math.max(1, Math.min(raw, Math.max(1, max)));
  };

  const setSellQty = (
    id: string,
    next: number,
    max: number,
    unitAutoBuy: number,
  ) => {
    const clamped = Math.max(1, Math.min(next, Math.max(1, max)));
    setArmedInstantSellId(null);
    setSellQtyMap((prev) => ({ ...prev, [id]: clamped }));
    if (!sellCustomBidMap[id]) {
      setSellStartBidMap((prev) => ({
        ...prev,
        [id]: String(unitAutoBuy * clamped),
      }));
    }
  };

  const handleBid = (listing: MarketAuctionListing) => {
    setFeedback(null);
    const raw = bidInputs[listing.id];
    const amount =
      raw !== undefined ? Number.parseInt(raw, 10) : listing.minNextBid;
    if (!Number.isFinite(amount) || amount < listing.minNextBid) {
      setFeedback({
        tone: "negative",
        message: `최소 입찰가는 ${listing.minNextBid.toLocaleString()} CR입니다.`,
      });
      return;
    }
    if (credits < amount) {
      setFeedback({
        tone: "negative",
        message: `보유 크레딧이 부족합니다. (보유 ${credits.toLocaleString()} CR / 필요 ${amount.toLocaleString()} CR)`,
      });
      return;
    }
    bidMutation.mutate(
      { listingId: listing.id, input: { amount } },
      {
        onSuccess: (res) => {
          setBidInputs((prev) => {
            const next = { ...prev };
            delete next[listing.id];
            return next;
          });
          setFeedback({
            tone: "positive",
            message: `${res.listing.name}에 ${amount.toLocaleString()} CR 입찰 완료`,
          });
        },
      },
    );
  };

  const handleCreateListing = (
    weaponMasterId: string,
    quantity: number,
    startingBid: number,
  ) => {
    setFeedback(null);
    setArmedInstantSellId(null);
    if (!Number.isFinite(startingBid) || startingBid < 1) {
      setFeedback({
        tone: "negative",
        message: "시작가는 1 CR 이상이어야 합니다.",
      });
      return;
    }
    createListingMutation.mutate(
      { weaponMasterId, quantity, startingBid },
      {
        onSuccess: (res) => {
          setSellQtyMap((prev) => ({ ...prev, [weaponMasterId]: 1 }));
          setSellStartBidMap((prev) => {
            const next = { ...prev };
            delete next[weaponMasterId];
            return next;
          });
          setSellCustomBidMap((prev) => {
            const next = { ...prev };
            delete next[weaponMasterId];
            return next;
          });
          setFeedback({
            tone: "positive",
            message: res.npcUndercutSpawned
              ? `${res.listing.name} ×${res.listing.quantity} 경매 등록 완료 (고가 감지: 최 사장 경쟁 매물 출품)`
              : `${res.listing.name} ×${res.listing.quantity} 경매 등록 완료 (시작가 ${res.listing.startingBid.toLocaleString()} CR)`,
          });
        },
      },
    );
  };

  const handleInstantSell = (weaponMasterId: string, quantity: number) => {
    setFeedback(null);
    setArmedInstantSellId(null);
    instantSellMutation.mutate(
      { weaponMasterId, quantity },
      {
        onSuccess: (res) => {
          setSellQtyMap((prev) => ({ ...prev, [weaponMasterId]: 1 }));
          setSellStartBidMap((prev) => {
            const next = { ...prev };
            delete next[weaponMasterId];
            return next;
          });
          setSellCustomBidMap((prev) => {
            const next = { ...prev };
            delete next[weaponMasterId];
            return next;
          });
          setFeedback({
            tone: "positive",
            message: `${res.soldItem.name} ×${res.soldItem.quantity} 즉시 매각 완료 (+${res.soldItem.totalPrice.toLocaleString()} CR)`,
          });
        },
      },
    );
  };

  const handleCancel = (listingId: string) => {
    setFeedback(null);
    cancelMutation.mutate(listingId, {
      onSuccess: () => {
        setFeedback({
          tone: "positive",
          message: "경매가 취소되어 품목이 창고로 반환되었습니다.",
        });
      },
    });
  };

  return (
    <BaseScreen
      title="거래소"
      portraitSrc={choiPortrait}
      headerExtra={
        <span className={baseStyles.headerChip}>
          <span className={baseStyles.headerChipLabel}>보유 크레딧</span>
          {credits.toLocaleString()} CR
        </span>
      }
    >
      <div className={styles.layout}>
        <div className={styles.toolbar}>
          <div className={styles.tabGroup}>
            <button
              type="button"
              className={styles.modeTab({ active: tab === "AUCTIONS" })}
              onClick={() => handleTabChange("AUCTIONS")}
            >
              입찰 ({listings.length})
            </button>
            <button
              type="button"
              className={styles.modeTab({ active: tab === "SELL" })}
              onClick={() => handleTabChange("SELL")}
            >
              매각 ({stash.length})
            </button>
            <button
              type="button"
              className={styles.modeTab({ active: tab === "MY_TRADES" })}
              onClick={() => handleTabChange("MY_TRADES")}
            >
              내 거래 ({myListings.length})
            </button>
          </div>

          {tab !== "MY_TRADES" && (
            <>
              <div className={styles.tabGroup}>
                {CATEGORY_FILTERS.map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    className={styles.filterTab({
                      active: activeFilter.category === filter.id,
                    })}
                    onClick={() => updateActiveFilter({ category: filter.id })}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
              <input
                type="search"
                className={styles.searchInput}
                placeholder="품목명 검색..."
                value={activeFilter.searchText}
                onChange={(event) =>
                  updateActiveFilter({ searchText: event.target.value })
                }
                aria-label="품목명 검색"
              />
            </>
          )}
        </div>

        {(tab === "SELL" ? stashQuery.isLoading : auctionsQuery.isLoading) ? (
          <div className={styles.tableShell}>
            <div className={styles.emptyState}>
              거래소 데이터를 불러오는 중...
            </div>
          </div>
        ) : tab === "AUCTIONS" ? (
          <div className={styles.tableShell}>
            {filteredListings.length === 0 ? (
              listings.length > 0 && hasAuctionFilter ? (
                <div className={styles.emptyState}>
                  <p className={styles.emptyStateText}>
                    조건에 맞는 품목이 없습니다.
                  </p>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => resetTabFilter("AUCTIONS")}
                    aria-label="입찰 필터 초기화"
                  >
                    필터 초기화
                  </button>
                </div>
              ) : (
                <div className={styles.emptyState}>
                  진행 중인 경매가 없습니다.
                </div>
              )
            ) : (
              filteredListings.map((listing) => {
                const imgSrc = resolveItemImageSrc(
                  listing.weaponMasterId,
                  listing.iconKey,
                );
                const bidValue =
                  bidInputs[listing.id] ?? String(listing.minNextBid);
                const parsedBid = Number.parseInt(bidValue, 10);
                const bidValidationMessage = getBidValidationMessage(
                  parsedBid,
                  listing.minNextBid,
                  credits,
                );
                const itemMetaText = formatAuctionItemMeta(listing);
                const tagLabels = resolveAuctionTagLabels(listing.tags);

                return (
                  <div key={listing.id} className={styles.auctionRow}>
                    <div className={styles.rowHeader}>
                      <div className={styles.rowItemGroup}>
                        <button
                          type="button"
                          className={styles.thumbBtn}
                          onClick={() => openListingDetail(listing)}
                          aria-label={`${listing.name} 상세 보기`}
                        >
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={listing.name}
                              className={styles.thumbImg}
                            />
                          ) : (
                            <span className={styles.thumbFallback}>ITEM</span>
                          )}
                        </button>

                        <div className={styles.itemInfo}>
                          <div className={styles.itemTitleRow}>
                            <button
                              type="button"
                              className={styles.itemNameBtn}
                              onClick={() => openListingDetail(listing)}
                              aria-label={`${listing.name} 상세 보기`}
                            >
                              {listing.name}
                            </button>
                            {listing.quantity > 1 && (
                              <span className={styles.qtyPill}>
                                ×{listing.quantity}
                              </span>
                            )}
                          </div>
                          <span className={styles.itemMeta}>
                            {itemMetaText}
                          </span>
                          {tagLabels.length > 0 && (
                            <div
                              className={styles.itemTagRow}
                              data-testid="market-item-tags"
                            >
                              {tagLabels.map((label, idx) => (
                                <span
                                  key={`${listing.id}-tag-${idx}`}
                                  className={styles.itemTagChip}
                                >
                                  {label}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className={styles.rowStatsGroup}>
                        <div className={styles.statCell}>
                          <span className={styles.statSub}>남은 시간</span>
                          <span className={styles.statVal()}>
                            <AuctionCountdown
                              endsAt={listing.endsAt}
                              serverClockOffsetMs={serverClockOffsetMs}
                            />
                          </span>
                        </div>

                        <div className={styles.statCell}>
                          <span className={styles.statSub}>
                            {listing.currentBid !== null
                              ? `현재가 · 입찰 ${listing.bidCount}`
                              : "시작가 · 입찰 0"}
                          </span>
                          <span className={styles.statVal()}>
                            {(
                              listing.currentBid ?? listing.startingBid
                            ).toLocaleString()}{" "}
                            CR
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className={styles.actionCell}>
                      {listing.isMine ? (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={isBusy || listing.bidCount > 0}
                          onClick={() => handleCancel(listing.id)}
                          aria-label={
                            listing.bidCount > 0
                              ? `${listing.name} 입찰 진행중`
                              : `${listing.name} 출품 취소`
                          }
                        >
                          {listing.bidCount > 0 ? "입찰 진행중" : "출품 취소"}
                        </button>
                      ) : listing.isHighestBidder ? (
                        <span className={styles.badge({ tone: "positive" })}>
                          낙찰 대기중
                        </span>
                      ) : (
                        <div className={styles.bidActionGroup}>
                          <div className={styles.bidControlRow}>
                            <input
                              type="number"
                              min={listing.minNextBid}
                              className={styles.numberInput}
                              value={bidValue}
                              onChange={(event) =>
                                setBidInputs((prev) => ({
                                  ...prev,
                                  [listing.id]: event.target.value,
                                }))
                              }
                              aria-label={`${listing.name} 입찰가`}
                            />
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              disabled={isBusy}
                              onClick={() => handleBid(listing)}
                              aria-label={`${listing.name} 입찰`}
                            >
                              입찰
                            </button>
                          </div>
                          {bidValidationMessage && (
                            <span
                              className={styles.validationHint}
                              role="status"
                            >
                              {bidValidationMessage}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : tab === "SELL" ? (
          <div className={styles.tableShell}>
            {filteredStash.length === 0 ? (
              stash.length > 0 && hasSellFilter ? (
                <div className={styles.emptyState}>
                  <p className={styles.emptyStateText}>
                    조건에 맞는 품목이 없습니다.
                  </p>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => resetTabFilter("SELL")}
                    aria-label="매각 필터 초기화"
                  >
                    필터 초기화
                  </button>
                </div>
              ) : (
                <div className={styles.emptyState}>
                  창고에 출품 또는 매각할 품목이 없습니다.
                </div>
              )
            ) : (
              filteredStash.map((item) => {
                const qty = getSellQty(item.weaponMasterId, item.quantity);
                const defaultStartBid = item.npcAutoBuyUnitPrice * qty;
                const startBidStr =
                  sellStartBidMap[item.weaponMasterId] ??
                  String(defaultStartBid);
                const parsedStartBid = Number.parseInt(startBidStr, 10);
                const instantGain = item.instantSellPrice * qty;
                const isArmed = armedInstantSellId === item.weaponMasterId;
                const imgSrc = resolveItemImageSrc(
                  item.weaponMasterId,
                  item.iconKey,
                );

                return (
                  <div key={item.weaponMasterId} className={styles.auctionRow}>
                    <div className={styles.rowHeader}>
                      <div className={styles.rowItemGroup}>
                        <button
                          type="button"
                          className={styles.thumbBtn}
                          onClick={() => openStashDetail(item)}
                          aria-label={`${item.name} 상세 보기`}
                        >
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={item.name}
                              className={styles.thumbImg}
                            />
                          ) : (
                            <span className={styles.thumbFallback}>ITEM</span>
                          )}
                        </button>

                        <div className={styles.itemInfo}>
                          <div className={styles.itemTitleRow}>
                            <button
                              type="button"
                              className={styles.itemNameBtn}
                              onClick={() => openStashDetail(item)}
                              aria-label={`${item.name} 상세 보기`}
                            >
                              {item.name}
                            </button>
                          </div>
                          <span className={styles.itemMeta}>
                            기준가 {item.value} CR · 즉시 매각{" "}
                            {item.instantSellPrice} CR/개
                          </span>
                        </div>
                      </div>

                      <div className={styles.rowStatsGroup}>
                        <div className={styles.statCell}>
                          <span className={styles.statSub}>창고 보유</span>
                          <span className={styles.statVal()}>
                            {item.quantity}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className={styles.actionCell}>
                      <div className={styles.sellStartBidGroup}>
                        <span className={styles.statSub}>시작가</span>
                        <input
                          type="number"
                          min={1}
                          className={styles.numberInput}
                          value={startBidStr}
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            setSellStartBidMap((prev) => ({
                              ...prev,
                              [item.weaponMasterId]: nextValue,
                            }));
                            setSellCustomBidMap((prev) => ({
                              ...prev,
                              [item.weaponMasterId]: true,
                            }));
                          }}
                          aria-label={`${item.name} 경매 시작가`}
                        />
                        <div className={styles.qtyStepper}>
                          <button
                            type="button"
                            className={styles.qtyBtn}
                            disabled={isBusy || qty <= 1}
                            onClick={() =>
                              setSellQty(
                                item.weaponMasterId,
                                qty - 1,
                                item.quantity,
                                item.npcAutoBuyUnitPrice,
                              )
                            }
                            aria-label={`${item.name} 수량 감소`}
                          >
                            -
                          </button>
                          <span className={styles.qtyDisplay}>{qty}</span>
                          <button
                            type="button"
                            className={styles.qtyBtn}
                            disabled={isBusy || qty >= item.quantity}
                            onClick={() =>
                              setSellQty(
                                item.weaponMasterId,
                                qty + 1,
                                item.quantity,
                                item.npcAutoBuyUnitPrice,
                              )
                            }
                            aria-label={`${item.name} 수량 증가`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        disabled={
                          isBusy ||
                          !Number.isFinite(parsedStartBid) ||
                          parsedStartBid < 1
                        }
                        onClick={() =>
                          handleCreateListing(
                            item.weaponMasterId,
                            qty,
                            parsedStartBid,
                          )
                        }
                        aria-label={`${item.name} 경매 등록`}
                      >
                        경매 등록
                      </button>
                      {isArmed ? (
                        <>
                          <button
                            type="button"
                            className={styles.dangerBtn}
                            disabled={isBusy}
                            onClick={() =>
                              handleInstantSell(item.weaponMasterId, qty)
                            }
                            aria-label={`${item.name} ${qty}개 즉시 매각 확인 (+${instantGain.toLocaleString()} CR)`}
                          >
                            매각 확인
                          </button>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={isBusy}
                            onClick={() => setArmedInstantSellId(null)}
                            aria-label={`${item.name} 즉시 매각 취소`}
                          >
                            취소
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={isBusy}
                          onClick={() =>
                            setArmedInstantSellId(item.weaponMasterId)
                          }
                          aria-label={`${item.name} 즉시 매각 준비 (+${instantGain.toLocaleString()} CR)`}
                        >
                          즉시 +{instantGain.toLocaleString()} CR
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className={styles.tableShell}>
            {myListings.length === 0 ? (
              <div className={styles.emptyState}>
                최근 출품하거나 입찰한 거래 내역이 없습니다.
              </div>
            ) : (
              myListings.map((listing) => {
                const statusInfo = getStatusLabel(listing);
                const imgSrc = resolveItemImageSrc(
                  listing.weaponMasterId,
                  listing.iconKey,
                );
                const price = listing.currentBid ?? listing.startingBid;
                const canCancelListing =
                  listing.status === "ACTIVE" &&
                  listing.isMine &&
                  listing.bidCount === 0;
                const isOutbidActive =
                  listing.status === "ACTIVE" &&
                  !listing.isMine &&
                  !listing.isHighestBidder;
                const rebidValue =
                  bidInputs[listing.id] ?? String(listing.minNextBid);
                const parsedRebid = Number.parseInt(rebidValue, 10);
                const rebidValidationMessage = isOutbidActive
                  ? getBidValidationMessage(
                      parsedRebid,
                      listing.minNextBid,
                      credits,
                    )
                  : null;

                return (
                  <div key={listing.id} className={styles.auctionRow}>
                    <div className={styles.rowHeader}>
                      <div className={styles.rowItemGroup}>
                        <button
                          type="button"
                          className={styles.thumbBtn}
                          onClick={() => openListingDetail(listing)}
                          aria-label={`${listing.name} 상세 보기`}
                        >
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={listing.name}
                              className={styles.thumbImg}
                            />
                          ) : (
                            <span className={styles.thumbFallback}>ITEM</span>
                          )}
                        </button>

                        <div className={styles.itemInfo}>
                          <div className={styles.itemTitleRow}>
                            <button
                              type="button"
                              className={styles.itemNameBtn}
                              onClick={() => openListingDetail(listing)}
                              aria-label={`${listing.name} 상세 보기`}
                            >
                              {listing.name}
                            </button>
                            {listing.quantity > 1 && (
                              <span className={styles.qtyPill}>
                                ×{listing.quantity}
                              </span>
                            )}
                            {listing.status === "ACTIVE" && (
                              <span
                                className={styles.badge({
                                  tone: statusInfo.tone,
                                })}
                              >
                                {statusInfo.label}
                              </span>
                            )}
                          </div>
                          <span className={styles.itemMeta}>
                            시작가 {listing.startingBid.toLocaleString()} CR ·
                            입찰 {listing.bidCount}건
                          </span>
                        </div>
                      </div>

                      <div className={styles.rowStatsGroup}>
                        <div className={styles.statCell}>
                          <span className={styles.statSub}>
                            {listing.status === "ACTIVE" ? "남은 시간" : "상태"}
                          </span>
                          <span className={styles.statVal()}>
                            {listing.status === "ACTIVE" ? (
                              <AuctionCountdown
                                endsAt={listing.endsAt}
                                serverClockOffsetMs={serverClockOffsetMs}
                              />
                            ) : (
                              statusInfo.label
                            )}
                          </span>
                        </div>

                        <div className={styles.statCell}>
                          <span className={styles.statSub}>거래가</span>
                          <span
                            className={styles.statVal({
                              tone:
                                listing.status === "SOLD"
                                  ? "positive"
                                  : "default",
                            })}
                          >
                            {price.toLocaleString()} CR
                          </span>
                        </div>
                      </div>
                    </div>

                    {(canCancelListing || isOutbidActive) && (
                      <div className={styles.actionCell}>
                        {canCancelListing && (
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={isBusy}
                            onClick={() => handleCancel(listing.id)}
                            aria-label={`${listing.name} 출품 취소`}
                          >
                            출품 취소
                          </button>
                        )}
                        {isOutbidActive && (
                          <div className={styles.bidActionGroup}>
                            <div className={styles.bidControlRow}>
                              <input
                                type="number"
                                min={listing.minNextBid}
                                className={styles.numberInput}
                                value={rebidValue}
                                onChange={(event) =>
                                  setBidInputs((prev) => ({
                                    ...prev,
                                    [listing.id]: event.target.value,
                                  }))
                                }
                                aria-label={`${listing.name} 재입찰가`}
                              />
                              <button
                                type="button"
                                className={styles.primaryBtn}
                                disabled={isBusy}
                                onClick={() => handleBid(listing)}
                                aria-label={`${listing.name} 재입찰`}
                              >
                                재입찰
                              </button>
                            </div>
                            {rebidValidationMessage && (
                              <span
                                className={styles.validationHint}
                                role="status"
                              >
                                {rebidValidationMessage}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      <ItemDetailModal
        item={inspectedItem}
        onClose={() => setInspectedItem(null)}
      />
    </BaseScreen>
  );
}
