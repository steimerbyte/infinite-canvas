export const TEXT_LAYER_PREVIEW_MAX_AUTO_RETRIES = 2;

export type TextLayerPreviewSource = { storageKey?: string; url?: string };

export type TextLayerPreviewMeasurement = { identity: string; width: number; height: number };

export type TextLayerPreviewFailure = { identity: string; src: string | null };

export type TextLayerPreviewRetryState = { identity: string; nonce: number; count: number };

export type TextLayerPreviewState = {
    identity: string;
    measurement: TextLayerPreviewMeasurement | null;
    failure: TextLayerPreviewFailure | null;
    retry: TextLayerPreviewRetryState;
};

export type TextLayerPreviewEvent =
    | { type: "source"; identity: string }
    | { type: "loaded"; identity: string; src: string; width: number; height: number }
    | { type: "failed"; identity: string; src: string | null }
    | { type: "retry"; identity: string; auto?: boolean };

export function textLayerPreviewIdentity(source: TextLayerPreviewSource | null | undefined) {
    return source?.storageKey || source?.url || "";
}

export function createTextLayerPreviewState(identity = ""): TextLayerPreviewState {
    return { identity, measurement: null, failure: null, retry: { identity, nonce: 0, count: 0 } };
}

/**
 * Pure preview lifecycle: measurements are retained per source identity across preview URL swaps/evictions,
 * failures never depend on selection, and retries clear the failure and advance the reload nonce.
 */
export function reduceTextLayerPreview(state: TextLayerPreviewState, event: TextLayerPreviewEvent): TextLayerPreviewState {
    if (event.type === "source") {
        if (state.identity === event.identity) return state;
        return {
            identity: event.identity,
            measurement: state.measurement?.identity === event.identity ? state.measurement : null,
            failure: null,
            retry: { identity: event.identity, nonce: 0, count: 0 },
        };
    }
    if (state.identity !== event.identity) return state;
    if (event.type === "loaded") {
        const measurement = event.width > 0 && event.height > 0 ? { identity: event.identity, width: event.width, height: event.height } : state.measurement;
        return {
            ...state,
            measurement,
            failure: null,
            retry: state.retry.identity === event.identity ? { ...state.retry, count: 0 } : state.retry,
        };
    }
    if (event.type === "failed") {
        return { ...state, failure: { identity: event.identity, src: event.src } };
    }
    const retry = state.retry.identity === event.identity ? state.retry : { identity: event.identity, nonce: 0, count: 0 };
    if (event.auto && retry.count >= TEXT_LAYER_PREVIEW_MAX_AUTO_RETRIES) return state;
    return {
        ...state,
        failure: null,
        retry: { identity: event.identity, nonce: retry.nonce + 1, count: event.auto ? retry.count + 1 : 0 },
    };
}

/** Natural dimensions from node metadata win; otherwise retain the measured dimensions of the same source identity. */
export function resolveTextLayerPreviewDimensions(
    metadataWidth: number | undefined,
    metadataHeight: number | undefined,
    state: TextLayerPreviewState,
    identity: string,
) {
    if (metadataWidth && metadataHeight && metadataWidth > 0 && metadataHeight > 0) return { width: metadataWidth, height: metadataHeight };
    const measurement = state.measurement;
    return measurement && measurement.identity === identity && measurement.width > 0 && measurement.height > 0
        ? { width: measurement.width, height: measurement.height }
        : undefined;
}

export type TextLayerPreviewSrcInput = {
    identity: string;
    state: TextLayerPreviewState;
    previewUrl?: string;
    fallbackUrl?: string;
    resourceUrl?: string;
    bypassPreview?: boolean;
};

/** Chooses the image src regardless of focus/selection; a failed URL is skipped and retries can bypass the preview cache. */
export function resolveTextLayerPreviewSrc(input: TextLayerPreviewSrcInput) {
    const failure = input.state.failure?.identity === input.identity ? input.state.failure : null;
    if (failure && failure.src === null) return undefined;
    const candidates = input.bypassPreview
        ? [input.fallbackUrl, input.resourceUrl]
        : [input.previewUrl, input.fallbackUrl, input.resourceUrl];
    for (const candidate of candidates) {
        if (!candidate || candidate === failure?.src) continue;
        return candidate;
    }
    return undefined;
}

export function shouldAutoRetryTextLayerPreview(state: TextLayerPreviewState, identity: string) {
    if (state.identity !== identity || !state.failure || state.failure.identity !== identity) return false;
    const retry = state.retry.identity === identity ? state.retry : null;
    return (retry?.count ?? 0) < TEXT_LAYER_PREVIEW_MAX_AUTO_RETRIES;
}
