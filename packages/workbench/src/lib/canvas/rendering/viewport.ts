import type { NodeRect, Size, ViewRect, ViewportLike } from "./types";

/** Screen-pixel padding around the viewport used for node culling (world padding = 320 / k). */
export const CULL_PADDING_SCREEN = 320;
/** Default prefetch margin relative to the smaller viewport edge (0.5 viewport). */
export const DEFAULT_PREFETCH_MARGIN = 0.5;

function viewportScale(viewport: ViewportLike) {
    return Number.isFinite(viewport.k) && viewport.k > 0 ? viewport.k : 1;
}

/** Visible world rectangle for the given viewport and screen size, expanded by a screen-pixel padding. */
export function computeViewBounds(viewport: ViewportLike, size: Size, paddingScreen = 0): ViewRect {
    const k = viewportScale(viewport);
    const paddingWorld = Math.max(0, Number.isFinite(paddingScreen) ? paddingScreen : 0) / k;
    const left = -viewport.x / k - paddingWorld;
    const top = -viewport.y / k - paddingWorld;
    const width = Math.max(0, Number.isFinite(size.width) ? size.width : 0) / k;
    const height = Math.max(0, Number.isFinite(size.height) ? size.height : 0) / k;
    return { left, top, right: left + width + paddingWorld * 2, bottom: top + height + paddingWorld * 2 };
}

export function isInRect(bounds: ViewRect, node: NodeRect) {
    return node.position.x + node.width > bounds.left && node.position.x < bounds.right && node.position.y + node.height > bounds.top && node.position.y < bounds.bottom;
}

/** Wider margin used only as LOD prefetch edge (never for culling). */
export function prefetchBounds(viewport: ViewportLike, size: Size, marginRatio = DEFAULT_PREFETCH_MARGIN): ViewRect {
    const ratio = Number.isFinite(marginRatio) && marginRatio > 0 ? marginRatio : 0;
    const paddingScreen = Math.min(Math.max(0, size.width), Math.max(0, size.height)) * ratio;
    return computeViewBounds(viewport, size, paddingScreen);
}
