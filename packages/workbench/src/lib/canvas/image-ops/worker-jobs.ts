import type { Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";
import type { CanvasLutReference, ImageOp, ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";

/** Preview edge for ops-preview (mirrors the existing 768px LUT preview). */
export const OPS_PREVIEW_MAX_EDGE = 768;

/** Job timeouts mirror the existing LUT worker limits (15 s preview, 180 s full bake). */
export const OPS_PREVIEW_TIMEOUT_MS = 15_000;
export const OPS_BAKE_TIMEOUT_MS = 180_000;
export const ENCODE_TIMEOUT_MS = 180_000;
export const TRANSFORM_BAKE_TIMEOUT_MS = 180_000;

export const IMAGE_OPS_WORKER_TIMEOUTS = {
    "ops-preview": OPS_PREVIEW_TIMEOUT_MS,
    "ops-bake": OPS_BAKE_TIMEOUT_MS,
    encode: ENCODE_TIMEOUT_MS,
    "transform-bake": TRANSFORM_BAKE_TIMEOUT_MS,
} as const;

/** Heavy kinds are capped by the pool's heavy concurrency; encode is a separate cancelable kind. */
export const IMAGE_OPS_HEAVY_KINDS = ["ops-bake", "transform-bake"] as const;

export const PROCESSED_IMAGE_MIME_TYPE = "image/png";

/** Stable key for resolved LUT data in worker payloads; only fields that identify LUT data are included. */
export function opLutKey(reference: CanvasLutReference): string {
    return reference.kind === "preset" ? `preset:${reference.preset ?? ""}` : `file:${reference.key ?? ""}`;
}

export function createLutResolver(resolved: Record<string, Lut3D> | null | undefined) {
    return (reference: CanvasLutReference): Lut3D | undefined => {
        if (!resolved) return undefined;
        return resolved[opLutKey(reference)];
    };
}

export type PreviewSourcePayload = {
    sourceKey: string;
    blob?: Blob;
    naturalWidth?: number;
    naturalHeight?: number;
    maxEdge?: number;
};

export type OpsPreviewJobPayload = PreviewSourcePayload & {
    ops: ImageOp[];
    sourceTransform?: Partial<ImageTransform> | null;
    resolvedLuts?: Record<string, Lut3D>;
};

export type OpsBakeJobPayload =
    | { bitmap: ImageBitmap; blob?: undefined; ops: ImageOp[]; sourceTransform?: Partial<ImageTransform> | null; resolvedLuts?: Record<string, Lut3D> }
    | { blob: Blob; bitmap?: undefined; ops: ImageOp[]; sourceTransform?: Partial<ImageTransform> | null; resolvedLuts?: Record<string, Lut3D> };

export type EncodeJobPayload =
    | { bitmap: ImageBitmap; blob?: undefined; width: number; height: number; mimeType: string; quality?: number; background?: string }
    | { blob: Blob; bitmap?: undefined; width: number; height: number; mimeType: string; quality?: number; background?: string };

export type TransformBakeJobPayload =
    | { bitmap: ImageBitmap; blob?: undefined; transform: Partial<ImageTransform> | null }
    | { blob: Blob; bitmap?: undefined; transform: Partial<ImageTransform> | null };

export type TransformBakeResult = { blob: Blob; width: number; height: number; mimeType: string };
