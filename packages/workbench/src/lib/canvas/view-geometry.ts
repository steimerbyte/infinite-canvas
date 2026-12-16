import type { CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { ViewportTransform } from "@workbench/types/canvas";
import { focusViewportForNode, type FocusFrame } from "./canvas-node-geometry";

export type ViewportSize = { width: number; height: number };
export type WorldRect = { x: number; y: number; width: number; height: number };
export type MinimapBounds = { x: number; y: number; w: number; h: number };

/** Fit viewport for a world rectangle using the same factors and clamping as focusViewportForNode. */
export function fitViewportForBounds(bounds: WorldRect, size: ViewportSize, frame: FocusFrame = {}): ViewportTransform {
    return focusViewportForNode({ position: { x: bounds.x, y: bounds.y }, width: bounds.width, height: bounds.height }, size, frame);
}

/** Minimal pan that brings a world rectangle into the usable area; zoom stays untouched. Returns null when already visible. */
export function revealViewportForRect(rect: WorldRect, viewport: ViewportTransform, size: ViewportSize, frame: FocusFrame = {}): ViewportTransform | null {
    const above = frame.above ?? 0;
    const below = frame.below ?? 0;
    const left = frame.left ?? 0;
    const right = frame.right ?? 0;
    const usableLeft = left;
    const usableTop = above;
    const usableRight = size.width - right;
    const usableBottom = size.height - (frame.bottomInset ?? 0) - below;
    const usableWidth = Math.max(0, usableRight - usableLeft);
    const usableHeight = Math.max(0, usableBottom - usableTop);
    const screenLeft = viewport.x + rect.x * viewport.k;
    const screenTop = viewport.y + rect.y * viewport.k;
    const screenWidth = rect.width * viewport.k;
    const screenHeight = rect.height * viewport.k;
    let dx = 0;
    if (screenWidth >= usableWidth) dx = usableLeft - screenLeft;
    else if (screenLeft < usableLeft) dx = usableLeft - screenLeft;
    else if (screenLeft + screenWidth > usableRight) dx = usableRight - (screenLeft + screenWidth);
    let dy = 0;
    if (screenHeight >= usableHeight) dy = usableTop - screenTop;
    else if (screenTop < usableTop) dy = usableTop - screenTop;
    else if (screenTop + screenHeight > usableBottom) dy = usableBottom - (screenTop + screenHeight);
    if (dx === 0 && dy === 0) return null;
    return { x: viewport.x + dx, y: viewport.y + dy, k: viewport.k };
}

/** Union of all node bounds and the currently visible viewport rectangle; the viewport alone when there are no nodes. */
export function minimapWorldBounds(nodes: readonly Pick<CanvasNodeData, "position" | "width" | "height">[], viewport: ViewportTransform, viewportSize: ViewportSize): MinimapBounds {
    const visibleX = viewport.x === 0 ? 0 : -viewport.x / viewport.k;
    const visibleY = viewport.y === 0 ? 0 : -viewport.y / viewport.k;
    const visibleW = viewportSize.width / viewport.k;
    const visibleH = viewportSize.height / viewport.k;
    if (!nodes.length) return { x: visibleX, y: visibleY, w: visibleW, h: visibleH };
    let minX = visibleX;
    let minY = visibleY;
    let maxX = visibleX + visibleW;
    let maxY = visibleY + visibleH;
    for (const node of nodes) {
        minX = Math.min(minX, node.position.x);
        minY = Math.min(minY, node.position.y);
        maxX = Math.max(maxX, node.position.x + node.width);
        maxY = Math.max(maxY, node.position.y + node.height);
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
