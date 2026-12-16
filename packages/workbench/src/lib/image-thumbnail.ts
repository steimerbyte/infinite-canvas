import { isWorkerAbortError, isWorkerRenderingSupported, runWorkerJob } from "./canvas/rendering/worker-bridge";
import { throwIfAborted, type SchedulerPriority } from "./canvas/rendering/scheduler";

export const CANVAS_IMAGE_PREVIEW_MAX_EDGE = 768;

export function getThumbnailDimensions(width: number, height: number, maxEdge = CANVAS_IMAGE_PREVIEW_MAX_EDGE) {
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export type CreateImageThumbnailOptions = {
    quality?: number;
    signal?: AbortSignal;
    priority?: SchedulerPriority;
    naturalWidth?: number;
    naturalHeight?: number;
    timeoutMs?: number;
};

/** Existing main-thread thumbnail path, kept as the fallback when no image worker is available. */
export async function createImageThumbnailOnMainThread(blob: Blob, maxEdge = CANVAS_IMAGE_PREVIEW_MAX_EDGE, options: CreateImageThumbnailOptions = {}): Promise<Blob | undefined> {
    throwIfAborted(options.signal);
    const bitmap = await createImageBitmap(blob);
    let width: number;
    let height: number;
    let canvas: HTMLCanvasElement | undefined;
    try {
        throwIfAborted(options.signal);
        const size = getThumbnailDimensions(bitmap.width, bitmap.height, maxEdge);
        width = size.width;
        height = size.height;
        if (typeof document === "undefined") return undefined;
        canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return undefined;
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        context.drawImage(bitmap, 0, 0, width, height);
    } finally {
        bitmap.close();
    }
    throwIfAborted(options.signal);
    if (!canvas) return undefined;
    const quality = options.quality ?? 0.86;
    const { promise, resolve } = Promise.withResolvers<Blob | undefined>();
    canvas.toBlob((thumbnail) => resolve(thumbnail || undefined), "image/webp", quality);
    const result = await promise;
    throwIfAborted(options.signal);
    return result;
}

/**
 * Creates a WebP thumbnail. Uses the image worker pool (`createImageBitmap` high-quality resize +
 * OffscreenCanvas encode) and falls back to the main-thread canvas path when workers are unavailable.
 */
export async function createImageThumbnail(blob: Blob, maxEdge = CANVAS_IMAGE_PREVIEW_MAX_EDGE, options: CreateImageThumbnailOptions = {}): Promise<Blob | undefined> {
    throwIfAborted(options.signal);
    const quality = options.quality ?? 0.86;
    if (isWorkerRenderingSupported()) {
        try {
            const result = await runWorkerJob("thumbnail", {
                blob,
                maxEdge,
                quality,
                naturalWidth: options.naturalWidth,
                naturalHeight: options.naturalHeight,
            }, { signal: options.signal, priority: options.priority ?? "background", timeoutMs: options.timeoutMs });
            throwIfAborted(options.signal);
            if (result) return result;
        } catch (error) {
            if (options.signal?.aborted) throwIfAborted(options.signal);
            if (isWorkerAbortError(error)) throw error;
            // Worker crash/unsupported browser: keep the existing main-thread path working.
        }
    }
    return createImageThumbnailOnMainThread(blob, maxEdge, { ...options, quality });
}
