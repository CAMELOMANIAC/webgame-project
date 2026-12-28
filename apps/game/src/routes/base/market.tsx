import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  type MarketAuctionListing,
  type MarketListingStatus,
  type MarketStashEntry,
} from "@webgame/types";
import { useAtomValue } from "jotai";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { RiCloseLine, RiSearchLine } from "react-icons/ri";

import choiPortrait from "@/assets/choi-portrait.png";
import { resolveItemImageSrc } from "@/assets/items";
import { selectedUserIdAtom } from "@/atoms/authAtom";
import { type InspectedItem } from "@/components/itemSlot/ItemDetailModal";
import { BaseScreen } from "@/components/lobby/BaseScreen";
import * as baseStyles from "@/components/lobby/BaseScreen.css";
import MarketActionSheet, {
  AuctionCountdown,
  type MarketActionSheetPayload,
} from "@/components/lobby/MarketActionSheet";
import {
  marketStashQueryKey,
  useBulkInstantSellMarketItems,
  useBuyoutMarketListing,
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
} from "@/utils/marketClock";
import {
  type AuctionSortMode,
  formatAuctionItemMeta,
  type MarketCategoryFilter,
  type MarketTab,
  resolveAuctionTagLabels,
  resolveListingUnitPrice,
  sortMarketListings,
  validateMarketSearch,
} from "@/utils/marketListing";
import {
  buildListingOutbidMap,
  buildListingStatusMap,
  findNewlyOutbidListings,
  hasSettledListingTransition,
} from "@/utils/marketSettlement";

import * as styles from "./market.css";

const LazyItemDetailModal = lazy(
  () => import("@/components/itemSlot/ItemDetailModal"),
);

type FilterableMarketTab = "AUCTIONS" | "SELL";
type CategoryFilter = MarketCategoryFilter;

type MarketActionSheetTarget =
  | { kind: "BID"; listingId: string; isRebid: boolean }
  | { kind: "SELL"; weaponMasterId: string };

interface TabFilterState {
  category: CategoryFilter;
  searchText: string;
}

const CATEGORY_FILTERS: { id: CategoryFilter; label: string }[] = [
  { id: "ALL", label: "전체" },
  { id: "EQUIPMENT", label: "장비" },
  { id: "CONSUMABLE", label: "소모품" },
  { id: "MATERIAL", label: "재료" },
];

const SORT_OPTIONS: { id: AuctionSortMode; label: string }[] = [
  { id: "UNIT_PRICE_ASC", label: "단가 낮은순" },
  { id: "TOTAL_PRICE_ASC", label: "총액 낮은순" },
  { id: "ENDS_AT_ASC", label: "마감 임박순" },
];
function getStatusLabel(listing: MarketAuctionListing): {
  label: string;
  tone: "neutral" | "positive" | "negative";
} {
  if (listing.status === "ACTIVE") {
    if (listing.isHighestBidder) {
      return { label: "최고 입찰중", tone: "positive" };
    }
    if (listing.wasOutbid) {
      return { label: "상회 입찰됨", tone: "negative" };
    }
    return { label: "진행중", tone: "neutral" };
  }
  if (listing.status === "SOLD") {
    if (listing.wasOutbid) {
      return { label: "상회 입찰됨", tone: "negative" };
    }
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
  validateSearch: validateMarketSearch,
  component: MarketScreen,
});

function MarketScreen() {
  const search = Route.useSearch();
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
  const buyoutMutation = useBuyoutMarketListing();
  const cancelMutation = useCancelMarketListing();
  const instantSellMutation = useInstantSellMarketItem();
  const bulkInstantSellMutation = useBulkInstantSellMarketItems();

  const [tab, setTab] = useState<MarketTab>(search.tab ?? "AUCTIONS");
  const [sortMode, setSortMode] = useState<AuctionSortMode>("UNIT_PRICE_ASC");
  const [tabFilters, setTabFilters] = useState<
    Record<FilterableMarketTab, TabFilterState>
  >(() => ({
    AUCTIONS: {
      category: search.category ?? "ALL",
      searchText: search.q ?? "",
    },
    SELL: {
      category: search.tab === "SELL" ? (search.category ?? "ALL") : "ALL",
      searchText: search.tab === "SELL" ? (search.q ?? "") : "",
    },
  }));
  const [isSearchOpen, setIsSearchOpen] = useState(() => Boolean(search.q));
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [sheetTarget, setSheetTarget] =
    useState<MarketActionSheetTarget | null>(null);
  const [selectedBulkIds, setSelectedBulkIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [armedBulkSell, setArmedBulkSell] = useState(false);
  const [inspectedItem, setInspectedItem] = useState<InspectedItem | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    tone: "positive" | "negative";
    message: string;
  } | null>(null);
  useResultToast(feedback?.message, () => setFeedback(null), feedback?.tone);

  // 연동 검색 파라미터 변경 시 탭·검색어·카테고리 동기화
  useEffect(() => {
    if (
      search.q === undefined &&
      search.category === undefined &&
      search.tab === undefined
    ) {
      return;
    }
    const targetTab = search.tab ?? "AUCTIONS";
    setTab(targetTab);
    if (targetTab !== "MY_TRADES") {
      setTabFilters((prev) => ({
        ...prev,
        [targetTab]: {
          category: search.category ?? "ALL",
          searchText: search.q ?? "",
        },
      }));
      if (search.q) {
        setIsSearchOpen(true);
      }
    }
  }, [search.q, search.category, search.tab]);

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

  // 검색 토글 활성화 시 검색 입력에 자동 포커스
  useEffect(() => {
    if (isSearchOpen) {
      searchInputRef.current?.focus();
    }
  }, [isSearchOpen]);

  // 계정 전환 시 이전 정산·상회 입찰 스냅샷 및 열린 시트 초기화
  const prevMyListingStatusesRef = useRef<Map<
    string,
    MarketListingStatus
  > | null>(null);
  const prevOutbidMapRef = useRef<Map<string, boolean> | null>(null);
  useEffect(() => {
    prevMyListingStatusesRef.current = null;
    prevOutbidMapRef.current = null;
    setSheetTarget(null);
    setSelectedBulkIds(new Set());
    setArmedBulkSell(false);
  }, [userId]);

  // 백그라운드 정산으로 ACTIVE -> SOLD/EXPIRED 전환 감지 시 거래소 창고 쿼리 자동 무효화 + 상회 입찰 토스트 알림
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
    const newlyOutbid = findNewlyOutbidListings(
      prevOutbidMapRef.current,
      nextListings,
    );
    if (newlyOutbid.length === 1) {
      setFeedback({
        tone: "negative",
        message: `${newlyOutbid[0]!.name} 매물에서 상회 입찰이 발생하여 입찰금이 환불되었습니다.`,
      });
    } else if (newlyOutbid.length > 1) {
      setFeedback({
        tone: "negative",
        message: `${newlyOutbid[0]!.name} 외 ${newlyOutbid.length - 1}건에서 상회 입찰이 발생했습니다.`,
      });
    }
    prevMyListingStatusesRef.current = buildListingStatusMap(nextListings);
    prevOutbidMapRef.current = buildListingOutbidMap(nextListings);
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

  // 폴링으로 갱신되는 최신 매물/창고 데이터를 시트에 실시간 동기화
  const activeSheetPayload = useMemo<MarketActionSheetPayload | null>(() => {
    if (!sheetTarget) return null;
    if (sheetTarget.kind === "BID") {
      const liveListing =
        listings.find((item) => item.id === sheetTarget.listingId) ??
        myListings.find((item) => item.id === sheetTarget.listingId);
      if (!liveListing || liveListing.status !== "ACTIVE") {
        return null;
      }
      return {
        kind: "BID",
        listing: liveListing,
        isRebid: sheetTarget.isRebid,
      };
    }
    const liveStashItem = stash.find(
      (item) => item.weaponMasterId === sheetTarget.weaponMasterId,
    );
    if (!liveStashItem || liveStashItem.quantity <= 0) {
      return null;
    }
    return {
      kind: "SELL",
      item: liveStashItem,
    };
  }, [sheetTarget, listings, myListings, stash]);

  // 폴링 갱신으로 매물이 종료되었거나 창고 수량이 0이 되면 열린 시트 자동 정리
  useEffect(() => {
    if (sheetTarget && !activeSheetPayload) {
      setSheetTarget(null);
    }
  }, [sheetTarget, activeSheetPayload]);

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
    const filtered = listings.filter((item) => {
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
    return sortMarketListings(filtered, sortMode);
  }, [listings, auctionFilter.category, auctionNormalizedQuery, sortMode]);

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

  const activeOutbidCount = useMemo(
    () =>
      myListings.filter(
        (listing) => listing.status === "ACTIVE" && listing.wasOutbid,
      ).length,
    [myListings],
  );

  const isBusy =
    createListingMutation.isPending ||
    bidMutation.isPending ||
    buyoutMutation.isPending ||
    cancelMutation.isPending ||
    instantSellMutation.isPending ||
    bulkInstantSellMutation.isPending;

  const handleTabChange = (nextTab: MarketTab) => {
    setTab(nextTab);
    setIsSearchOpen(false);
    setArmedBulkSell(false);
    if (nextTab === "SELL" && tab !== "SELL") {
      void queryClient.invalidateQueries({
        queryKey: marketStashQueryKey(userId),
      });
    }
  };

  const updateActiveFilter = (patch: Partial<TabFilterState>) => {
    if (tab === "MY_TRADES") return;
    setTabFilters((prev) => ({
      ...prev,
      [tab]: {
        ...prev[tab],
        ...patch,
      },
    }));
  };

  const resetTabFilter = (targetTab: FilterableMarketTab) => {
    setIsSearchOpen(false);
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

  const handleBid = (listing: MarketAuctionListing, amount: number) => {
    setFeedback(null);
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
          setSheetTarget(null);
          setFeedback({
            tone: "positive",
            message: `${res.listing.name}에 ${amount.toLocaleString()} CR 입찰 완료`,
          });
        },
      },
    );
  };

  const handleBuyout = (listing: MarketAuctionListing) => {
    if (listing.buyoutPrice === null) return;
    setFeedback(null);
    if (credits < listing.buyoutPrice) {
      setFeedback({
        tone: "negative",
        message: `보유 크레딧이 부족합니다. (보유 ${credits.toLocaleString()} CR / 필요 ${listing.buyoutPrice.toLocaleString()} CR)`,
      });
      return;
    }
    buyoutMutation.mutate(listing.id, {
      onSuccess: (res) => {
        setSheetTarget(null);
        setFeedback({
          tone: "positive",
          message: `${res.listing.name} ×${res.listing.quantity} 즉시 구매 완료 (-${listing.buyoutPrice!.toLocaleString()} CR, 창고 지급)`,
        });
      },
    });
  };

  const handleCreateListing = (
    weaponMasterId: string,
    quantity: number,
    startingBid: number,
    buyoutPrice: number | null = null,
  ) => {
    setFeedback(null);
    setArmedBulkSell(false);
    if (!Number.isFinite(startingBid) || startingBid < 1) {
      setFeedback({
        tone: "negative",
        message: "시작가는 1 CR 이상이어야 합니다.",
      });
      return;
    }
    if (
      buyoutPrice !== null &&
      (!Number.isFinite(buyoutPrice) || buyoutPrice < startingBid)
    ) {
      setFeedback({
        tone: "negative",
        message: "즉시 구매가는 시작가 이상이어야 합니다.",
      });
      return;
    }
    createListingMutation.mutate(
      {
        weaponMasterId,
        quantity,
        startingBid,
        ...(buyoutPrice !== null ? { buyoutPrice } : {}),
      },
      {
        onSuccess: (res) => {
          setSheetTarget(null);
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
    setArmedBulkSell(false);
    instantSellMutation.mutate(
      { weaponMasterId, quantity },
      {
        onSuccess: (res) => {
          setSheetTarget(null);
          setSelectedBulkIds((prev) => {
            if (!prev.has(weaponMasterId)) return prev;
            const next = new Set(prev);
            next.delete(weaponMasterId);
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

  const selectedBulkEntries = useMemo(() => {
    return filteredStash
      .filter((item) => selectedBulkIds.has(item.weaponMasterId))
      .map((item) => {
        const qty = Math.max(1, item.quantity);
        return {
          weaponMasterId: item.weaponMasterId,
          quantity: qty,
          totalGain: item.instantSellPrice * qty,
        };
      });
  }, [filteredStash, selectedBulkIds]);

  const bulkTotalGain = useMemo(
    () => selectedBulkEntries.reduce((sum, entry) => sum + entry.totalGain, 0),
    [selectedBulkEntries],
  );

  const allFilteredSelected =
    filteredStash.length > 0 &&
    filteredStash.every((item) => selectedBulkIds.has(item.weaponMasterId));

  const toggleBulkItem = (weaponMasterId: string) => {
    setArmedBulkSell(false);
    setSelectedBulkIds((prev) => {
      const next = new Set(prev);
      if (next.has(weaponMasterId)) {
        next.delete(weaponMasterId);
      } else {
        next.add(weaponMasterId);
      }
      return next;
    });
  };

  const toggleAllBulkItems = () => {
    setArmedBulkSell(false);
    if (allFilteredSelected) {
      setSelectedBulkIds((prev) => {
        const next = new Set(prev);
        for (const item of filteredStash) {
          next.delete(item.weaponMasterId);
        }
        return next;
      });
    } else {
      setSelectedBulkIds((prev) => {
        const next = new Set(prev);
        for (const item of filteredStash) {
          next.add(item.weaponMasterId);
        }
        return next;
      });
    }
  };

  const handleBulkInstantSell = () => {
    if (selectedBulkEntries.length === 0) return;
    setFeedback(null);
    setArmedBulkSell(false);
    bulkInstantSellMutation.mutate(
      {
        items: selectedBulkEntries.map(({ weaponMasterId, quantity }) => ({
          weaponMasterId,
          quantity,
        })),
      },
      {
        onSuccess: (res) => {
          setSelectedBulkIds(new Set());
          setFeedback({
            tone: "positive",
            message: `${res.soldItems.length}종 품목 일괄 매각 완료 (+${res.totalPrice.toLocaleString()} CR)`,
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
          <div className={styles.modeTabRow}>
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
              {activeOutbidCount > 0 && (
                <span
                  className={styles.outbidCountPill}
                  aria-label={`상회 입찰 ${activeOutbidCount}건`}
                >
                  !{activeOutbidCount}
                </span>
              )}
            </button>
          </div>

          {tab !== "MY_TRADES" && (
            <div className={styles.filterRow}>
              {isSearchOpen ? (
                <div className={styles.searchBar}>
                  <input
                    ref={searchInputRef}
                    type="search"
                    className={styles.searchInput}
                    placeholder="품목명 검색..."
                    value={activeFilter.searchText}
                    onChange={(event) =>
                      updateActiveFilter({ searchText: event.target.value })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        setIsSearchOpen(false);
                      }
                    }}
                    aria-label="품목명 검색"
                  />
                  <button
                    type="button"
                    className={styles.searchToggleBtn({ active: true })}
                    onClick={() => setIsSearchOpen(false)}
                    aria-label="검색 닫기"
                  >
                    <RiCloseLine aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <>
                  <div className={styles.filterChipScroller}>
                    {CATEGORY_FILTERS.map((filter) => (
                      <button
                        key={filter.id}
                        type="button"
                        className={styles.filterTab({
                          active: activeFilter.category === filter.id,
                        })}
                        onClick={() =>
                          updateActiveFilter({ category: filter.id })
                        }
                      >
                        {filter.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={styles.searchToggleBtn({
                      active: activeFilter.searchText.trim().length > 0,
                    })}
                    onClick={() => setIsSearchOpen(true)}
                    aria-label="품목명 검색 열기"
                    aria-expanded={isSearchOpen}
                  >
                    <RiSearchLine aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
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
            <div className={styles.sortBar}>
              <div
                className={styles.sortGroup}
                role="group"
                aria-label="매물 정렬 기준"
              >
                <span className={styles.sortLabel}>정렬</span>
                {SORT_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={styles.filterTab({
                      active: sortMode === option.id,
                    })}
                    aria-pressed={sortMode === option.id}
                    onClick={() => setSortMode(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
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
                const itemMetaText = formatAuctionItemMeta(listing);
                const tagLabels = resolveAuctionTagLabels(listing.tags);
                const unitPrice = Math.round(resolveListingUnitPrice(listing));
                const canBuyout =
                  !listing.isMine &&
                  listing.buyoutPrice !== null &&
                  (listing.currentBid === null ||
                    listing.currentBid < listing.buyoutPrice);
                const buyoutInsufficient =
                  listing.buyoutPrice !== null && credits < listing.buyoutPrice;
                const hasInsufficientCredits = credits < listing.minNextBid;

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
                      </div>

                      <div className={styles.rowStatSummary}>
                        <span className={styles.statVal()}>
                          {(
                            listing.currentBid ?? listing.startingBid
                          ).toLocaleString()}{" "}
                          CR
                        </span>
                        <span className={styles.statSub}>
                          {listing.quantity > 1 && (
                            <>단가 {unitPrice.toLocaleString()} CR · </>
                          )}
                          <AuctionCountdown
                            endsAt={listing.endsAt}
                            serverClockOffsetMs={serverClockOffsetMs}
                          />
                        </span>
                      </div>
                    </div>

                    <div className={styles.rowFooter}>
                      <div className={styles.rowMetaGroup}>
                        <span className={styles.itemMeta}>{itemMetaText}</span>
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
                          <>
                            <span
                              className={styles.badge({ tone: "positive" })}
                            >
                              낙찰 대기중
                            </span>
                            {canBuyout && listing.buyoutPrice !== null && (
                              <button
                                type="button"
                                className={styles.buyoutBtn}
                                disabled={isBusy}
                                onClick={() => handleBuyout(listing)}
                                aria-label={`${listing.name} 즉시 구매 ${listing.buyoutPrice.toLocaleString()} CR`}
                              >
                                즉시 구매 {listing.buyoutPrice.toLocaleString()}{" "}
                                CR
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            {canBuyout && listing.buyoutPrice !== null && (
                              <button
                                type="button"
                                className={styles.buyoutBtn}
                                disabled={isBusy || buyoutInsufficient}
                                onClick={() => handleBuyout(listing)}
                                aria-label={`${listing.name} 즉시 구매 ${listing.buyoutPrice.toLocaleString()} CR`}
                              >
                                {buyoutInsufficient
                                  ? `즉구 ${listing.buyoutPrice.toLocaleString()} CR (부족)`
                                  : `즉시 구매 ${listing.buyoutPrice.toLocaleString()} CR`}
                              </button>
                            )}
                            {hasInsufficientCredits ? (
                              <button
                                type="button"
                                className={styles.disabledStatusBtn}
                                disabled
                                aria-label={`${listing.name} 크레딧 부족`}
                              >
                                크레딧 부족
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={
                                  canBuyout
                                    ? styles.secondaryBtn
                                    : styles.primaryBtn
                                }
                                disabled={isBusy}
                                onClick={() =>
                                  setSheetTarget({
                                    kind: "BID",
                                    listingId: listing.id,
                                    isRebid: false,
                                  })
                                }
                                aria-label={`${listing.name} 입찰`}
                              >
                                입찰
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : tab === "SELL" ? (
          <div className={styles.tableShell}>
            {filteredStash.length > 0 && (
              <div className={styles.bulkBar}>
                <label className={styles.bulkSelectLabel}>
                  <input
                    type="checkbox"
                    className={styles.bulkCheckbox}
                    checked={allFilteredSelected}
                    disabled={isBusy}
                    onChange={toggleAllBulkItems}
                    aria-label="일괄 매각 전체 선택"
                  />
                  <span>
                    전체 선택 ({selectedBulkEntries.length}/
                    {filteredStash.length})
                  </span>
                </label>
                <div className={styles.bulkActions}>
                  {selectedBulkEntries.length > 0 && (
                    <span className={styles.bulkSummary}>
                      예상 +{bulkTotalGain.toLocaleString()} CR
                    </span>
                  )}
                  {armedBulkSell && selectedBulkEntries.length > 0 ? (
                    <>
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        disabled={isBusy}
                        onClick={handleBulkInstantSell}
                        aria-label={`선택 ${selectedBulkEntries.length}종 일괄 매각 확인`}
                      >
                        일괄 매각 확인
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        disabled={isBusy}
                        onClick={() => setArmedBulkSell(false)}
                      >
                        취소
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      disabled={isBusy || selectedBulkEntries.length === 0}
                      onClick={() => setArmedBulkSell(true)}
                      aria-label="선택 품목 일괄 즉시 매각"
                    >
                      일괄 매각
                      {selectedBulkEntries.length > 0
                        ? ` (${selectedBulkEntries.length}종)`
                        : ""}
                    </button>
                  )}
                </div>
              </div>
            )}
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
                const isBulkSelected = selectedBulkIds.has(item.weaponMasterId);
                const imgSrc = resolveItemImageSrc(
                  item.weaponMasterId,
                  item.iconKey,
                );

                return (
                  <div key={item.weaponMasterId} className={styles.auctionRow}>
                    <div className={styles.rowHeader}>
                      <div className={styles.rowItemGroup}>
                        <input
                          type="checkbox"
                          className={styles.bulkCheckbox}
                          checked={isBulkSelected}
                          disabled={isBusy}
                          onChange={() => toggleBulkItem(item.weaponMasterId)}
                          aria-label={`${item.name} 일괄 매각 선택`}
                        />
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
                      </div>

                      <div className={styles.rowStatSummary}>
                        <span className={styles.statVal()}>
                          {item.quantity}개
                        </span>
                        <span className={styles.statSub}>창고 보유</span>
                      </div>
                    </div>

                    <div className={styles.rowFooter}>
                      <div className={styles.rowMetaGroup}>
                        <span className={styles.itemMeta}>
                          기준가 {item.value.toLocaleString()} CR · 즉시 매각{" "}
                          {item.instantSellPrice.toLocaleString()} CR/개
                        </span>
                      </div>

                      <div className={styles.actionCell}>
                        <button
                          type="button"
                          className={styles.primaryBtn}
                          disabled={isBusy}
                          onClick={() =>
                            setSheetTarget({
                              kind: "SELL",
                              weaponMasterId: item.weaponMasterId,
                            })
                          }
                          aria-label={`${item.name} 거래`}
                        >
                          거래
                        </button>
                      </div>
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
                  (listing.wasOutbid ||
                    (!listing.isMine && !listing.isHighestBidder));
                const canOutbidBuyout =
                  isOutbidActive &&
                  listing.buyoutPrice !== null &&
                  (listing.currentBid === null ||
                    listing.currentBid < listing.buyoutPrice);
                const hasInsufficientCredits = credits < listing.minNextBid;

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
                          {isOutbidActive && (
                            <span
                              className={styles.badge({
                                tone: statusInfo.tone,
                              })}
                            >
                              {statusInfo.label}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className={styles.rowStatSummary}>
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
                        <span className={styles.statSub}>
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
                    </div>

                    <div className={styles.rowFooter}>
                      <div className={styles.rowMetaGroup}>
                        <span className={styles.itemMeta}>
                          시작가 {listing.startingBid.toLocaleString()} CR ·
                          입찰 {listing.bidCount}건
                        </span>
                      </div>

                      <div className={styles.actionCell}>
                        {canCancelListing ? (
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={isBusy}
                            onClick={() => handleCancel(listing.id)}
                            aria-label={`${listing.name} 출품 취소`}
                          >
                            출품 취소
                          </button>
                        ) : isOutbidActive ? (
                          <>
                            {canOutbidBuyout &&
                              listing.buyoutPrice !== null && (
                                <button
                                  type="button"
                                  className={styles.buyoutBtn}
                                  disabled={
                                    isBusy || credits < listing.buyoutPrice
                                  }
                                  onClick={() => handleBuyout(listing)}
                                  aria-label={`${listing.name} 즉시 구매 ${listing.buyoutPrice.toLocaleString()} CR`}
                                >
                                  즉시 구매{" "}
                                  {listing.buyoutPrice.toLocaleString()} CR
                                </button>
                              )}
                            {hasInsufficientCredits ? (
                              <button
                                type="button"
                                className={styles.disabledStatusBtn}
                                disabled
                                aria-label={`${listing.name} 크레딧 부족`}
                              >
                                크레딧 부족
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={
                                  canOutbidBuyout
                                    ? styles.secondaryBtn
                                    : styles.primaryBtn
                                }
                                disabled={isBusy}
                                onClick={() =>
                                  setSheetTarget({
                                    kind: "BID",
                                    listingId: listing.id,
                                    isRebid: true,
                                  })
                                }
                                aria-label={`${listing.name} 재입찰`}
                              >
                                재입찰
                              </button>
                            )}
                          </>
                        ) : (
                          <span
                            className={styles.badge({ tone: statusInfo.tone })}
                          >
                            {statusInfo.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      <MarketActionSheet
        payload={activeSheetPayload}
        credits={credits}
        serverClockOffsetMs={serverClockOffsetMs}
        isPending={isBusy}
        onClose={() => setSheetTarget(null)}
        onSubmitBid={handleBid}
        onBuyout={handleBuyout}
        onCreateListing={handleCreateListing}
        onInstantSell={handleInstantSell}
      />

      {inspectedItem && (
        <Suspense fallback={null}>
          <LazyItemDetailModal
            item={inspectedItem}
            onClose={() => setInspectedItem(null)}
          />
        </Suspense>
      )}
    </BaseScreen>
  );
}
