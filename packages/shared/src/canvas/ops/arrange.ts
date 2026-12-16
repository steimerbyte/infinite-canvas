import { CanvasNodeType, type Position } from "../schema/canvas.js";

export type AlignEdge = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";
export type DistributeAxis = "horizontal" | "vertical";

type ArrangeNode = {
    readonly id: string;
    readonly type: string;
    readonly position: { readonly x: number; readonly y: number };
    readonly width: number;
    readonly height: number;
};

/**
 * Selected non-group nodes that exist in the current graph. Group nodes are skipped in v1 and never moved.
 */
function arrangeTargets(nodes: readonly ArrangeNode[], ids: readonly string[]) {
    const selected = new Set(ids);
    return nodes.filter((node) => selected.has(node.id) && node.type !== CanvasNodeType.Group);
}

/**
 * Aligns selected nodes against the bounds of the selected non-group nodes.
 * Returns the new positions of only the nodes that actually move; an empty map means no-op.
 */
export function alignSelection(nodes: readonly ArrangeNode[], ids: readonly string[], edge: AlignEdge): Map<string, Position> {
    const targets = arrangeTargets(nodes, ids);
    const positions = new Map<string, Position>();
    if (targets.length < 2) return positions;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const node of targets) {
        left = Math.min(left, node.position.x);
        top = Math.min(top, node.position.y);
        right = Math.max(right, node.position.x + node.width);
        bottom = Math.max(bottom, node.position.y + node.height);
    }
    for (const node of targets) {
        const { x, y } = node.position;
        let nextX = x;
        let nextY = y;
        switch (edge) {
            case "left": nextX = left; break;
            case "centerX": nextX = (left + right - node.width) / 2; break;
            case "right": nextX = right - node.width; break;
            case "top": nextY = top; break;
            case "centerY": nextY = (top + bottom - node.height) / 2; break;
            case "bottom": nextY = bottom - node.height; break;
        }
        if (nextX !== x || nextY !== y) positions.set(node.id, { x: nextX, y: nextY });
    }
    return positions;
}

/**
 * Distributes selected nodes along an axis so the gaps between adjacent edges are equal.
 * Keeps the first and last nodes (ordered by axis start) fixed, requires at least 3 non-group nodes.
 * Returns the new positions of only the nodes that actually move; an empty map means no-op.
 */
export function distributeSelection(nodes: readonly ArrangeNode[], ids: readonly string[], axis: DistributeAxis): Map<string, Position> {
    const targets = arrangeTargets(nodes, ids);
    const positions = new Map<string, Position>();
    if (targets.length < 3) return positions;
    const horizontal = axis === "horizontal";
    const startOf = (node: ArrangeNode) => horizontal ? node.position.x : node.position.y;
    const sizeOf = (node: ArrangeNode) => horizontal ? node.width : node.height;
    const sorted = [...targets].sort((a, b) => startOf(a) - startOf(b));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const occupied = sorted.reduce((sum, node) => sum + sizeOf(node), 0);
    const gap = (startOf(last) + sizeOf(last) - startOf(first) - occupied) / (sorted.length - 1);
    let cursor = startOf(first) + sizeOf(first) + gap;
    for (let index = 1; index < sorted.length - 1; index += 1) {
        const node = sorted[index];
        const next = cursor;
        cursor += sizeOf(node) + gap;
        if (next === startOf(node)) continue;
        positions.set(node.id, horizontal ? { x: next, y: node.position.y } : { x: node.position.x, y: next });
    }
    return positions;
}
