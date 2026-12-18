import { useCallback, useEffect, useReducer, useState, useSyncExternalStore } from "react";
import type { ProcessingImageSource } from "@workbench/lib/canvas/lut/apply";
import {
    createTextLayerPreviewState,
    reduceTextLayerPreview,
    resolveTextLayerPreviewDimensions,
    resolveTextLayerPreviewSrc,
    shouldAutoRetryTextLayerPreview,
    textLayerPreviewIdentity,
    TEXT_LAYER_PREVIEW_MAX_AUTO_RETRIES,
} from "@workbench/lib/canvas/text-layer-preview";
import { isAbortError } from "@workbench/lib/canvas/rendering/scheduler";
import { loadImagePreview, previewUrlFor, readImageBlob, subscribeImagePreview } from "@workbench/services/image-storage";

const AUTO_RETRY_DELAY_MS = 600;

/** Keeps the text-layer image visible across selection/focus changes and recovers missing/failed previews via the original blob. */
export function useTextLayerPreviewImage(source: ProcessingImageSource | null, metadataWidth?: number, metadataHeight?: number) {
    const storageKey = source?.resource.storageKey;
    const resourceUrl = source?.resource.url;
    const identity = textLayerPreviewIdentity({ storageKey, url: resourceUrl });
    const enabled = Boolean(identity);
    const subscribe = useCallback((listener: () => void) => (enabled && storageKey ? subscribeImagePreview(storageKey, listener) : () => {}), [enabled, storageKey]);
    const getSnapshot = useCallback(() => (enabled && storageKey ? previewUrlFor(storageKey) : undefined), [enabled, storageKey]);
    const previewUrl = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    const [rawState, dispatch] = useReducer(reduceTextLayerPreview, identity, createTextLayerPreviewState);
    const state = rawState.identity === identity ? rawState : createTextLayerPreviewState(identity);
    const retryNonce = state.retry.identity === identity ? state.retry.nonce : 0;
    const [fallback, setFallback] = useState<{ identity: string; url: string } | null>(null);
    const fallbackUrl = fallback?.identity === identity ? fallback.url : undefined;

    useEffect(() => {
        dispatch({ type: "source", identity });
    }, [identity]);

    useEffect(() => {
        if (fallback && fallback.identity !== identity) setFallback(null);
    }, [fallback, identity]);

    useEffect(() => () => { if (fallback) URL.revokeObjectURL(fallback.url); }, [fallback]);

    useEffect(() => {
        if (!enabled || !storageKey) return;
        let active = true;
        const controller = new AbortController();
        const signal = controller.signal;

        const loadFallback = async () => {
            try {
                const blob = await readImageBlob(storageKey, resourceUrl, { signal });
                const url = URL.createObjectURL(blob);
                if (!active || signal.aborted) {
                    URL.revokeObjectURL(url);
                    return;
                }
                setFallback({ identity, url });
            } catch (error) {
                if (!active || signal.aborted || isAbortError(error)) return;
                dispatch({ type: "failed", identity, src: null });
            }
        };

        if (retryNonce > 0) {
            setFallback((current) => (current && current.identity === identity ? null : current));
            void loadFallback();
        } else if (!previewUrl) {
            void (async () => {
                try {
                    const url = await loadImagePreview(storageKey, { signal });
                    if (url) return;
                } catch (error) {
                    if (!active || signal.aborted || isAbortError(error)) return;
                }
                if (!active || signal.aborted) return;
                await loadFallback();
            })();
        }
        return () => {
            active = false;
            controller.abort();
        };
    }, [enabled, identity, previewUrl, resourceUrl, retryNonce, storageKey]);

    const failureSrc = state.failure?.identity === identity ? state.failure.src : null;
    const retryCount = state.retry.identity === identity ? state.retry.count : 0;
    useEffect(() => {
        if (!enabled || !shouldAutoRetryTextLayerPreview(state, identity)) return;
        const timer = window.setTimeout(() => dispatch({ type: "retry", identity, auto: true }), AUTO_RETRY_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [enabled, failureSrc, identity, retryCount, retryNonce, state]);

    const dimensions = resolveTextLayerPreviewDimensions(metadataWidth, metadataHeight, state, identity);
    const imageSrc = resolveTextLayerPreviewSrc({ identity, state, previewUrl, fallbackUrl, resourceUrl, bypassPreview: retryNonce > 0 });
    const failure = state.failure?.identity === identity ? state.failure : null;

    return {
        identity,
        imageSrc,
        measuredDimensions: dimensions,
        failed: Boolean(failure),
        canAutoRetry: shouldAutoRetryTextLayerPreview(state, identity),
        retryNonce,
        reportLoad: useCallback((src: string, width: number, height: number) => {
            dispatch({ type: "loaded", identity, src, width, height });
        }, [identity]),
        reportError: useCallback((src: string) => {
            dispatch({ type: "failed", identity, src });
        }, [identity]),
        retry: useCallback(() => {
            dispatch({ type: "retry", identity, auto: false });
        }, [identity]),
    };
}

export { TEXT_LAYER_PREVIEW_MAX_AUTO_RETRIES };
