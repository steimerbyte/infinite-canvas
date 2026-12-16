import { imageExportMimeType, normalizeExportSpec, resolveExportDimensions } from "@infinite-canvas/shared/canvas/image-ops/export-spec";
import type { ImageExportSpec } from "@infinite-canvas/shared/canvas/image-ops/types";
import { throwIfAborted } from "../rendering/scheduler";
import { isWorkerAbortError, isWorkerRenderingSupported, runWorkerJob } from "../rendering/worker-bridge";
import type { EncodeJobPayload } from "./worker-jobs";

export type EncodedImage = { blob: Blob; width: number; height: number; mimeType: string };
export type EncodeImageOptions = { signal?: AbortSignal; sourceWidth?: number; sourceHeight?: number };

async function decodeSourceDimensions(blob: Blob, signal?: AbortSignal): Promise<{ width: number; height: number }> {
    if (typeof createImageBitmap !== "function") throw new Error("Image decoding is not available in this browser.");
    const bitmap = await createImageBitmap(blob);
    try {
        throwIfAborted(signal);
        return { width: bitmap.width, height: bitmap.height };
    } finally {
        bitmap.close();
    }
}

function finalizeEncodedBlob(blob: Blob, mimeType: string): Blob {
    if (!blob.type) return new Blob([blob], { type: mimeType });
    if (blob.type === mimeType) return blob;
    throw new Error(`Image encoding as ${mimeType} is not supported in this browser (got ${blob.type}).`);
}

function createEncodeCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
    if (typeof document !== "undefined") {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        return canvas;
    }
    throw new Error("Image encoding is not available in this browser.");
}

async function encodeCanvasBlob(canvas: OffscreenCanvas | HTMLCanvasElement, mimeType: string, quality: number | undefined): Promise<Blob | null> {
    if (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas) {
        return canvas.convertToBlob(mimeType === "image/png" || quality === undefined ? { type: mimeType } : { type: mimeType, quality });
    }
    const element = canvas as HTMLCanvasElement;
    const { promise, resolve } = Promise.withResolvers<Blob | null>();
    element.toBlob((result) => resolve(result), mimeType, quality);
    return promise;
}

async function encodeOnMainThread(
    source: Blob | ImageBitmap,
    width: number,
    height: number,
    mimeType: string,
    quality: number | undefined,
    background: string,
    signal?: AbortSignal,
): Promise<Blob> {
    throwIfAborted(signal);
    const isBlob = source instanceof Blob;
    let bitmap: ImageBitmap | null = null;
    let ownsBitmap = false;
    let drawSource: CanvasImageSource;
    if (isBlob) {
        if (typeof createImageBitmap !== "function") throw new Error("Image decoding is not available in this browser.");
        try {
            bitmap = await createImageBitmap(source, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
        } catch {
            throwIfAborted(signal);
            bitmap = await createImageBitmap(source);
        }
        ownsBitmap = true;
        if (signal?.aborted) {
            bitmap.close();
            throwIfAborted(signal);
        }
        drawSource = bitmap;
    } else {
        drawSource = source;
    }
    try {
        throwIfAborted(signal);
        const canvas = createEncodeCanvas(width, height);
        const context = typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas
            ? canvas.getContext("2d")
            : (canvas as HTMLCanvasElement).getContext("2d");
        if (!context) throw new Error("2D canvas context is not available.");
        if (mimeType === "image/jpeg") {
            context.fillStyle = "#ffffff";
            if (background) context.fillStyle = background;
            context.fillRect(0, 0, width, height);
        }
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        context.drawImage(drawSource, 0, 0, width, height);
        throwIfAborted(signal);
        const blob = await encodeCanvasBlob(canvas, mimeType, mimeType === "image/png" ? undefined : quality);
        throwIfAborted(signal);
        if (!blob) throw new Error("Failed to encode the image.");
        return blob;
    } finally {
        if (ownsBitmap) bitmap?.close();
    }
}

/**
 * Encode/scale a source image according to a shared export spec. Normalizes the spec (source MIME is
 * the default format), enforces the shared export limits without clamping, scales with high-quality
 * resampling, composites JPEG over the spec background (default white), and runs in the image worker
 * when available (main-thread fallback otherwise). Abortable via `options.signal`.
 */
export async function encodeImageBlob(
    source: Blob | ImageBitmap,
    spec: ImageExportSpec,
    options: EncodeImageOptions = {},
): Promise<EncodedImage> {
    const { signal } = options;
    throwIfAborted(signal);
    const isBlob = source instanceof Blob;
    const normalized = normalizeExportSpec(spec, isBlob ? source.type : "");
    const mimeType = imageExportMimeType(normalized.format);

    let naturalWidth: number;
    let naturalHeight: number;
    if (!isBlob) {
        naturalWidth = options.sourceWidth ?? source.width;
        naturalHeight = options.sourceHeight ?? source.height;
    } else if (typeof options.sourceWidth === "number" && typeof options.sourceHeight === "number") {
        naturalWidth = options.sourceWidth;
        naturalHeight = options.sourceHeight;
    } else {
        const measured = await decodeSourceDimensions(source, signal);
        naturalWidth = options.sourceWidth ?? measured.width;
        naturalHeight = options.sourceHeight ?? measured.height;
    }
    const { width, height } = resolveExportDimensions(naturalWidth, naturalHeight, normalized.scale);

    const common = {
        width,
        height,
        mimeType,
        quality: normalized.quality,
        background: normalized.background,
    };
    if (isWorkerRenderingSupported() && typeof OffscreenCanvas !== "undefined") {
        try {
            const payload: EncodeJobPayload = isBlob ? { blob: source, ...common } : { bitmap: source, ...common };
            const blob = await runWorkerJob("encode", payload, { signal, priority: "background" });
            throwIfAborted(signal);
            return { blob: finalizeEncodedBlob(blob, mimeType), width, height, mimeType };
        } catch (error) {
            throwIfAborted(signal);
            if (isWorkerAbortError(error)) throw error;
            // A transferred ImageBitmap is detached; only fall back when the source is still usable.
            if (!isBlob && (source as ImageBitmap).width <= 0) throw error;
            // Otherwise fall through to the main-thread encoder.
        }
    }
    const blob = await encodeOnMainThread(source, width, height, mimeType, normalized.quality, normalized.background, signal);
    return { blob: finalizeEncodedBlob(blob, mimeType), width, height, mimeType };
}
