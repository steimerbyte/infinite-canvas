import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PartialSize, DisplaySource, ImageTier, Size } from "@workbench/lib/canvas/rendering/types";
import { selectTier } from "@workbench/lib/canvas/rendering/tiers";
import { DEFAULT_SETTLE_DELAY_MS, isAbortError, type SchedulerPriority } from "@workbench/lib/canvas/rendering/scheduler";
import { displaySourceCache, type DecodedDisplaySource } from "@workbench/lib/canvas/rendering/image-source-cache";
import { loadMidTierBlob, selectMidTierEdge, type MidTierEdge } from "@workbench/lib/canvas/rendering/tier-cache";
import { initRenderingMetricsDebugApi, recordRenderingMetric } from "@workbench/lib/canvas/rendering/metrics";
import { loadImagePreview, previewUrlFor, subscribeImagePreview } from "@workbench/services/image-storage";

// Opt-in debug API (`window.__canvasRenderingMetrics`); no-op unless localStorage/query enables it.
initRenderingMetricsDebugApi();

function metricsNow() {
    return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
}

/** Per-key preview subscription + abortable preview load. Re-renders only when this key's URL changes. */
export function useImagePreviewUrl(storageKey: string | undefined, enabled = true) {
    const subscribe = useCallback((listener: () => void) => (enabled && storageKey ? subscribeImagePreview(storageKey, listener) : () => {}), [enabled, storageKey]);
    const getSnapshot = useCallback(() => (enabled && storageKey ? previewUrlFor(storageKey) : undefined), [enabled, storageKey]);
    const previewUrl = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

    useEffect(() => {
        if (!enabled || !storageKey || previewUrl) return;
        const controller = new AbortController();
        void loadImagePreview(storageKey, { signal: controller.signal }).catch((error) => {
            if (!isAbortError(error)) console.error("[rendering] preview load", error);
        });
        return () => controller.abort();
    }, [enabled, storageKey, previewUrl]);

    return previewUrl;
}

export type UseImageDisplaySourceOptions = {
    storageKey?: string;
    nodeSize: Size;
    naturalSize?: PartialSize | null;
    freeResize?: boolean;
    mimeType?: string;
    animated?: boolean;
    viewportK: number;
    visible?: boolean;
    enabled?: boolean;
    dpr?: number;
    /** Set by callers that know a wheel/pan gesture is active; pauses new upgrades without dropping a loaded overlay. */
    interacting?: boolean;
    settleDelayMs?: number;
    priority?: SchedulerPriority;
};

type HeldUpgrade = { storageKey: string; source: DecodedDisplaySource };
type HeldMid = { storageKey: string; edge: MidTierEdge; url: string };

/**
 * Single entry point for image display sources: preview URL (always immediate) plus an
 * optional decoded high-resolution overlay URL selected by `selectTier` with a settle
 * debounce and shared LRU/ref-counted cache. The hook never swaps the preview `src`.
 */
export function useImageDisplaySource(options: UseImageDisplaySourceOptions): DisplaySource {
    const enabled = options.enabled ?? Boolean(options.storageKey);
    const visible = options.visible ?? true;
    const storageKey = options.storageKey;
    const nodeWidth = Math.max(1, options.nodeSize.width || 1);
    const nodeHeight = Math.max(1, options.nodeSize.height || 1);
    const naturalWidth = options.naturalSize?.width;
    const naturalHeight = options.naturalSize?.height;
    const viewportK = options.viewportK;
    const dpr = options.dpr;
    const freeResize = options.freeResize;
    const mimeType = options.mimeType;
    const animated = options.animated;
    const interacting = options.interacting ?? false;
    const settleDelayMs = options.settleDelayMs ?? DEFAULT_SETTLE_DELAY_MS;
    const priority = options.priority ?? "interactive";

    const previewUrl = useImagePreviewUrl(storageKey, enabled);
    const selection = useMemo(
        () =>
            selectTier({
                nodeSize: { width: nodeWidth, height: nodeHeight },
                naturalSize: naturalWidth || naturalHeight ? { width: naturalWidth, height: naturalHeight } : undefined,
                viewportK,
                dpr,
                freeResize,
                mimeType,
                animated,
            }),
        [nodeWidth, nodeHeight, naturalWidth, naturalHeight, viewportK, dpr, freeResize, mimeType, animated],
    );
    const midEdge = selection.reason === "original-too-large" ? selectMidTierEdge(selection.neededEdge, selection.naturalEdge) : undefined;
    const tier: ImageTier = enabled && storageKey && visible ? (selection.reason === "original-too-large" && midEdge !== undefined ? "mid" : selection.tier) : "preview";

    const [held, setHeld] = useState<HeldUpgrade | null>(null);
    const heldRef = useRef<HeldUpgrade | null>(null);
    const [heldMid, setHeldMid] = useState<HeldMid | null>(null);
    const heldMidRef = useRef<HeldMid | null>(null);
    const [loadingKey, setLoadingKey] = useState<string | null>(null);
    const [failedKey, setFailedKey] = useState<string | null>(null);

    useEffect(() => {
        setFailedKey((current) => (current === storageKey ? current : null));
    }, [storageKey]);

    // Owns the retained high-res cache reference; released on downgrade, key change or unmount.
    useEffect(() => {
        if (!enabled || !storageKey || !visible || tier !== "original") {
            const current = heldRef.current;
            if (current) {
                heldRef.current = null;
                displaySourceCache.release(current.source.key);
                setHeld(null);
            }
            return;
        }
        return () => {
            const current = heldRef.current;
            if (current && current.storageKey === storageKey) {
                heldRef.current = null;
                displaySourceCache.release(current.source.key);
                setHeld((state) => (state && state.storageKey === storageKey ? null : state));
            }
        };
    }, [enabled, storageKey, visible, tier]);

    // Owns the retained mid-tier object URL; revoked on downgrade, edge change, key change or unmount.
    useEffect(() => {
        const releaseMid = () => {
            const current = heldMidRef.current;
            if (!current) return;
            heldMidRef.current = null;
            URL.revokeObjectURL(current.url);
            setHeldMid(null);
        };
        if (!enabled || !storageKey || !visible || tier !== "mid") {
            releaseMid();
            return;
        }
        const current = heldMidRef.current;
        if (current && (current.storageKey !== storageKey || current.edge !== midEdge)) releaseMid();
        return () => {
            const active = heldMidRef.current;
            if (active && active.storageKey === storageKey) releaseMid();
        };
    }, [enabled, storageKey, visible, tier, midEdge]);

    // Settle debounce + abortable mid-tier request (worker + IndexedDB cache) for originals above 4096px.
    useEffect(() => {
        if (!enabled || !storageKey || !visible || tier !== "mid" || midEdge === undefined || interacting) return;
        if (failedKey === storageKey) return;
        if (heldMidRef.current?.storageKey === storageKey && heldMidRef.current.edge === midEdge) return;
        const controller = new AbortController();
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const clearLoading = () => setLoadingKey((current) => (current === storageKey ? null : current));
        const begin = () => {
            timer = undefined;
            if (cancelled || controller.signal.aborted) return;
            if (heldMidRef.current?.storageKey === storageKey && heldMidRef.current.edge === midEdge) return;
            setLoadingKey(storageKey);
            const startedAt = metricsNow();
            recordRenderingMetric({ type: "upgrade-start", storageKey, tier: "mid", edge: midEdge });
            loadMidTierBlob(storageKey, midEdge, { naturalWidth, naturalHeight, signal: controller.signal, priority }).then(
                (blob) => {
                    if (cancelled || controller.signal.aborted) return;
                    const url = URL.createObjectURL(blob);
                    if (cancelled || controller.signal.aborted) {
                        URL.revokeObjectURL(url);
                        return;
                    }
                    const previous = heldMidRef.current;
                    if (previous && previous.url !== url) URL.revokeObjectURL(previous.url);
                    const next: HeldMid = { storageKey, edge: midEdge, url };
                    heldMidRef.current = next;
                    setHeldMid(next);
                    clearLoading();
                    recordRenderingMetric({ type: "upgrade-ready", storageKey, tier: "mid", edge: midEdge, durationMs: metricsNow() - startedAt });
                },
                (error) => {
                    if (cancelled || isAbortError(error)) return;
                    setFailedKey(storageKey);
                    clearLoading();
                    recordRenderingMetric({ type: "upgrade-failed", storageKey, tier: "mid", edge: midEdge, durationMs: metricsNow() - startedAt });
                },
            );
        };
        if (settleDelayMs <= 0) begin();
        else timer = setTimeout(begin, settleDelayMs);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            controller.abort();
            clearLoading();
        };
    }, [enabled, storageKey, visible, tier, midEdge, interacting, settleDelayMs, priority, viewportK, selection.neededEdge, failedKey, naturalWidth, naturalHeight]);

    // Settle debounce + abortable high-res request. Re-runs on every zoom change to reset the timer;
    // once an upgrade is held it returns early without releasing the overlay.
    useEffect(() => {
        if (!enabled || !storageKey || !visible || tier !== "original" || interacting) return;
        if (failedKey === storageKey) return;
        if (heldRef.current?.storageKey === storageKey) return;
        const controller = new AbortController();
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const clearLoading = () => setLoadingKey((current) => (current === storageKey ? null : current));
        const begin = () => {
            timer = undefined;
            if (cancelled || controller.signal.aborted) return;
            if (heldRef.current?.storageKey === storageKey) return;
            setLoadingKey(storageKey);
            const startedAt = metricsNow();
            recordRenderingMetric({ type: "upgrade-start", storageKey, tier: "original", edge: selection.naturalEdge });
            displaySourceCache.request(storageKey, { signal: controller.signal, priority }).then(
                (source) => {
                    if (cancelled || controller.signal.aborted) {
                        displaySourceCache.release(source.key);
                        return;
                    }
                    const next: HeldUpgrade = { storageKey, source };
                    heldRef.current = next;
                    setHeld(next);
                    clearLoading();
                    recordRenderingMetric({ type: "upgrade-ready", storageKey, tier: "original", edge: Math.max(source.width, source.height), durationMs: metricsNow() - startedAt });
                },
                (error) => {
                    if (cancelled || isAbortError(error)) return;
                    setFailedKey(storageKey);
                    clearLoading();
                    recordRenderingMetric({ type: "upgrade-failed", storageKey, tier: "original", durationMs: metricsNow() - startedAt });
                },
            );
        };
        if (settleDelayMs <= 0) begin();
        else timer = setTimeout(begin, settleDelayMs);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            controller.abort();
            clearLoading();
        };
    }, [enabled, storageKey, visible, tier, interacting, settleDelayMs, priority, viewportK, selection.naturalEdge, failedKey]);

    useEffect(() => {
        if (!previewUrl || !storageKey) return;
        recordRenderingMetric({ type: "preview-ready", storageKey, tier: "preview" });
    }, [previewUrl, storageKey]);

    const activeUpgrade = enabled && visible && tier === "original" && failedKey !== storageKey && held && held.storageKey === storageKey ? held : null;
    const activeMid = enabled && visible && tier === "mid" && midEdge !== undefined && failedKey !== storageKey && heldMid && heldMid.storageKey === storageKey && heldMid.edge === midEdge ? heldMid : null;
    const loadingTier: ImageTier | null = enabled && visible && loadingKey === storageKey && (tier === "mid" || tier === "original") ? tier : null;
    return {
        previewUrl,
        displayUrl: activeMid?.url ?? activeUpgrade?.source.url,
        activeTier: activeMid ? "mid" : activeUpgrade ? "original" : "preview",
        loadingTier,
        failed: enabled && failedKey === storageKey,
    };
}
