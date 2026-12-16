import type { ImageTier, PartialSize, Size, TierRequest, TierSelection } from "./types";

export const PREVIEW_EDGE = 768;
export const MAX_DIRECT_ORIGINAL_EDGE = 4096;
export const UPGRADE_THRESHOLD = 0.9;
export const MAX_EFFECTIVE_DPR = 2;

function currentDevicePixelRatio() {
    if (typeof devicePixelRatio === "number" && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0) return devicePixelRatio;
    return 1;
}

export function effectiveDpr(dpr?: number) {
    const raw = typeof dpr === "number" && Number.isFinite(dpr) && dpr > 0 ? dpr : currentDevicePixelRatio();
    return Math.min(Math.max(raw, 0.1), MAX_EFFECTIVE_DPR);
}

function positive(value: number | undefined) {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function isAnimatedImage(mimeType?: string, animated?: boolean) {
    if (animated) return true;
    const normalized = mimeType?.split(";")[0]?.trim().toLowerCase();
    return normalized === "image/gif";
}

/**
 * Long edge of the image as displayed in the node box. `object-contain` scales the
 * natural image into the node box; `freeResize` (object-fill) stretches it to the box.
 */
export function displayLongEdge(nodeSize: Size, naturalSize?: PartialSize | null, freeResize = false) {
    const boxWidth = Math.max(1, positive(nodeSize.width) || 1);
    const boxHeight = Math.max(1, positive(nodeSize.height) || 1);
    if (freeResize) return Math.max(boxWidth, boxHeight);
    const naturalWidth = positive(naturalSize?.width);
    const naturalHeight = positive(naturalSize?.height);
    if (!naturalWidth || !naturalHeight) return Math.max(boxWidth, boxHeight);
    const scale = Math.min(boxWidth / naturalWidth, boxHeight / naturalHeight);
    return Math.max(naturalWidth, naturalHeight) * scale;
}

export function neededEdgeFor(displayLong: number, viewportK: number, dpr = currentDevicePixelRatio()) {
    const scale = Number.isFinite(viewportK) && viewportK > 0 ? viewportK : 0;
    return Math.max(0, displayLong) * scale * effectiveDpr(dpr);
}

export function neededEdge(displayLong: number, viewportK: number, dpr?: number) {
    return neededEdgeFor(displayLong, viewportK, dpr);
}

export function tierEdge(tier: ImageTier, naturalEdge: number) {
    return tier === "preview" ? PREVIEW_EDGE : tier === "original" ? naturalEdge : 2048;
}

/**
 * Picks the best display tier for the current zoom without any DOM access.
 *
 * - effectiveDpr is capped at 2.
 * - preview (768) is used while `PREVIEW_EDGE >= neededEdge * 0.9`.
 * - original is only allowed when `naturalEdge <= 4096`; larger originals stay on preview in P0.
 * - animated images (GIF / explicitly animated) never upgrade.
 */
export function selectTier(request: TierRequest): TierSelection {
    const dpr = effectiveDpr(request.dpr);
    const naturalWidth = positive(request.naturalSize?.width);
    const naturalHeight = positive(request.naturalSize?.height);
    const naturalEdge = naturalWidth && naturalHeight ? Math.max(naturalWidth, naturalHeight) : Math.max(Math.max(1, positive(request.nodeSize.width) || 1), Math.max(1, positive(request.nodeSize.height) || 1));
    const displayLong = displayLongEdge(request.nodeSize, request.naturalSize, request.freeResize);
    const needed = neededEdgeFor(displayLong, request.viewportK, dpr);
    const base = { neededEdge: needed, displayLong, naturalEdge, effectiveDpr: dpr };

    if (isAnimatedImage(request.mimeType, request.animated)) {
        return { ...base, tier: "preview", upgrade: false, servedEdge: PREVIEW_EDGE, reason: "animated" };
    }
    if (PREVIEW_EDGE >= needed * UPGRADE_THRESHOLD) {
        return { ...base, tier: "preview", upgrade: false, servedEdge: PREVIEW_EDGE, reason: "preview-sufficient" };
    }
    if (naturalEdge > MAX_DIRECT_ORIGINAL_EDGE) {
        return { ...base, tier: "preview", upgrade: false, servedEdge: PREVIEW_EDGE, reason: "original-too-large" };
    }
    return { ...base, tier: "original", upgrade: true, servedEdge: naturalEdge, reason: "original-available" };
}
