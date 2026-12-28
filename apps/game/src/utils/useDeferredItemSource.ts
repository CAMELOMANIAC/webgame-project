import { useEffect, useState } from "react";

export type ResolveItemSourceFn = (itemId: string | undefined) => string | null;
export type LoadItemSourceResolver = () => Promise<ResolveItemSourceFn>;

let cachedResolveItemSource: ResolveItemSourceFn | null = null;
let resolveItemSourcePromise: Promise<ResolveItemSourceFn> | null = null;

export function loadResolveItemSource(): Promise<ResolveItemSourceFn> {
  if (cachedResolveItemSource) {
    return Promise.resolve(cachedResolveItemSource);
  }
  if (!resolveItemSourcePromise) {
    resolveItemSourcePromise = import("@/utils/resolveItemSource")
      .then((mod) => {
        cachedResolveItemSource = mod.resolveItemSource;
        return mod.resolveItemSource;
      })
      .catch((error: unknown) => {
        resolveItemSourcePromise = null;
        throw error;
      });
  }
  return resolveItemSourcePromise;
}

export function resetItemSourceResolverCache(): void {
  cachedResolveItemSource = null;
  resolveItemSourcePromise = null;
}

export interface UseDeferredItemSourceParams {
  itemId: string | undefined;
  enabled: boolean;
  loadResolver?: LoadItemSourceResolver;
}

export function useDeferredItemSource({
  itemId,
  enabled,
  loadResolver,
}: UseDeferredItemSourceParams): string | null {
  const [resolved, setResolved] = useState<{
    itemId: string;
    source: string | null;
  } | null>(null);

  const syncCachedSource =
    enabled && itemId && !loadResolver && cachedResolveItemSource
      ? cachedResolveItemSource(itemId)
      : undefined;

  useEffect(() => {
    if (!enabled || !itemId || syncCachedSource !== undefined) {
      return;
    }

    let cancelled = false;
    const loader = loadResolver ?? loadResolveItemSource;

    void loader()
      .then((resolveSource) => {
        if (cancelled) return;
        setResolved({ itemId, source: resolveSource(itemId) });
      })
      .catch(() => {
        if (cancelled) return;
        setResolved({ itemId, source: null });
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, itemId, loadResolver, syncCachedSource]);

  if (!enabled || !itemId) {
    return null;
  }

  if (syncCachedSource !== undefined) {
    return syncCachedSource;
  }

  return resolved?.itemId === itemId ? resolved.source : null;
}
