import type { SketchUnderlay } from "./schema.js";

export const SKETCH_UNDERLAY_DEFAULTS = { x: 26, y: 18, width: 330, opacity: 0.65 } as const;
export const SKETCH_UNDERLAY_NUDGE_STEP = 8;
export const SKETCH_UNDERLAY_SCALE_FACTOR = 1.1;
export const SKETCH_UNDERLAY_MIN_WIDTH = 140;
export const SKETCH_UNDERLAY_MAX_WIDTH = 520;
export const SKETCH_UNDERLAY_BASE_WIDTH = 330;

export type SketchNudgeDirection = "left" | "right" | "up" | "down";
export type SketchScaleDirection = "up" | "down";

type SketchPaper = { width: number; height: number };
const DEFAULT_PAPER: SketchPaper = { width: 556, height: 312 };

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

export function createSketchUnderlay(input: {
    storageKey: string;
    naturalWidth: number;
    naturalHeight: number;
    opacity?: number;
    mimeType?: string;
    bytes?: number;
    fileName?: string;
}): SketchUnderlay {
    const underlay: SketchUnderlay = {
        storageKey: input.storageKey,
        x: SKETCH_UNDERLAY_DEFAULTS.x,
        y: SKETCH_UNDERLAY_DEFAULTS.y,
        width: SKETCH_UNDERLAY_DEFAULTS.width,
        naturalWidth: input.naturalWidth,
        naturalHeight: input.naturalHeight,
        opacity: input.opacity ?? SKETCH_UNDERLAY_DEFAULTS.opacity,
        visible: true,
        locked: false,
    };
    if (input.mimeType !== undefined) underlay.mimeType = input.mimeType;
    if (input.bytes !== undefined) underlay.bytes = input.bytes;
    if (input.fileName !== undefined) underlay.fileName = input.fileName;
    return underlay;
}

export function sketchUnderlayHeight(underlay: SketchUnderlay): number {
    return underlay.width * underlay.naturalHeight / underlay.naturalWidth;
}

export function sketchUnderlayScalePercent(underlay: SketchUnderlay): number {
    return Math.round(underlay.width / SKETCH_UNDERLAY_BASE_WIDTH * 100);
}

export function clampSketchUnderlay(underlay: SketchUnderlay | undefined, paper: SketchPaper = DEFAULT_PAPER): SketchUnderlay | undefined {
    if (!underlay) return undefined;
    const x = clamp(underlay.x, 0, Math.max(0, paper.width - underlay.width));
    const y = clamp(underlay.y, 0, Math.max(0, paper.height - sketchUnderlayHeight(underlay)));
    if (x === underlay.x && y === underlay.y) return underlay;
    return { ...underlay, x, y };
}

export function nudgeSketchUnderlay(underlay: SketchUnderlay | undefined, direction: SketchNudgeDirection, paper: SketchPaper = DEFAULT_PAPER): SketchUnderlay | undefined {
    if (!underlay) return undefined;
    if (underlay.locked) return underlay;
    const dx = direction === "left" ? -SKETCH_UNDERLAY_NUDGE_STEP : direction === "right" ? SKETCH_UNDERLAY_NUDGE_STEP : 0;
    const dy = direction === "up" ? -SKETCH_UNDERLAY_NUDGE_STEP : direction === "down" ? SKETCH_UNDERLAY_NUDGE_STEP : 0;
    return clampSketchUnderlay({ ...underlay, x: underlay.x + dx, y: underlay.y + dy }, paper);
}

export function scaleSketchUnderlay(underlay: SketchUnderlay | undefined, direction: SketchScaleDirection, paper: SketchPaper = DEFAULT_PAPER): SketchUnderlay | undefined {
    if (!underlay) return undefined;
    if (underlay.locked) return underlay;
    const factor = direction === "up" ? SKETCH_UNDERLAY_SCALE_FACTOR : 1 / SKETCH_UNDERLAY_SCALE_FACTOR;
    const width = Math.round(clamp(underlay.width * factor, SKETCH_UNDERLAY_MIN_WIDTH, SKETCH_UNDERLAY_MAX_WIDTH));
    return clampSketchUnderlay({ ...underlay, width }, paper);
}

export function fitSketchUnderlay(underlay: SketchUnderlay | undefined, paper: SketchPaper = DEFAULT_PAPER): SketchUnderlay | undefined {
    if (!underlay) return undefined;
    if (underlay.locked) return underlay;
    return clampSketchUnderlay({
        ...underlay,
        x: SKETCH_UNDERLAY_DEFAULTS.x,
        y: SKETCH_UNDERLAY_DEFAULTS.y,
        width: SKETCH_UNDERLAY_DEFAULTS.width,
    }, paper);
}

export function setSketchUnderlayOpacity(underlay: SketchUnderlay | undefined, percent: number): SketchUnderlay | undefined {
    if (!underlay) return undefined;
    return { ...underlay, opacity: Math.round(clamp(percent, 0, 100)) / 100 };
}

export function toggleSketchUnderlayVisibility(underlay: SketchUnderlay | undefined): SketchUnderlay | undefined {
    if (!underlay) return undefined;
    return { ...underlay, visible: !underlay.visible };
}

export function toggleSketchUnderlayLock(underlay: SketchUnderlay | undefined): SketchUnderlay | undefined {
    if (!underlay) return undefined;
    return { ...underlay, locked: !underlay.locked };
}
