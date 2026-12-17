import { SKETCH_STROKE_WIDTH, SKETCH_TEXT_SIZE, type SketchElement, type SketchMetadata, type SketchPoint } from "./schema.js";

/** Deterministic SVG number formatting: at most two decimals, never -0. */
export function formatSketchNumber(value: number): string {
    if (!Number.isFinite(value)) return "0";
    const rounded = Math.round(value * 100) / 100;
    return Object.is(rounded, -0) ? "0" : String(rounded);
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

/** Filled outline path for a variable-width pen stroke. */
export function sketchPenOutlinePath(points: readonly SketchPoint[], baseWidth: number): string {
    if (points.length === 0) return "";
    if (points.length === 1) {
        const [cx, cy, pressure] = points[0];
        const radius = Math.max(0.5, baseWidth * 0.5 * (0.55 + clamp(pressure, 0, 1) * 0.9));
        const r = formatSketchNumber(radius);
        const x = formatSketchNumber(cx);
        const y = formatSketchNumber(cy);
        const left = formatSketchNumber(cx - radius);
        const right = formatSketchNumber(cx + radius);
        return `M ${left} ${y} A ${r} ${r} 0 1 0 ${right} ${y} A ${r} ${r} 0 1 0 ${left} ${y} Z`;
    }

    const left: string[] = [];
    const right: string[] = [];
    for (let index = 0; index < points.length; index++) {
        const [x, y, pressure] = points[index];
        let previous = index - 1;
        while (previous >= 0 && points[previous][0] === x && points[previous][1] === y) previous--;
        let next = index + 1;
        while (next < points.length && points[next][0] === x && points[next][1] === y) next++;

        let dx = 0;
        let dy = 0;
        if (previous >= 0 && next < points.length) {
            dx = points[next][0] - points[previous][0];
            dy = points[next][1] - points[previous][1];
        } else if (next < points.length) {
            dx = points[next][0] - x;
            dy = points[next][1] - y;
        } else if (previous >= 0) {
            dx = x - points[previous][0];
            dy = y - points[previous][1];
        }
        const length = Math.hypot(dx, dy);
        const nx = length > 0 ? -dy / length : 0;
        const ny = length > 0 ? dx / length : 1;

        const halfWidth = baseWidth * (0.55 + clamp(pressure, 0, 1) * 0.9) * 0.5;
        left.push(`${formatSketchNumber(x + nx * halfWidth)} ${formatSketchNumber(y + ny * halfWidth)}`);
        right.push(`${formatSketchNumber(x - nx * halfWidth)} ${formatSketchNumber(y - ny * halfWidth)}`);
    }

    const outline = [...left, ...right.reverse()];
    return `M ${outline.join(" L ")} Z`;
}

/** Two wing lines meeting at the arrow tip (x2, y2). */
export function sketchArrowHeadPath(x1: number, y1: number, x2: number, y2: number, strokeWidth: number): string {
    const length = Math.max(8, strokeWidth * 4);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const halfAngle = 0.5;
    const tipX = formatSketchNumber(x2);
    const tipY = formatSketchNumber(y2);
    const ax = formatSketchNumber(x2 - Math.cos(angle - halfAngle) * length);
    const ay = formatSketchNumber(y2 - Math.sin(angle - halfAngle) * length);
    const bx = formatSketchNumber(x2 - Math.cos(angle + halfAngle) * length);
    const by = formatSketchNumber(y2 - Math.sin(angle + halfAngle) * length);
    return `M ${ax} ${ay} L ${tipX} ${tipY} M ${bx} ${by} L ${tipX} ${tipY}`;
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq === 0) return Math.hypot(px - x1, py - y1);
    const t = clamp(((px - x1) * dx + (py - y1) * dy) / lengthSq, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distanceToPolyline(points: readonly SketchPoint[], px: number, py: number): number {
    if (points.length === 1) return Math.hypot(px - points[0][0], py - points[0][1]);
    let distance = Number.POSITIVE_INFINITY;
    for (let index = 1; index < points.length; index++) {
        const previous = points[index - 1];
        const current = points[index];
        distance = Math.min(distance, distanceToSegment(px, py, previous[0], previous[1], current[0], current[1]));
    }
    return distance;
}

export function hitTestSketchElement(element: SketchElement, x: number, y: number, tolerance = 6): boolean {
    if (element.kind === "pen") {
        const width = SKETCH_STROKE_WIDTH[element.size];
        return distanceToPolyline(element.points, x, y) <= Math.max(2, width * 0.75) + tolerance;
    }
    if (element.kind === "line" || element.kind === "arrow") {
        const width = SKETCH_STROKE_WIDTH[element.size];
        return distanceToSegment(x, y, element.x1, element.y1, element.x2, element.y2) <= width / 2 + tolerance;
    }
    if (element.kind === "rect") {
        const minX = Math.min(element.x1, element.x2) - tolerance;
        const maxX = Math.max(element.x1, element.x2) + tolerance;
        const minY = Math.min(element.y1, element.y2) - tolerance;
        const maxY = Math.max(element.y1, element.y2) + tolerance;
        return x >= minX && x <= maxX && y >= minY && y <= maxY;
    }
    if (element.kind === "ellipse") {
        const cx = (element.x1 + element.x2) / 2;
        const cy = (element.y1 + element.y2) / 2;
        const rx = Math.abs(element.x2 - element.x1) / 2;
        const ry = Math.abs(element.y2 - element.y1) / 2;
        const minRadius = Math.min(rx, ry);
        if (minRadius < 0.5) {
            return rx >= ry
                ? distanceToSegment(x, y, cx - rx, cy, cx + rx, cy) <= tolerance
                : distanceToSegment(x, y, cx, cy - ry, cx, cy + ry) <= tolerance;
        }
        return Math.hypot((x - cx) / rx, (y - cy) / ry) <= 1 + tolerance / minRadius;
    }
    const fontSize = SKETCH_TEXT_SIZE[element.size];
    const minX = element.x - tolerance;
    const maxX = element.x + element.text.length * fontSize * 0.62 + tolerance;
    const minY = element.y - fontSize - tolerance;
    const maxY = element.y + fontSize * 0.25 + tolerance;
    return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

/** Remove the topmost element under the eraser point; null when nothing was hit. */
export function eraseSketchAt(sketch: SketchMetadata, x: number, y: number, tolerance = 6): SketchMetadata | null {
    for (let index = sketch.elements.length - 1; index >= 0; index--) {
        if (!hitTestSketchElement(sketch.elements[index], x, y, tolerance)) continue;
        return { ...sketch, elements: sketch.elements.filter((_, elementIndex) => elementIndex !== index) };
    }
    return null;
}
