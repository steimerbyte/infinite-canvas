import { applyPointOpsToRgba } from "@infinite-canvas/shared/canvas/image-ops/color";
import type { CanvasLutReference, ImageOp, ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { isIdentityImageTransform, normalizeImageTransform } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";
import { createLutCanvas, encodeLutCanvas, getLut2DContext } from "../lut/webgl";
import { resolveLutReference } from "../lut/storage";
import { isAbortError, throwIfAborted, type SchedulerPriority } from "../rendering/scheduler";
import { isWorkerAbortError, isWorkerRenderingSupported, runWorkerJob } from "../rendering/worker-bridge";
import { drawOrientedImage } from "./render";
import { OPS_PREVIEW_MAX_EDGE, PROCESSED_IMAGE_MIME_TYPE, createLutResolver, opLutKey, type OpsPreviewJobPayload } from "./worker-jobs";

/** Resolve every distinct LUT reference in an op stack into worker-serializable LUT data. */
export async function resolveOpsLuts(ops: readonly ImageOp[], signal?: AbortSignal): Promise<Record<string, Lut3D>> {
    const unique = new Map<string, CanvasLutReference>();
    for (const op of ops) {
        if (op.kind !== "lut") continue;
        const key = opLutKey(op.lut);
        if (!unique.has(key)) unique.set(key, op.lut);
    }
    if (!unique.size) return {};
    const entries = await Promise.all([...unique].map(async ([key, reference]) => [key, await resolveLutReference(reference, signal)] as const));
    throwIfAborted(signal);
    return Object.fromEntries(entries);
}

export type OpsPreviewInput = {
    sourceKey: string;
    blob: Blob;
    naturalWidth?: number;
    naturalHeight?: number;
    ops: readonly ImageOp[];
    sourceTransform?: Partial<ImageTransform> | null;
    resolvedLuts?: Record<string, Lut3D>;
    maxEdge?: number;
};

export type OpsPreviewOptions = {
    signal?: AbortSignal;
    key?: string;
    affinityKey?: string;
    priority?: SchedulerPriority;
};

/** Render a bounded ops preview (default 768px) in the image worker (WebGL2 with CPU fallback inside the worker). */
export async function renderOpsPreviewInWorker(input: OpsPreviewInput, options: OpsPreviewOptions = {}): Promise<ImageBitmap> {
    const payload: OpsPreviewJobPayload = {
        sourceKey: input.sourceKey,
        blob: input.blob,
        naturalWidth: input.naturalWidth,
        naturalHeight: input.naturalHeight,
        ops: [...input.ops],
        sourceTransform: input.sourceTransform ?? null,
        resolvedLuts: input.resolvedLuts,
        maxEdge: input.maxEdge ?? OPS_PREVIEW_MAX_EDGE,
    };
    return runWorkerJob("ops-preview", payload, {
        signal: options.signal,
        priority: options.priority ?? "interactive",
        key: options.key,
        affinityKey: options.affinityKey ?? `lut-source:${input.sourceKey}`,
    });
}

async function decodeScaledPreview(
    blob: Blob,
    maxEdge: number,
    naturalWidth: number | undefined,
    naturalHeight: number | undefined,
    signal?: AbortSignal,
): Promise<{ bitmap: ImageBitmap; width: number; height: number }> {
    throwIfAborted(signal);
    if (typeof createImageBitmap !== "function") throw new Error("Image decoding is not available in this browser.");
    const edge = Math.max(1, Math.round(maxEdge));
    if (naturalWidth && naturalHeight && naturalWidth > 0 && naturalHeight > 0) {
        const scale = Math.min(1, edge / Math.max(1, naturalWidth, naturalHeight));
        if (scale < 1) {
            const width = Math.max(1, Math.round(naturalWidth * scale));
            const height = Math.max(1, Math.round(naturalHeight * scale));
            try {
                const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
                if (signal?.aborted) {
                    bitmap.close();
                    throwIfAborted(signal);
                }
                return { bitmap, width: bitmap.width, height: bitmap.height };
            } catch (error) {
                if (signal?.aborted || isAbortError(error)) throw error;
                // Fall through to full decode when resize options are unsupported.
            }
        }
    }
    const full = await createImageBitmap(blob);
    if (signal?.aborted) {
        full.close();
        throwIfAborted(signal);
    }
    const scale = Math.min(1, edge / Math.max(1, full.width, full.height));
    if (scale >= 1) return { bitmap: full, width: full.width, height: full.height };
    const width = Math.max(1, Math.round(full.width * scale));
    const height = Math.max(1, Math.round(full.height * scale));
    try {
        try {
            const scaled = await createImageBitmap(full, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
            if (signal?.aborted) {
                scaled.close();
                throwIfAborted(signal);
            }
            return { bitmap: scaled, width: scaled.width, height: scaled.height };
        } catch (error) {
            if (signal?.aborted || isAbortError(error)) throw error;
            const canvas = createLutCanvas(width, height, true);
            const context = getLut2DContext(canvas);
            if (!context) throw new Error("2D canvas context is not available.");
            context.imageSmoothingEnabled = true;
            context.imageSmoothingQuality = "high";
            context.drawImage(full, 0, 0, width, height);
            const bitmap = await createImageBitmap(canvas);
            if (signal?.aborted) {
                bitmap.close();
                throwIfAborted(signal);
            }
            return { bitmap, width: bitmap.width, height: bitmap.height };
        }
    } finally {
        full.close();
    }
}

/** Main-thread fallback preview: decode/scale/orient + shared CPU op pipeline, aborted via signal. */
export async function renderOpsPreviewOnMainThread(input: OpsPreviewInput, options: { signal?: AbortSignal } = {}): Promise<ImageBitmap> {
    const { signal } = options;
    throwIfAborted(signal);
    const decoded = await decodeScaledPreview(input.blob, input.maxEdge ?? OPS_PREVIEW_MAX_EDGE, input.naturalWidth, input.naturalHeight, signal);
    let orientedBitmap: ImageBitmap | null = null;
    try {
        throwIfAborted(signal);
        let source: CanvasImageSource = decoded.bitmap;
        let width = decoded.width;
        let height = decoded.height;
        const transform = normalizeImageTransform(input.sourceTransform);
        if (!isIdentityImageTransform(transform)) {
            const oriented = drawOrientedImage(decoded.bitmap, decoded.width, decoded.height, transform);
            throwIfAborted(signal);
            orientedBitmap = await createImageBitmap(oriented.canvas);
            if (signal?.aborted) throwIfAborted(signal);
            source = orientedBitmap;
            width = oriented.width;
            height = oriented.height;
        }
        const ops = [...input.ops];
        const canvas = createLutCanvas(width, height, true);
        const context = getLut2DContext(canvas);
        if (!context) throw new Error("Image processing is not available in this browser.");
        context.drawImage(source, 0, 0, width, height);
        throwIfAborted(signal);
        if (ops.length) {
            const imageData = context.getImageData(0, 0, width, height);
            throwIfAborted(signal);
            applyPointOpsToRgba(imageData.data, ops, { width, height, resolveLut: createLutResolver(input.resolvedLuts) });
            throwIfAborted(signal);
            context.putImageData(imageData, 0, 0);
        }
        const bitmap = await createImageBitmap(canvas);
        if (signal?.aborted) {
            bitmap.close();
            throwIfAborted(signal);
        }
        return bitmap;
    } finally {
        decoded.bitmap.close();
        orientedBitmap?.close();
    }
}

/** Worker-first preview with main-thread CPU fallback for environments without Web Workers/OffscreenCanvas. */
export async function renderOpsPreview(input: OpsPreviewInput, options: OpsPreviewOptions = {}): Promise<ImageBitmap> {
    if (isWorkerRenderingSupported() && typeof OffscreenCanvas !== "undefined") {
        try {
            return await renderOpsPreviewInWorker(input, options);
        } catch (error) {
            throwIfAborted(options.signal);
            if (isAbortError(error) || isWorkerAbortError(error)) throw error;
            // Worker unavailable/crashed: fall back to the cancellable main-thread CPU preview.
        }
    }
    return renderOpsPreviewOnMainThread(input, options);
}

export type OpsBakeOptions = {
    signal: AbortSignal;
    sourceTransform?: Partial<ImageTransform> | null;
    resolvedLuts?: Record<string, Lut3D>;
};

async function bakeOpsOnMainThread(blob: Blob, ops: readonly ImageOp[], options: OpsBakeOptions): Promise<Blob> {
    const { signal } = options;
    throwIfAborted(signal);
    if (typeof createImageBitmap !== "function") throw new Error("Image decoding is not available in this browser.");
    const bitmap = await createImageBitmap(blob);
    try {
        throwIfAborted(signal);
        const transform = normalizeImageTransform(options.sourceTransform);
        let source: CanvasImageSource = bitmap;
        let width = bitmap.width;
        let height = bitmap.height;
        if (!isIdentityImageTransform(transform)) {
            const oriented = drawOrientedImage(bitmap, bitmap.width, bitmap.height, transform);
            throwIfAborted(signal);
            source = oriented.canvas;
            width = oriented.width;
            height = oriented.height;
        }
        const canvas = createLutCanvas(width, height, true);
        const context = getLut2DContext(canvas);
        if (!context) throw new Error("Image processing is not available in this browser.");
        context.drawImage(source, 0, 0, width, height);
        throwIfAborted(signal);
        let imageData: ImageData;
        try {
            imageData = context.getImageData(0, 0, width, height);
        } catch {
            throw new Error("The image is too large to process without WebGL2 support.");
        }
        throwIfAborted(signal);
        applyPointOpsToRgba(imageData.data, ops, { width, height, resolveLut: createLutResolver(options.resolvedLuts) });
        throwIfAborted(signal);
        context.putImageData(imageData, 0, 0);
        const result = await encodeLutCanvas(canvas, PROCESSED_IMAGE_MIME_TYPE);
        throwIfAborted(signal);
        return result;
    } finally {
        bitmap.close();
    }
}

/**
 * Full-resolution op-stack bake to PNG. The worker decodes the source, applies the upstream
 * imageTransform first (pure 90-degree permutation), then the segmented ops (WebGL2 with worker CPU
 * fallback). Environment failures fall back to the cancellable main-thread CPU path.
 */
export async function bakeOpsFromBlob(blob: Blob, ops: readonly ImageOp[], options: OpsBakeOptions): Promise<Blob> {
    const { signal } = options;
    throwIfAborted(signal);
    const normalizedOps = [...ops];
    if (isWorkerRenderingSupported() && typeof OffscreenCanvas !== "undefined") {
        try {
            const result = await runWorkerJob("ops-bake", {
                blob,
                ops: normalizedOps,
                sourceTransform: options.sourceTransform ?? null,
                resolvedLuts: options.resolvedLuts,
            }, { signal, priority: "interactive" });
            throwIfAborted(signal);
            return result;
        } catch (error) {
            throwIfAborted(signal);
            if (isAbortError(error) || isWorkerAbortError(error)) throw error;
            // Worker unavailable/crashed: fall back to the main-thread CPU path.
        }
    }
    return bakeOpsOnMainThread(blob, normalizedOps, options);
}
