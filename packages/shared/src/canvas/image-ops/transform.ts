import type { ImageRotation, ImageTransform } from "./types.js";

/**
 * Non-destructive 90-degree image orientation metadata.
 *
 * Semantics: T = R(rotate) after F(flips in source pixel space):
 * 1. flips are applied first in source pixel space (mirror horizontally and/or vertically);
 * 2. then the image is rotated clockwise by `rotate` (0/90/180/270).
 *
 * Canonical representation: vertical flip is folded into rotation + horizontal flip
 * (T(r, flipH, flipV=true) == T((r + 180) % 360, !flipH, false)), so every visual transform
 * has exactly one canonical { rotate, flipH, flipV: false } form. `imageTransformSchema`
 * still accepts flipV=true in stored metadata; normalizeImageTransform canonicalizes it.
 *
 * Geometry uses continuous image coordinates: origin top-left, x in [0, width], y in [0, height];
 * pixel centers are at (x + 0.5, y + 0.5).
 */

export const IMAGE_TRANSFORM_DEFAULTS: Readonly<ImageTransform> = { rotate: 0, flipH: false, flipV: false };

export type ImageDimensions = { width: number; height: number };
export type ImagePoint = { x: number; y: number };
export type ImageRect = { x: number; y: number; width: number; height: number };
export type ImageDisplayBox = { width: number; height: number };

/**
 * Plain CSS style values for an <img> layer (no DOM/React dependency). Feed into a React style object.
 *
 * `object-contain` / `object-fill` layout contract: when `rotate` is 90/270 and `box` is provided,
 * the element keeps the node's pixel box size, is absolutely positioned in the center with swapped
 * layout dimensions (width = box.height, height = box.width) and then rotated/translated by -50%, -50%.
 * Rotating the swapped-layout element reproduces the oriented bounding box exactly:
 * - object-contain computes its fitted content rect inside the swapped box, which after rotation is
 *   identical to fitting the oriented image into the original box;
 * - object-fill stretches to the swapped box, which after rotation fills the original box.
 * For rotate 0/180 (and flips) no layout swap is needed and the img stays `h-full w-full`.
 * Without `box`, 90/270 only returns the rotation transform; callers must swap the layout themselves.
 */
export type ImageDisplayTransformStyle = {
    transform: string;
    transformOrigin: "center";
    position?: "absolute";
    left?: string;
    top?: string;
    width?: string;
    height?: string;
};

function toRotation(value: number): ImageRotation {
    const normalized = ((value % 360) + 360) % 360;
    return (normalized === 90 || normalized === 180 || normalized === 270 ? normalized : 0) as ImageRotation;
}

/** Clamp/validate transform input and fold flipV into rotate + flipH (canonical unique form). */
export function normalizeImageTransform(transform?: Partial<ImageTransform> | null): ImageTransform {
    let rotate = toRotation(transform?.rotate ?? 0);
    let flipH = transform?.flipH === true;
    const flipV = transform?.flipV === true;
    if (flipV) {
        rotate = toRotation(rotate + 180);
        flipH = !flipH;
    }
    return { rotate, flipH, flipV: false };
}

export function isIdentityImageTransform(transform?: Partial<ImageTransform> | null): boolean {
    const normalized = normalizeImageTransform(transform);
    return normalized.rotate === 0 && !normalized.flipH;
}

/** Compose two transforms: apply `first`, then apply `second` to its oriented output. */
export function composeImageTransform(first?: Partial<ImageTransform> | null, second?: Partial<ImageTransform> | null): ImageTransform {
    const a = normalizeImageTransform(first);
    const b = normalizeImageTransform(second);
    const r1 = a.rotate;
    const f1 = a.flipH;
    const r2 = b.rotate;
    const f2 = b.flipH;
    const rotate = f2 ? toRotation(r2 - r1) : toRotation(r1 + r2);
    const flipH = f1 !== f2;
    return normalizeImageTransform({ rotate, flipH, flipV: false });
}

/** Oriented output dimensions; 90/270 swap width and height. */
export function transformDimensions(width: number, height: number, transform?: Partial<ImageTransform> | null): ImageDimensions {
    const { rotate } = normalizeImageTransform(transform);
    return rotate === 90 || rotate === 270 ? { width: height, height: width } : { width, height };
}

/** Map a point from source image space into oriented output space (continuous coordinates). */
export function mapPoint(x: number, y: number, sourceWidth: number, sourceHeight: number, transform?: Partial<ImageTransform> | null): ImagePoint {
    const t = normalizeImageTransform(transform);
    const px = t.flipH ? sourceWidth - x : x;
    const py = y; // canonical form has flipV folded into rotation + flipH
    switch (t.rotate) {
        case 90: return { x: sourceHeight - py, y: px };
        case 180: return { x: sourceWidth - px, y: sourceHeight - py };
        case 270: return { x: py, y: sourceWidth - px };
        default: return { x: px, y: py };
    }
}

/** Map an axis-aligned rectangle from source space into oriented output space. */
export function transformCropRect(rect: ImageRect, sourceWidth: number, sourceHeight: number, transform?: Partial<ImageTransform> | null): ImageRect {
    const first = mapPoint(rect.x, rect.y, sourceWidth, sourceHeight, transform);
    const second = mapPoint(rect.x + rect.width, rect.y + rect.height, sourceWidth, sourceHeight, transform);
    return {
        x: Math.min(first.x, second.x),
        y: Math.min(first.y, second.y),
        width: Math.abs(first.x - second.x),
        height: Math.abs(first.y - second.y),
    };
}

export type TransformedPixelData = { data: Uint8ClampedArray; width: number; height: number };

/** Pure 90-degree permutation of straight RGBA bytes (no resampling, alpha preserved). */
export function transformPixelData(data: Uint8ClampedArray | Uint8Array, width: number, height: number, transform?: Partial<ImageTransform> | null): TransformedPixelData {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || !Number.isInteger(width) || !Number.isInteger(height)) {
        throw new RangeError("Image dimensions must be positive integers.");
    }
    if (data.length !== width * height * 4) throw new RangeError("RGBA buffer length does not match width * height * 4.");
    const t = normalizeImageTransform(transform);
    const output = transformDimensions(width, height, t);
    const out = new Uint8ClampedArray(data.length);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const sx = t.flipH ? width - 1 - x : x;
            const sy = y;
            let dx: number;
            let dy: number;
            switch (t.rotate) {
                case 90: dx = height - 1 - sy; dy = sx; break;
                case 180: dx = width - 1 - sx; dy = height - 1 - sy; break;
                case 270: dx = sy; dy = width - 1 - sx; break;
                default: dx = sx; dy = sy; break;
            }
            const source = (y * width + x) * 4;
            const destination = (dy * output.width + dx) * 4;
            out[destination] = data[source];
            out[destination + 1] = data[source + 1];
            out[destination + 2] = data[source + 2];
            out[destination + 3] = data[source + 3];
        }
    }
    return { data: out, width: output.width, height: output.height };
}

/** CSS transform values for an <img> layer; pass `box` (node pixel box) when rotate is 90/270. */
export function displayTransformStyle(transform?: Partial<ImageTransform> | null, box?: ImageDisplayBox): ImageDisplayTransformStyle {
    const t = normalizeImageTransform(transform);
    const swapped = t.rotate === 90 || t.rotate === 270;
    const useSwap = swapped && box !== undefined;
    const parts: string[] = [];
    if (useSwap) parts.push("translate(-50%, -50%)");
    if (t.rotate !== 0) parts.push(`rotate(${t.rotate}deg)`);
    if (t.flipH) parts.push("scaleX(-1)");
    const style: ImageDisplayTransformStyle = {
        transform: parts.length ? parts.join(" ") : "none",
        transformOrigin: "center",
    };
    if (useSwap && box) {
        style.position = "absolute";
        style.left = "50%";
        style.top = "50%";
        style.width = `${box.height}px`;
        style.height = `${box.width}px`;
    }
    return style;
}
