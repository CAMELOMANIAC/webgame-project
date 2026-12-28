import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  BulkInstantSellInput,
  BulkInstantSellResponse,
  BuyoutMarketListingResponse,
  CancelMarketListingResponse,
  CreateMarketListingInput,
  CreateMarketListingResponse,
  InstantSellInput,
  InstantSellResponse,
  MarketAuctionsResponse,
  MarketStashResponse,
  MarketStateResponse,
  PlaceMarketBidInput,
  PlaceMarketBidResponse,
} from "@webgame/types";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";

import { API_BASE_URL, apiFetch } from "../api";
import { readApiResponse } from "../request";
import { creditsQueryKey } from "./useGetCredits";

export const MARKET_POLL_INTERVAL_MS = 15_000;

export interface UseMarketOptions {
  poll?: boolean;
}

export const marketQueryKey = (userId: string | null) =>
  ["market", userId] as const;

export const marketAuctionsQueryKey = (userId: string | null) =>
  ["market", "auctions", userId] as const;

export const marketStashQueryKey = (userId: string | null) =>
  ["market", "stash", userId] as const;

export function useMarket(options?: UseMarketOptions) {
  const userId = useAtomValue(selectedUserIdAtom);
  const poll = options?.poll ?? false;
  return useQuery<MarketStateResponse>({
    enabled: Boolean(userId),
    queryKey: marketQueryKey(userId),
    queryFn: async ({ signal }) => {
      const response = await apiFetch(`${API_BASE_URL}/market`, { signal });
      return readApiResponse<MarketStateResponse>(response);
    },
    refetchInterval: poll ? MARKET_POLL_INTERVAL_MS : false,
  });
}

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
      return readApiResponse<MarketAuctionsResponse>(response);
    },
    refetchInterval: poll ? MARKET_POLL_INTERVAL_MS : false,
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
      void queryClient.invalidateQueries({ queryKey: marketQueryKey(userId) });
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
      void queryClient.invalidateQueries({ queryKey: marketQueryKey(userId) });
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
      void queryClient.invalidateQueries({ queryKey: marketQueryKey(userId) });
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
      void queryClient.invalidateQueries({ queryKey: marketQueryKey(userId) });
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
      void queryClient.invalidateQueries({ queryKey: marketQueryKey(userId) });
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
      void queryClient.invalidateQueries({ queryKey: marketQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: creditsQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ["stash", userId] });
    },
  });
}
