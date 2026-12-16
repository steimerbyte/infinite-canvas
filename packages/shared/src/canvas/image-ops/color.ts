import { applyLutToRgba, sampleLut, type Lut3D } from "../lut/cube.js";
import { segmentImageOps, normalizeAdjustValue, normalizeLutMix } from "./params.js";
import type { CanvasLutReference, ImageOp } from "./types.js";

/**
 * CPU reference for the Phase-1 image ops (sRGB-encoded 8-bit math, consistent with applyLutToRgba).
 * Exact formulas shared with the Cut-2 WebGL2 fragment shaders (all inputs/outputs normalized 0..1,
 * channels are clamped to [0,1] after every op, alpha is never touched):
 *
 * brightness(v):   c' = clamp01(c + v)
 * contrast(v):     c' = clamp01((c - 0.5) * (1 + v) + 0.5)
 * temperature(v):  r' = clamp01(r * (1 + 0.25 v)), g' = g, b' = clamp01(b * (1 - 0.25 v))   (+ warm, - cool)
 * tint(v):         r' = clamp01(r * (1 + 0.125 v)), g' = clamp01(g * (1 - 0.25 v)), b' = clamp01(b * (1 + 0.125 v))  (+ magenta, - green)
 * saturation(v):   l = 0.2126 r + 0.7152 g + 0.0722 b; c' = clamp01(l + (c - l) * (1 + v))
 * grayscale(v):    l = 0.2126 r + 0.7152 g + 0.0722 b; c' = c * (1 - v) + l * v
 * sepia(v):        s = SEPIA_MATRIX * rgb; c' = clamp01(c * (1 - v) + s_c * v)
 * vignette(v):     dx = (u - 0.5) * 2, dy = (v - 0.5) * 2, t = clamp01((dx^2 + dy^2) / 2);
 *                  c' = clamp01(c * (1 - value * t))  (u,v are normalized pixel-center coords, y down)
 * lut(lut,mix):    trilinear sample + source mix (existing sampleLut semantics; lut is resolved from
 *                  the metadata CanvasLutReference by the caller/worker)
 *
 * A contiguous adjust segment is evaluated in float and quantized to bytes once at the segment end
 * (one fragment pass in WebGL2). LUT ops are separate passes and use the existing applyLutToRgba
 * on the 8-bit buffer, matching the legacy LUT path exactly.
 */

export const IMAGE_LUMA_WEIGHTS = [0.2126, 0.7152, 0.0722] as const;
export const IMAGE_SEPIA_MATRIX = [
    [0.393, 0.769, 0.189],
    [0.349, 0.686, 0.168],
    [0.272, 0.534, 0.131],
] as const;
export const IMAGE_TEMPERATURE_GAIN = 0.25;
export const IMAGE_TINT_GREEN_GAIN = 0.25;
export const IMAGE_TINT_MAGENTA_GAIN = 0.125;

export type RgbPixelRef = { r: number; g: number; b: number };
export type PixelUv = { u: number; v: number };
export type RgbaBuffer = Uint8ClampedArray | Uint8Array;
export type LutResolver = (reference: CanvasLutReference) => Lut3D | null | undefined;
export type PixelApplyOptions = {
    /** Normalized pixel-center coords (required for vignette). */
    uv?: PixelUv;
    /** Resolved LUT data (required when applying a LUT op). */
    lut?: Lut3D;
};
export type PointOpsRgbaOptions = {
    /** Image width/height in pixels; required when any vignette op is present. */
    width?: number;
    height?: number;
    /** Resolve metadata LUT references to parsed LUT data when the stack contains LUT ops. */
    resolveLut?: LutResolver;
};

function clamp01(value: number) {
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

function mix(a: number, b: number, t: number) {
    return a * (1 - t) + b * t;
}

function applyNormalizedOp(pixel: RgbPixelRef, op: ImageOp, uv: PixelUv | undefined, resolvedLut: Lut3D | undefined): void {
    if (op.kind === "lut") {
        if (!resolvedLut) throw new RangeError("LUT op requires resolved LUT data.");
        const sampled = sampleLut(resolvedLut, clamp01(pixel.r), clamp01(pixel.g), clamp01(pixel.b), op.mix);
        pixel.r = clamp01(sampled[0]);
        pixel.g = clamp01(sampled[1]);
        pixel.b = clamp01(sampled[2]);
        return;
    }
    const value = op.value;
    if (value === 0) return;
    switch (op.kind) {
        case "brightness": {
            pixel.r = clamp01(pixel.r + value);
            pixel.g = clamp01(pixel.g + value);
            pixel.b = clamp01(pixel.b + value);
            return;
        }
        case "contrast": {
            const factor = 1 + value;
            pixel.r = clamp01((pixel.r - 0.5) * factor + 0.5);
            pixel.g = clamp01((pixel.g - 0.5) * factor + 0.5);
            pixel.b = clamp01((pixel.b - 0.5) * factor + 0.5);
            return;
        }
        case "temperature": {
            const redGain = 1 + IMAGE_TEMPERATURE_GAIN * value;
            const blueGain = 1 - IMAGE_TEMPERATURE_GAIN * value;
            pixel.r = clamp01(pixel.r * redGain);
            pixel.g = clamp01(pixel.g);
            pixel.b = clamp01(pixel.b * blueGain);
            return;
        }
        case "tint": {
            const redGain = 1 + IMAGE_TINT_MAGENTA_GAIN * value;
            const greenGain = 1 - IMAGE_TINT_GREEN_GAIN * value;
            const blueGain = 1 + IMAGE_TINT_MAGENTA_GAIN * value;
            pixel.r = clamp01(pixel.r * redGain);
            pixel.g = clamp01(pixel.g * greenGain);
            pixel.b = clamp01(pixel.b * blueGain);
            return;
        }
        case "saturation": {
            const luma = IMAGE_LUMA_WEIGHTS[0] * pixel.r + IMAGE_LUMA_WEIGHTS[1] * pixel.g + IMAGE_LUMA_WEIGHTS[2] * pixel.b;
            const factor = 1 + value;
            pixel.r = clamp01(luma + (pixel.r - luma) * factor);
            pixel.g = clamp01(luma + (pixel.g - luma) * factor);
            pixel.b = clamp01(luma + (pixel.b - luma) * factor);
            return;
        }
        case "grayscale": {
            const luma = IMAGE_LUMA_WEIGHTS[0] * pixel.r + IMAGE_LUMA_WEIGHTS[1] * pixel.g + IMAGE_LUMA_WEIGHTS[2] * pixel.b;
            pixel.r = clamp01(mix(pixel.r, luma, value));
            pixel.g = clamp01(mix(pixel.g, luma, value));
            pixel.b = clamp01(mix(pixel.b, luma, value));
            return;
        }
        case "sepia": {
            const r = pixel.r;
            const g = pixel.g;
            const b = pixel.b;
            const matrix = IMAGE_SEPIA_MATRIX;
            const sr = matrix[0][0] * r + matrix[0][1] * g + matrix[0][2] * b;
            const sg = matrix[1][0] * r + matrix[1][1] * g + matrix[1][2] * b;
            const sb = matrix[2][0] * r + matrix[2][1] * g + matrix[2][2] * b;
            pixel.r = clamp01(mix(r, sr, value));
            pixel.g = clamp01(mix(g, sg, value));
            pixel.b = clamp01(mix(b, sb, value));
            return;
        }
        case "vignette": {
            if (!uv) throw new RangeError("Vignette requires normalized pixel coordinates (u, v).");
            const dx = (uv.u - 0.5) * 2;
            const dy = (uv.v - 0.5) * 2;
            const radiusSquared = clamp01((dx * dx + dy * dy) / 2);
            const factor = 1 - value * radiusSquared;
            pixel.r = clamp01(pixel.r * factor);
            pixel.g = clamp01(pixel.g * factor);
            pixel.b = clamp01(pixel.b * factor);
            return;
        }
    }
}

/**
 * Apply a single op to a normalized 0..1 RGB pixel reference in place (CPU reference for shader parity).
 * Pass `options.lut` for LUT ops and `options.uv` for vignette.
 */
export function applyImageOpToPixelRef(pixel: RgbPixelRef, op: ImageOp, options: PixelApplyOptions = {}): void {
    if (op.kind === "lut") {
        applyNormalizedOp(pixel, { kind: "lut", lut: op.lut, mix: normalizeLutMix(op.mix) }, undefined, options.lut);
        return;
    }
    const value = normalizeAdjustValue(op.kind, op.value);
    if (value === 0) return;
    applyNormalizedOp(pixel, { kind: op.kind, value } as ImageOp, options.uv, undefined);
}

/**
 * Apply an op stack in place to straight RGBA bytes (0..255), preserving alpha.
 * Canonical order/segmentation follows segmentImageOps; `options.width`/`options.height` are required
 * when a vignette op is present, and `options.resolveLut` is required when the stack contains LUT ops.
 */
export function applyPointOpsToRgba(rgba: RgbaBuffer, ops: readonly ImageOp[], options: PointOpsRgbaOptions = {}): void {
    const segments = segmentImageOps(ops);
    if (!segments.length) return;
    const width = options.width ?? 0;
    const height = options.height ?? 0;
    const hasSize = options.width !== undefined && options.height !== undefined;
    if (hasSize && rgba.length !== width * height * 4) throw new RangeError("RGBA buffer length does not match width * height * 4.");
    const pixel: RgbPixelRef = { r: 0, g: 0, b: 0 };
    const uv: PixelUv = { u: 0, v: 0 };
    for (const segment of segments) {
        if (segment.kind === "lut") {
            const lut = options.resolveLut?.(segment.op.lut);
            if (!lut) throw new RangeError("Unresolved LUT reference in image op stack.");
            applyLutToRgba(rgba, lut, segment.op.mix);
            continue;
        }
        const needsUv = segment.ops.some((op) => op.kind === "vignette");
        if (needsUv && (!hasSize || width <= 0 || height <= 0)) throw new RangeError("Vignette requires positive image width and height.");
        if (needsUv && (!Number.isInteger(width) || !Number.isInteger(height))) throw new RangeError("Image dimensions must be positive integers.");
        for (let offset = 0; offset < rgba.length; offset += 4) {
            pixel.r = rgba[offset] / 255;
            pixel.g = rgba[offset + 1] / 255;
            pixel.b = rgba[offset + 2] / 255;
            if (needsUv) {
                const index = offset >> 2;
                uv.u = ((index % width) + 0.5) / width;
                uv.v = (Math.floor(index / width) + 0.5) / height;
            }
            for (const op of segment.ops) applyNormalizedOp(pixel, op, needsUv ? uv : undefined, undefined);
            rgba[offset] = Math.round(clamp01(pixel.r) * 255);
            rgba[offset + 1] = Math.round(clamp01(pixel.g) * 255);
            rgba[offset + 2] = Math.round(clamp01(pixel.b) * 255);
        }
    }
}
