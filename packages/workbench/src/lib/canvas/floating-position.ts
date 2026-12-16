// Shared viewport margin, mirrored from VIEWPORT_MARGIN in components/canvas/canvas-context-menu.tsx (which stays untouched in Cut D's A11y scope).
export const FLOATING_VIEWPORT_MARGIN = 8;

export type FloatingSize = { width: number; height: number };
export type FloatingPoint = { left: number; top: number };
export type FloatingRect = { left: number; top: number; width: number; height: number };
export type ChromeInsets = { top?: number; bottom?: number; left?: number; right?: number };

/** Visible canvas rectangle after optional chrome insets (top bar, bottom dock, side panel). */
export function floatingBounds(viewport: FloatingSize, insets?: ChromeInsets): FloatingRect {
    const left = insets?.left ?? 0;
    const top = insets?.top ?? 0;
    return {
        left,
        top,
        width: Math.max(0, viewport.width - left - (insets?.right ?? 0)),
        height: Math.max(0, viewport.height - top - (insets?.bottom ?? 0)),
    };
}

/** Clamp a floating box (top-left position + size) into the bounds, keeping the shared margin. Oversized boxes pin to the top-left margin. */
export function clampFloatingPosition(position: FloatingPoint, size: FloatingSize, bounds: FloatingRect, margin = FLOATING_VIEWPORT_MARGIN): FloatingPoint {
    const minLeft = bounds.left + margin;
    const minTop = bounds.top + margin;
    const maxLeft = Math.max(minLeft, bounds.left + bounds.width - margin - size.width);
    const maxTop = Math.max(minTop, bounds.top + bounds.height - margin - size.height);
    return {
        left: Math.min(Math.max(position.left, minLeft), maxLeft),
        top: Math.min(Math.max(position.top, minTop), maxTop),
    };
}

/** Keep the preferred top position above the node when it clears the top edge, otherwise flip below the node. */
export function flipFloatingY(aboveTop: number, belowTop: number, minTop = FLOATING_VIEWPORT_MARGIN): number {
    return aboveTop >= minTop ? aboveTop : belowTop;
}
