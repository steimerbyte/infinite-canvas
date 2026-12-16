export type ImageTier = "preview" | "mid" | "original";

export type Size = { width: number; height: number };
export type PartialSize = { width?: number; height?: number };

export type ViewportLike = { x: number; y: number; k: number };
export type ViewRect = { left: number; top: number; right: number; bottom: number };
export type NodeRect = { position: { x: number; y: number }; width: number; height: number };

export type TierReason = "animated" | "preview-sufficient" | "original-available" | "original-too-large";

export type TierRequest = {
    nodeSize: Size;
    naturalSize?: PartialSize | null;
    viewportK: number;
    dpr?: number;
    freeResize?: boolean;
    mimeType?: string;
    animated?: boolean;
};

export type TierSelection = {
    tier: ImageTier;
    upgrade: boolean;
    neededEdge: number;
    servedEdge: number;
    displayLong: number;
    naturalEdge: number;
    effectiveDpr: number;
    reason: TierReason;
};

export type DisplaySource = {
    previewUrl?: string;
    displayUrl?: string;
    activeTier: ImageTier;
    loadingTier: ImageTier | null;
    failed: boolean;
};

export type RenderMetricsEvent = {
    type: "preview-ready" | "upgrade-start" | "upgrade-ready" | "upgrade-failed" | "upgrade-aborted" | "upgrade-evicted";
    storageKey?: string;
    tier?: ImageTier;
    edge?: number;
    durationMs?: number;
    ts: number;
};
