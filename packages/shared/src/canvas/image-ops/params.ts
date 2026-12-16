import type { CanvasLutReference, ImageOp, ImageAdjustOp } from "./types.js";

/**
 * Phase-1 adjustment ops and their canonical order inside one contiguous adjust segment:
 * brightness -> contrast -> temperature -> tint -> saturation -> grayscale -> sepia -> vignette.
 * LUT ops split the stack into separate adjust segments (one WebGL fragment pass per segment).
 */
export const IMAGE_ADJUST_KINDS = ["brightness", "contrast", "temperature", "tint", "saturation", "grayscale", "sepia", "vignette"] as const;
export type ImageAdjustKind = (typeof IMAGE_ADJUST_KINDS)[number];

export type ImageAdjustParams = Record<ImageAdjustKind, number>;

export type ImageAdjustRange = { readonly min: number; readonly max: number };

/** Central parameter ranges. All adjustment defaults are 0 (identity). */
export const IMAGE_ADJUST_RANGES: Readonly<Record<ImageAdjustKind, ImageAdjustRange>> = {
    brightness: { min: -1, max: 1 },
    contrast: { min: -1, max: 1 },
    temperature: { min: -1, max: 1 },
    tint: { min: -1, max: 1 },
    saturation: { min: -1, max: 1 },
    grayscale: { min: 0, max: 1 },
    sepia: { min: 0, max: 1 },
    vignette: { min: 0, max: 1 },
};

export const IMAGE_ADJUST_DEFAULTS: Readonly<ImageAdjustParams> = {
    brightness: 0,
    contrast: 0,
    temperature: 0,
    tint: 0,
    saturation: 0,
    grayscale: 0,
    sepia: 0,
    vignette: 0,
};

export const IMAGE_LUT_MIX_RANGE: ImageAdjustRange = { min: 0, max: 1 };
export const IMAGE_LUT_DEFAULT_MIX = 1;

function clampNumber(value: number, min: number, max: number) {
    return value < min ? min : value > max ? max : value;
}

export function normalizeAdjustValue(kind: ImageAdjustKind, value: number): number {
    const range = IMAGE_ADJUST_RANGES[kind];
    const defaultValue = IMAGE_ADJUST_DEFAULTS[kind];
    if (!Number.isFinite(value)) return defaultValue;
    const clamped = clampNumber(value, range.min, range.max);
    return clamped === 0 ? 0 : clamped;
}

export function normalizeLutMix(value: number | undefined | null): number {
    if (value === undefined || value === null || !Number.isFinite(value)) return IMAGE_LUT_DEFAULT_MIX;
    return clampNumber(value, IMAGE_LUT_MIX_RANGE.min, IMAGE_LUT_MIX_RANGE.max);
}

export function cloneLutReference(lut: CanvasLutReference): CanvasLutReference {
    return {
        kind: lut.kind,
        name: lut.name,
        ...(lut.preset !== undefined ? { preset: lut.preset } : {}),
        ...(lut.key !== undefined ? { key: lut.key } : {}),
        ...(lut.size !== undefined ? { size: lut.size } : {}),
    };
}

function adjustOrder(kind: ImageAdjustKind) {
    return IMAGE_ADJUST_KINDS.indexOf(kind);
}

/**
 * Canonicalize an op stack:
 * - clamps adjustment values to their ranges and drops identity (0) adjustments;
 * - sorts each contiguous adjust segment into IMAGE_ADJUST_KINDS order;
 * - clamps LUT mix to 0..1 and keeps LUT ops (including mix 0, preserving legacy signatures);
 * - preserves the order of LUT ops and adjust segments relative to each other.
 */
export function normalizeImageOps(ops: readonly ImageOp[] | null | undefined): ImageOp[] {
    const result: ImageOp[] = [];
    let segment: ImageAdjustOp[] = [];
    const flushSegment = () => {
        if (!segment.length) return;
        segment.sort((a, b) => adjustOrder(a.kind) - adjustOrder(b.kind));
        result.push(...segment);
        segment = [];
    };
    for (const op of ops ?? []) {
        if (op.kind === "lut") {
            flushSegment();
            result.push({ kind: "lut", lut: cloneLutReference(op.lut), mix: normalizeLutMix(op.mix) });
            continue;
        }
        const value = normalizeAdjustValue(op.kind, op.value);
        if (value === 0) continue;
        segment.push({ kind: op.kind, value } as ImageAdjustOp);
    }
    flushSegment();
    return result;
}

export type ImageOpSegment =
    | { kind: "adjust"; ops: ImageAdjustOp[] }
    | { kind: "lut"; op: Extract<ImageOp, { kind: "lut" }> };

/** Group a normalized op stack into fragment-pass segments (adjust run or single LUT op). */
export function segmentImageOps(ops: readonly ImageOp[] | null | undefined): ImageOpSegment[] {
    const segments: ImageOpSegment[] = [];
    let segment: ImageAdjustOp[] = [];
    const flushSegment = () => {
        if (!segment.length) return;
        segments.push({ kind: "adjust", ops: segment });
        segment = [];
    };
    for (const op of normalizeImageOps(ops)) {
        if (op.kind === "lut") {
            flushSegment();
            segments.push({ kind: "lut", op });
        } else {
            segment.push(op);
        }
    }
    flushSegment();
    return segments;
}

/** Build the canonical adjust ops for a parameter set (identity parameters are omitted). */
export function imageAdjustOpsFromParams(params?: Partial<ImageAdjustParams> | null): ImageAdjustOp[] {
    const ops: ImageAdjustOp[] = [];
    for (const kind of IMAGE_ADJUST_KINDS) {
        const value = normalizeAdjustValue(kind, params?.[kind] ?? IMAGE_ADJUST_DEFAULTS[kind]);
        if (value !== 0) ops.push({ kind, value } as ImageAdjustOp);
    }
    return ops;
}
