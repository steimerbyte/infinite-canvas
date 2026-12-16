import { isIdentityImageTransform, normalizeImageTransform } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { encodeLutCanvas } from "../lut/webgl";
import { throwIfAborted } from "../rendering/scheduler";
import { isWorkerAbortError, isWorkerRenderingSupported, runWorkerJob } from "../rendering/worker-bridge";
import { drawOrientedImage } from "./render";
import { PROCESSED_IMAGE_MIME_TYPE, type TransformBakeResult } from "./worker-jobs";

export type BakedImageTransform = TransformBakeResult;
export type BakeImageTransformOptions = { signal?: AbortSignal };

async function decodeImageBitmap(blob: Blob): Promise<ImageBitmap> {
    if (typeof createImageBitmap !== "function") throw new Error("Image decoding is not available in this browser.");
    return createImageBitmap(blob);
}

async function renderTransformOnMainThread(bitmap: ImageBitmap, transform: ImageTransform, signal?: AbortSignal): Promise<BakedImageTransform> {
    throwIfAborted(signal);
    const oriented = drawOrientedImage(bitmap, bitmap.width, bitmap.height, transform);
    throwIfAborted(signal);
    const blob = await encodeLutCanvas(oriented.canvas, PROCESSED_IMAGE_MIME_TYPE);
    throwIfAborted(signal);
    return { blob, width: oriented.width, height: oriented.height, mimeType: PROCESSED_IMAGE_MIME_TYPE };
}

/**
 * Materialize a 90-degree image transform into pixels (pure permutation, no resampling).
 * Identity/missing transforms return the source blob byte-identically; otherwise the result is a PNG.
 */
export async function bakeImageTransform(source: Blob, transform: ImageTransform, options: BakeImageTransformOptions = {}): Promise<BakedImageTransform> {
    const { signal } = options;
    throwIfAborted(signal);
    const normalized = normalizeImageTransform(transform);
    if (isIdentityImageTransform(normalized)) {
        const bitmap = await decodeImageBitmap(source);
        try {
            throwIfAborted(signal);
            return { blob: source, width: bitmap.width, height: bitmap.height, mimeType: source.type || PROCESSED_IMAGE_MIME_TYPE };
        } finally {
            bitmap.close();
        }
    }
    if (isWorkerRenderingSupported() && typeof OffscreenCanvas !== "undefined") {
        try {
            const result = await runWorkerJob("transform-bake", { blob: source, transform: normalized }, { signal, priority: "background" });
            throwIfAborted(signal);
            return result;
        } catch (error) {
            throwIfAborted(signal);
            if (isWorkerAbortError(error)) throw error;
            // Worker unavailable/crashed: fall back to the main-thread 90-degree permutation.
        }
    }
    const bitmap = await decodeImageBitmap(source);
    try {
        return await renderTransformOnMainThread(bitmap, normalized, signal);
    } finally {
        bitmap.close();
    }
}
