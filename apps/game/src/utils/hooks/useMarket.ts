import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type BulkInstantSellInput,
  type BulkInstantSellResponse,
  type BuyoutMarketListingResponse,
  type CancelMarketListingResponse,
  type CreateMarketListingInput,
  type CreateMarketListingResponse,
  hydrateMarketAuctionsResponse,
  type InstantSellInput,
  type InstantSellResponse,
  type MarketAuctionsResponse,
  type MarketAuctionsWireResponse,
  type MarketStashResponse,
  type PlaceMarketBidInput,
  type PlaceMarketBidResponse,
} from "@webgame/types";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";

import { API_BASE_URL, apiFetch } from "../api";
import {
  MARKET_POLL_INTERVAL_MS,
  type MarketPollOption,
  resolveMarketPollInterval,
} from "../marketClock";
import { readApiResponse } from "../request";
import { creditsQueryKey } from "./useGetCredits";

export {
  MARKET_POLL_INTERVAL_MS,
  type MarketPollOption,
  resolveMarketPollInterval,
};

export interface UseMarketOptions {
  poll?: MarketPollOption<MarketAuctionsResponse>;
}

export const marketAuctionsQueryKey = (userId: string | null) =>
  ["market", "auctions", userId] as const;

export const marketStashQueryKey = (userId: string | null) =>
  ["market", "stash", userId] as const;

export function useMarketAuctions(options?: UseMarketOptions) {
  const userId = useAtomValue(selectedUserIdAtom);
  const poll = options?.poll ?? false;
  return useQuery<MarketAuctionsResponse>({
    enabled: Boolean(userId),
    queryKey: marketAuctionsQueryKey(userId),
    queryFn: async ({ signal }) => {
      const response = await apiFetch(`${API_BASE_URL}/market/auctions`, {
        signal,
      });
      const wire = await readApiResponse<MarketAuctionsWireResponse>(response);
      return hydrateMarketAuctionsResponse(wire);
    },
    refetchInterval:
      typeof poll === "function"
        ? (query) => resolveMarketPollInterval(poll, query.state.data)
        : resolveMarketPollInterval(poll, undefined),
  });
}

export function useMarketStash() {
  const userId = useAtomValue(selectedUserIdAtom);
  return useQuery<MarketStashResponse>({
    enabled: Boolean(userId),
    queryKey: marketStashQueryKey(userId),
    queryFn: async ({ signal }) => {
      const response = await apiFetch(`${API_BASE_URL}/market/stash`, {
        signal,
      });
      return readApiResponse<MarketStashResponse>(response);
    },
    staleTime: Infinity,
  });
}

export function useCreateMarketListing() {
  const userId = useAtomValue(selectedUserIdAtom);
  const queryClient = useQueryClient();

  return useMutation<
    CreateMarketListingResponse,
    Error,
    CreateMarketListingInput
  >({
    mutationFn: async (input) => {
      const response = await apiFetch(`${API_BASE_URL}/market/listings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      return readApiResponse<CreateMarketListingResponse>(response);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: marketAuctionsQueryKey(userId),
      });
      void queryClient.invalidateQueries({
        queryKey: marketStashQueryKey(userId),
      });
      void queryClient.invalidateQueries({ queryKey: ["stash", userId] });
    },
  });
}

export function usePlaceMarketBid() {
  const userId = useAtomValue(selectedUserIdAtom);
  const queryClient = useQueryClient();

  return useMutation<
    PlaceMarketBidResponse,
    Error,
    { listingId: string; input: PlaceMarketBidInput }
  >({
    mutationFn: async ({ listingId, input }) => {
      const response = await apiFetch(
        `${API_BASE_URL}/market/listings/${encodeURIComponent(listingId)}/bid`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      return readApiResponse<PlaceMarketBidResponse>(response);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: marketAuctionsQueryKey(userId),
      });
      void queryClient.invalidateQueries({ queryKey: creditsQueryKey(userId) });
    },
  });
}

export function useBuyoutMarketListing() {
  const userId = useAtomValue(selectedUserIdAtom);
  const queryClient = useQueryClient();

  return useMutation<BuyoutMarketListingResponse, Error, string>({
    mutationFn: async (listingId) => {
      const response = await apiFetch(
        `${API_BASE_URL}/market/listings/${encodeURIComponent(listingId)}/buyout`,
        {
          method: "POST",
        },
      );
      return readApiResponse<BuyoutMarketListingResponse>(response);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: marketAuctionsQueryKey(userId),
      });
      void queryClient.invalidateQueries({
        queryKey: marketStashQueryKey(userId),
      });
      void queryClient.invalidateQueries({ queryKey: creditsQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ["stash", userId] });
    },
  });
}

export function useCancelMarketListing() {
  const userId = useAtomValue(selectedUserIdAtom);
  const queryClient = useQueryClient();

  return useMutation<CancelMarketListingResponse, Error, string>({
    mutationFn: async (listingId) => {
      const response = await apiFetch(
        `${API_BASE_URL}/market/listings/${encodeURIComponent(listingId)}/cancel`,
        {
          method: "POST",
        },
      );
      return readApiResponse<CancelMarketListingResponse>(response);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: marketAuctionsQueryKey(userId),
      });
      void queryClient.invalidateQueries({
        queryKey: marketStashQueryKey(userId),
      });
      void queryClient.invalidateQueries({ queryKey: ["stash", userId] });
    },
  });
}

export function useInstantSellMarketItem() {
  const userId = useAtomValue(selectedUserIdAtom);
  const queryClient = useQueryClient();

  return useMutation<InstantSellResponse, Error, InstantSellInput>({
    mutationFn: async (input) => {
      const response = await apiFetch(`${API_BASE_URL}/market/instant-sell`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      return readApiResponse<InstantSellResponse>(response);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: marketAuctionsQueryKey(userId),
      });
      void queryClient.invalidateQueries({
        queryKey: marketStashQueryKey(userId),
      });
      void queryClient.invalidateQueries({ queryKey: creditsQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ["stash", userId] });
    },
  });
}

export function useBulkInstantSellMarketItems() {
  const userId = useAtomValue(selectedUserIdAtom);
  const queryClient = useQueryClient();

  return useMutation<BulkInstantSellResponse, Error, BulkInstantSellInput>({
    mutationFn: async (input) => {
      const response = await apiFetch(
        `${API_BASE_URL}/market/instant-sell-bulk`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      return readApiResponse<BulkInstantSellResponse>(response);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: marketAuctionsQueryKey(userId),
      });
      void queryClient.invalidateQueries({
        queryKey: marketStashQueryKey(userId),
      });
      void queryClient.invalidateQueries({ queryKey: creditsQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ["stash", userId] });
    },
  });
}
