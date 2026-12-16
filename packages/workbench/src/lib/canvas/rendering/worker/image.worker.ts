import { applyPointOpsToRgba } from "@infinite-canvas/shared/canvas/image-ops/color";
import { segmentImageOps, type ImageOpSegment } from "@infinite-canvas/shared/canvas/image-ops/params";
import { isIdentityImageTransform, normalizeImageTransform } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageOp, ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { applyLutToRgba, type Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";
import { encodeLutCanvas, LutWebGLRenderer, renderLutWithWebGL } from "../../lut/webgl";
import { AdjustWebGLRenderer, drawOrientedImage, renderOpsStackWebGL } from "../../image-ops/render";
import { adjustUniformsForOps, hasDuplicateAdjustKinds } from "../../image-ops/shader";
import {
    createLutResolver,
    opLutKey,
    type EncodeJobPayload,
    type OpsBakeJobPayload,
    type OpsPreviewJobPayload,
    type PreviewSourcePayload,
    type TransformBakeJobPayload,
    type TransformBakeResult,
} from "../../image-ops/worker-jobs";
import type {
    LutBakeJobPayload,
    LutPreviewJobPayload,
    ThumbnailJobPayload,
    TierJobPayload,
    WorkerIncomingMessage,
    WorkerJobRequest,
    WorkerResponseMessage,
} from "../worker-bridge";

type WorkerScope = {
    addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
    postMessage(message: unknown, transfer?: Transferable[]): void;
};

const scope = self as unknown as WorkerScope;

class WorkerAbortError extends Error {
    constructor() {
        super("Aborted");
        this.name = "AbortError";
    }
}

class WorkerUnsupportedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "WorkerUnsupportedError";
    }
}

let currentJob: number | null = null;
const cancelledJobs = new Set<number>();

function isCancelled() {
    return currentJob !== null && cancelledJobs.has(currentJob);
}

function throwIfCancelled() {
    if (isCancelled()) throw new WorkerAbortError();
}

function postProgress(stage: string) {
    if (currentJob === null) return;
    const response: WorkerResponseMessage = { id: currentJob, ok: true, progress: { stage } };
    scope.postMessage(response);
}

function requireCanvasSupport() {
    if (typeof OffscreenCanvas === "undefined") throw new WorkerUnsupportedError("OffscreenCanvas is not available in the worker.");
    if (typeof createImageBitmap !== "function") throw new WorkerUnsupportedError("createImageBitmap is not available in the worker.");
}

function fitDimensions(width: number, height: number, maxEdge: number) {
    const edge = Math.max(1, Math.round(maxEdge));
    const scale = Math.min(1, edge / Math.max(1, width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function errorPayload(error: unknown) {
    if (error instanceof Error) return { name: error.name || "Error", message: error.message || "Worker job failed." };
    return { name: "Error", message: String(error) };
}

function closeBitmapLike(value: unknown) {
    if (!value || typeof value !== "object" || !("close" in value)) return;
    const close = value.close;
    if (typeof close === "function") {
        try { close.call(value); } catch { /* best effort */ }
    }
}

type ScaledBitmap = { bitmap: ImageBitmap; width: number; height: number };

async function decodeScaled(blob: Blob, maxEdge: number, naturalWidth?: number, naturalHeight?: number): Promise<ScaledBitmap> {
    requireCanvasSupport();
    throwIfCancelled();
    postProgress("decode");
    if (naturalWidth && naturalHeight && Number.isFinite(naturalWidth) && Number.isFinite(naturalHeight) && naturalWidth > 0 && naturalHeight > 0) {
        const { width, height } = fitDimensions(naturalWidth, naturalHeight, maxEdge);
        try {
            const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
            if (isCancelled()) {
                bitmap.close();
                throw new WorkerAbortError();
            }
            if (bitmap.width <= width && bitmap.height <= height) return { bitmap, width: bitmap.width, height: bitmap.height };
            // Some engines ignore resize options; discard the oversized result and decode normally.
            bitmap.close();
        } catch (error) {
            if (error instanceof WorkerAbortError || isCancelled()) throw error;
            // Fall through to decoding the full bitmap when resize options are unsupported.
        }
    }
    const full = await createImageBitmap(blob);
    if (isCancelled()) {
        full.close();
        throw new WorkerAbortError();
    }
    const { width, height } = fitDimensions(full.width, full.height, maxEdge);
    if (width >= full.width && height >= full.height) return { bitmap: full, width: full.width, height: full.height };
    try {
        postProgress("resize");
        try {
            const scaled = await createImageBitmap(full, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
            if (isCancelled()) {
                scaled.close();
                throw new WorkerAbortError();
            }
            return { bitmap: scaled, width: scaled.width, height: scaled.height };
        } catch (error) {
            if (error instanceof WorkerAbortError || isCancelled()) throw error;
            const canvas = new OffscreenCanvas(width, height);
            const context = canvas.getContext("2d");
            if (!context) throw new Error("2D canvas context is not available in the worker.");
            context.imageSmoothingEnabled = true;
            context.imageSmoothingQuality = "high";
            context.drawImage(full, 0, 0, width, height);
            throwIfCancelled();
            const bitmap = canvas.transferToImageBitmap();
            return { bitmap, width, height };
        }
    } finally {
        full.close();
    }
}

async function resizeToWebp(blob: Blob, maxEdge: number, quality: number, naturalWidth?: number, naturalHeight?: number): Promise<Blob> {
    const scaled = await decodeScaled(blob, maxEdge, naturalWidth, naturalHeight);
    try {
        throwIfCancelled();
        postProgress("encode");
        const canvas = new OffscreenCanvas(scaled.width, scaled.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("2D canvas context is not available in the worker.");
        context.drawImage(scaled.bitmap, 0, 0, scaled.width, scaled.height);
        throwIfCancelled();
        const result = await canvas.convertToBlob({ type: "image/webp", quality });
        throwIfCancelled();
        if (!result) throw new Error("Failed to encode the image.");
        return result;
    } finally {
        scaled.bitmap.close();
    }
}

type PreviewSource = { bitmap: ImageBitmap; width: number; height: number };
const PREVIEW_SOURCE_CACHE_LIMIT = 2;
const previewSources = new Map<string, PreviewSource>();

function cachePreviewSource(key: string, source: PreviewSource) {
    const existing = previewSources.get(key);
    if (existing && existing.bitmap !== source.bitmap) existing.bitmap.close();
    previewSources.delete(key);
    previewSources.set(key, source);
    while (previewSources.size > PREVIEW_SOURCE_CACHE_LIMIT) {
        const oldestKey = previewSources.keys().next().value;
        if (oldestKey === undefined) break;
        const oldest = previewSources.get(oldestKey);
        previewSources.delete(oldestKey);
        oldest?.bitmap.close();
    }
}

async function getPreviewSource(payload: PreviewSourcePayload): Promise<PreviewSource> {
    const cached = previewSources.get(payload.sourceKey);
    if (cached) {
        previewSources.delete(payload.sourceKey);
        previewSources.set(payload.sourceKey, cached);
        return cached;
    }
    if (!payload.blob) throw new Error("Missing LUT preview source image.");
    const scaled = await decodeScaled(payload.blob, payload.maxEdge ?? 768, payload.naturalWidth, payload.naturalHeight);
    try {
        throwIfCancelled();
    } catch (error) {
        scaled.bitmap.close();
        throw error;
    }
    cachePreviewSource(payload.sourceKey, scaled);
    return scaled;
}

type PreviewAdjustSlot = { canvas: OffscreenCanvas; renderer: AdjustWebGLRenderer; markUnavailable: () => void };
type PreviewLutSlot = { canvas: OffscreenCanvas; renderer: LutWebGLRenderer; markUnavailable: () => void };
type PreviewPipeline = { width: number; height: number; adjust: PreviewAdjustSlot | null; lut: PreviewLutSlot | null };

let previewPipeline: PreviewPipeline | null = null;
let previewWebGLUnavailable = false;
let opsWebGLUnavailable = false;

function disposePreviewPipeline() {
    const pipeline = previewPipeline;
    if (!pipeline) return;
    previewPipeline = null;
    pipeline.adjust?.renderer.dispose();
    pipeline.lut?.renderer.dispose();
}

function ensurePreviewPipeline(width: number, height: number): PreviewPipeline {
    if (previewPipeline && previewPipeline.width === width && previewPipeline.height === height) return previewPipeline;
    disposePreviewPipeline();
    previewPipeline = { width, height, adjust: null, lut: null };
    return previewPipeline;
}

function ensurePreviewAdjust(pipeline: PreviewPipeline): PreviewAdjustSlot {
    if (pipeline.adjust) return pipeline.adjust;
    const canvas = new OffscreenCanvas(pipeline.width, pipeline.height);
    let slot: PreviewAdjustSlot | null = null;
    const renderer = new AdjustWebGLRenderer(canvas, () => {
        if (!slot || previewPipeline?.adjust !== slot) return;
        disposePreviewPipeline();
        slot.markUnavailable();
    });
    slot = { canvas, renderer, markUnavailable: () => { opsWebGLUnavailable = true; } };
    pipeline.adjust = slot;
    return slot;
}

function ensurePreviewLut(pipeline: PreviewPipeline, lut: Lut3D, markUnavailable: () => void): PreviewLutSlot {
    if (pipeline.lut) {
        pipeline.lut.markUnavailable = markUnavailable;
        return pipeline.lut;
    }
    const canvas = new OffscreenCanvas(pipeline.width, pipeline.height);
    let slot: PreviewLutSlot | null = null;
    const renderer = new LutWebGLRenderer(canvas, lut, () => {
        if (!slot || previewPipeline?.lut !== slot) return;
        disposePreviewPipeline();
        slot.markUnavailable();
    });
    slot = { canvas, renderer, markUnavailable };
    pipeline.lut = slot;
    return slot;
}

function renderPreviewCpu(source: PreviewSource, lut: Lut3D | undefined, mix: number): ImageBitmap {
    const canvas = new OffscreenCanvas(source.width, source.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("2D canvas context is not available in the worker.");
    context.drawImage(source.bitmap, 0, 0);
    if (lut && mix > 0) {
        throwIfCancelled();
        const imageData = context.getImageData(0, 0, source.width, source.height);
        throwIfCancelled();
        applyLutToRgba(imageData.data, lut, mix);
        throwIfCancelled();
        context.putImageData(imageData, 0, 0);
    }
    throwIfCancelled();
    return canvas.transferToImageBitmap();
}

function renderPreviewBitmap(source: PreviewSource, lut: Lut3D | undefined, mix: number): ImageBitmap {
    requireCanvasSupport();
    throwIfCancelled();
    if (!lut || mix <= 0) return renderPreviewCpu(source, undefined, 0);
    if (!previewWebGLUnavailable) {
        try {
            const pipeline = ensurePreviewPipeline(source.width, source.height);
            // Context loss only resets the pipeline for LUT previews (render errors mark the fallback below).
            const active = ensurePreviewLut(pipeline, lut, () => {});
            active.renderer.setLut(lut);
            active.renderer.setSource(source.bitmap, source.width, source.height);
            active.renderer.render(mix);
            throwIfCancelled();
            const scratch = new OffscreenCanvas(source.width, source.height);
            const context = scratch.getContext("2d");
            if (!context) throw new Error("2D canvas context is not available in the worker.");
            context.drawImage(active.canvas, 0, 0);
            throwIfCancelled();
            return scratch.transferToImageBitmap();
        } catch (error) {
            if (error instanceof WorkerAbortError) throw error;
            disposePreviewPipeline();
            previewWebGLUnavailable = true;
        }
    }
    return renderPreviewCpu(source, lut, mix);
}

async function renderLutPreview(payload: LutPreviewJobPayload): Promise<ImageBitmap> {
    requireCanvasSupport();
    const source = await getPreviewSource(payload);
    throwIfCancelled();
    postProgress("render");
    const lut = payload.lut ?? undefined;
    const mix = Math.min(1, Math.max(0, payload.mix));
    const bitmap = renderPreviewBitmap(source, lut, mix);
    try {
        throwIfCancelled();
        return bitmap;
    } catch (error) {
        bitmap.close();
        throw error;
    }
}

async function renderLutBake(payload: LutBakeJobPayload): Promise<Blob> {
    requireCanvasSupport();
    let bitmap = payload.bitmap;
    if (!bitmap) {
        if (!payload.blob) throw new Error("Missing image for LUT processing.");
        postProgress("decode");
        const decoded = await createImageBitmap(payload.blob);
        if (isCancelled()) {
            decoded.close();
            throw new WorkerAbortError();
        }
        bitmap = decoded;
    }
    const width = bitmap.width;
    const height = bitmap.height;
    try {
        throwIfCancelled();
        postProgress("render");
        const canvas = new OffscreenCanvas(width, height);
        try {
            const blob = await renderLutWithWebGL(bitmap, payload.lut, payload.mix, { canvas });
            throwIfCancelled();
            return blob;
        } catch (error) {
            if (error instanceof WorkerAbortError) throw error;
            throwIfCancelled();
            // CPU fallback inside the worker: OffscreenCanvas 2D + applyLutToRgba.
            const fallback = new OffscreenCanvas(width, height);
            const context = fallback.getContext("2d");
            if (!context) throw new Error("Image processing is not available in this browser.");
            context.drawImage(bitmap, 0, 0);
            throwIfCancelled();
            let imageData: ImageData;
            try {
                imageData = context.getImageData(0, 0, width, height);
            } catch {
                throw new Error("The image is too large to process without WebGL2 support.");
            }
            throwIfCancelled();
            applyLutToRgba(imageData.data, payload.lut, payload.mix);
            throwIfCancelled();
            context.putImageData(imageData, 0, 0);
            postProgress("encode");
            const blob = await encodeLutCanvas(fallback, "image/png");
            throwIfCancelled();
            return blob;
        }
    } finally {
        bitmap.close();
    }
}

function copyCanvasToPreviewBitmap(canvas: HTMLCanvasElement | OffscreenCanvas, width: number, height: number): ImageBitmap {
    const scratch = new OffscreenCanvas(width, height);
    const context = scratch.getContext("2d");
    if (!context) throw new Error("2D canvas context is not available in the worker.");
    context.drawImage(canvas, 0, 0);
    return scratch.transferToImageBitmap();
}

function copyImageToPreviewBitmap(bitmap: ImageBitmap, width: number, height: number): ImageBitmap {
    const scratch = new OffscreenCanvas(width, height);
    const context = scratch.getContext("2d");
    if (!context) throw new Error("2D canvas context is not available in the worker.");
    context.drawImage(bitmap, 0, 0);
    return scratch.transferToImageBitmap();
}

function orientWorkerSource(bitmap: ImageBitmap, width: number, height: number, transform: Partial<ImageTransform> | null | undefined): PreviewSource & { owned: boolean } {
    const normalized = normalizeImageTransform(transform);
    if (isIdentityImageTransform(normalized)) return { bitmap, width, height, owned: false };
    const oriented = drawOrientedImage(bitmap, width, height, normalized);
    if (!(oriented.canvas instanceof OffscreenCanvas)) throw new Error("OffscreenCanvas is required in the worker.");
    const orientedBitmap = oriented.canvas.transferToImageBitmap();
    return { bitmap: orientedBitmap, width: oriented.width, height: oriented.height, owned: true };
}

function segmentsNeedCpuFallback(segments: readonly ImageOpSegment[]): boolean {
    for (const segment of segments) {
        if (segment.kind === "adjust" && hasDuplicateAdjustKinds(segment.ops)) return true;
    }
    return false;
}

function resolveSegmentsWebGL(segments: readonly ImageOpSegment[], resolvedLuts: Record<string, Lut3D> | undefined) {
    const resolveLut = createLutResolver(resolvedLuts);
    for (const segment of segments) {
        if (segment.kind === "lut" && !resolveLut(segment.op.lut)) throw new Error("Unresolved LUT reference in image op stack.");
    }
    return resolveLut;
}

function renderOpsPreviewCpu(source: PreviewSource, ops: readonly ImageOp[], resolvedLuts?: Record<string, Lut3D>): ImageBitmap {
    const canvas = new OffscreenCanvas(source.width, source.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("2D canvas context is not available in the worker.");
    context.drawImage(source.bitmap, 0, 0);
    if (ops.length) {
        throwIfCancelled();
        const imageData = context.getImageData(0, 0, source.width, source.height);
        throwIfCancelled();
        applyPointOpsToRgba(imageData.data, ops, { width: source.width, height: source.height, resolveLut: createLutResolver(resolvedLuts) });
        throwIfCancelled();
        context.putImageData(imageData, 0, 0);
    }
    throwIfCancelled();
    return canvas.transferToImageBitmap();
}

function renderOpsPreviewBitmap(source: PreviewSource, ops: readonly ImageOp[], resolvedLuts?: Record<string, Lut3D>): ImageBitmap {
    requireCanvasSupport();
    throwIfCancelled();
    const segments = segmentImageOps(ops);
    if (!segments.length) {
        throwIfCancelled();
        return copyImageToPreviewBitmap(source.bitmap, source.width, source.height);
    }
    const resolveLut = resolveSegmentsWebGL(segments, resolvedLuts);
    if (!opsWebGLUnavailable && !segmentsNeedCpuFallback(segments)) {
        try {
            const pipeline = ensurePreviewPipeline(source.width, source.height);
            let currentSource: ImageBitmap | OffscreenCanvas = source.bitmap;
            let currentCanvas: OffscreenCanvas | null = null;
            for (const segment of segments) {
                throwIfCancelled();
                if (segment.kind === "adjust") {
                    const slot = ensurePreviewAdjust(pipeline);
                    slot.markUnavailable = () => { opsWebGLUnavailable = true; };
                    slot.renderer.setSource(currentSource, source.width, source.height);
                    slot.renderer.render(adjustUniformsForOps(segment.ops));
                    currentSource = slot.canvas;
                    currentCanvas = slot.canvas;
                } else {
                    const lut = resolveLut(segment.op.lut);
                    if (!lut) throw new Error("Unresolved LUT reference in image op stack.");
                    const slot = ensurePreviewLut(pipeline, lut, () => { opsWebGLUnavailable = true; });
                    let snapshot: ImageBitmap | null = null;
                    let input: ImageBitmap | OffscreenCanvas = currentSource;
                    if (input === slot.canvas) {
                        // Consecutive LUT passes share one canvas; snapshot so the upload never reads its own target.
                        snapshot = copyCanvasToPreviewBitmap(slot.canvas, source.width, source.height);
                        input = snapshot;
                    }
                    try {
                        slot.renderer.setLut(lut);
                        slot.renderer.setSource(input as ImageBitmap, source.width, source.height);
                        slot.renderer.render(segment.op.mix);
                    } finally {
                        snapshot?.close();
                    }
                    currentSource = slot.canvas;
                    currentCanvas = slot.canvas;
                }
            }
            const finalCanvas = currentCanvas;
            if (!finalCanvas) throw new Error("No image ops to render.");
            throwIfCancelled();
            const bitmap = copyCanvasToPreviewBitmap(finalCanvas, source.width, source.height);
            try {
                throwIfCancelled();
                return bitmap;
            } catch (error) {
                bitmap.close();
                throw error;
            }
        } catch (error) {
            if (error instanceof WorkerAbortError || isCancelled()) throw error;
            disposePreviewPipeline();
            opsWebGLUnavailable = true;
        }
    }
    return renderOpsPreviewCpu(source, ops, resolvedLuts);
}

async function renderOpsPreviewJob(payload: OpsPreviewJobPayload): Promise<ImageBitmap> {
    requireCanvasSupport();
    const source = await getPreviewSource(payload);
    throwIfCancelled();
    postProgress("render");
    const oriented = orientWorkerSource(source.bitmap, source.width, source.height, payload.sourceTransform);
    try {
        throwIfCancelled();
        const bitmap = renderOpsPreviewBitmap(
            { bitmap: oriented.bitmap, width: oriented.width, height: oriented.height },
            payload.ops ?? [],
            payload.resolvedLuts,
        );
        try {
            throwIfCancelled();
            return bitmap;
        } catch (error) {
            bitmap.close();
            throw error;
        }
    } finally {
        if (oriented.owned) oriented.bitmap.close();
    }
}

async function renderOpsBakeJob(payload: OpsBakeJobPayload): Promise<Blob> {
    let bitmap: ImageBitmap | null = payload.bitmap ?? null;
    let ownsBitmap = bitmap !== null;
    try {
        requireCanvasSupport();
        throwIfCancelled();
        if (!bitmap) {
            if (!payload.blob) throw new Error("Missing image for processing.");
            postProgress("decode");
            bitmap = await createImageBitmap(payload.blob);
            ownsBitmap = true;
            throwIfCancelled();
        }
        const input = bitmap;
        const transform = normalizeImageTransform(payload.sourceTransform);
        let source: ImageBitmap | HTMLCanvasElement | OffscreenCanvas = input;
        let width = input.width;
        let height = input.height;
        let orientedBitmap: ImageBitmap | null = null;
        if (!isIdentityImageTransform(transform)) {
            const oriented = drawOrientedImage(input, input.width, input.height, transform);
            if (!(oriented.canvas instanceof OffscreenCanvas)) throw new Error("OffscreenCanvas is required in the worker.");
            orientedBitmap = oriented.canvas.transferToImageBitmap();
            source = orientedBitmap;
            width = oriented.width;
            height = oriented.height;
        }
        try {
            const ops = payload.ops ?? [];
            const segments = segmentImageOps(ops);
            const needsCpu = segmentsNeedCpuFallback(segments);
            const resolveLut = segments.length ? resolveSegmentsWebGL(segments, payload.resolvedLuts) : undefined;
            if (segments.length && !needsCpu && !opsWebGLUnavailable && resolveLut) {
                let contextLost = false;
                try {
                    postProgress("render");
                    const pipeline = renderOpsStackWebGL(source, width, height, segments, {
                        resolveLut,
                        checkAborted: throwIfCancelled,
                        onContextLost: () => {
                            contextLost = true;
                            opsWebGLUnavailable = true;
                        },
                    });
                    try {
                        throwIfCancelled();
                        postProgress("encode");
                        const blob = await encodeLutCanvas(pipeline.canvas, "image/png");
                        throwIfCancelled();
                        if (contextLost) throw new Error("WebGL2 context was lost while rendering.");
                        return blob;
                    } finally {
                        pipeline.dispose();
                    }
                } catch (error) {
                    if (error instanceof WorkerAbortError || isCancelled()) throw error;
                    opsWebGLUnavailable = true;
                }
            }
            // Worker CPU fallback (duplicate kinds, no WebGL2, context loss or oversized textures).
            postProgress("render");
            const canvas = new OffscreenCanvas(width, height);
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Image processing is not available in this browser.");
            context.drawImage(source, 0, 0, width, height);
            throwIfCancelled();
            if (ops.length) {
                let imageData: ImageData;
                try {
                    imageData = context.getImageData(0, 0, width, height);
                } catch {
                    throw new Error("The image is too large to process without WebGL2 support.");
                }
                throwIfCancelled();
                applyPointOpsToRgba(imageData.data, ops, { width, height, resolveLut: createLutResolver(payload.resolvedLuts) });
                throwIfCancelled();
                context.putImageData(imageData, 0, 0);
            }
            postProgress("encode");
            const blob = await encodeLutCanvas(canvas, "image/png");
            throwIfCancelled();
            return blob;
        } finally {
            orientedBitmap?.close();
        }
    } finally {
        if (ownsBitmap && bitmap) bitmap.close();
    }
}

async function renderEncodeJob(payload: EncodeJobPayload): Promise<Blob> {
    let bitmap: ImageBitmap | null = payload.bitmap ?? null;
    let ownsBitmap = bitmap !== null;
    try {
        requireCanvasSupport();
        throwIfCancelled();
        if (!bitmap) {
            if (!payload.blob) throw new Error("Missing image for encoding.");
            postProgress("decode");
            try {
                bitmap = await createImageBitmap(payload.blob, { resizeWidth: payload.width, resizeHeight: payload.height, resizeQuality: "high" });
                ownsBitmap = true;
                throwIfCancelled();
            } catch (error) {
                if (ownsBitmap || error instanceof WorkerAbortError || isCancelled()) throw error;
                bitmap = await createImageBitmap(payload.blob);
                ownsBitmap = true;
                throwIfCancelled();
            }
        }
        const input = bitmap;
        postProgress("encode");
        const canvas = new OffscreenCanvas(payload.width, payload.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("2D canvas context is not available in the worker.");
        if (payload.mimeType === "image/jpeg") {
            context.fillStyle = "#ffffff";
            if (payload.background) context.fillStyle = payload.background;
            context.fillRect(0, 0, payload.width, payload.height);
        }
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        context.drawImage(input, 0, 0, payload.width, payload.height);
        throwIfCancelled();
        const options: { type: string; quality?: number } = payload.mimeType === "image/png" || payload.quality === undefined
            ? { type: payload.mimeType }
            : { type: payload.mimeType, quality: payload.quality };
        const blob = await canvas.convertToBlob(options);
        throwIfCancelled();
        if (!blob) throw new Error("Failed to encode the image.");
        return blob;
    } finally {
        if (ownsBitmap && bitmap) bitmap.close();
    }
}

async function renderTransformBakeJob(payload: TransformBakeJobPayload): Promise<TransformBakeResult> {
    let bitmap: ImageBitmap | null = payload.bitmap ?? null;
    let ownsBitmap = bitmap !== null;
    try {
        requireCanvasSupport();
        throwIfCancelled();
        if (!bitmap) {
            if (!payload.blob) throw new Error("Missing image for transform.");
            postProgress("decode");
            bitmap = await createImageBitmap(payload.blob);
            ownsBitmap = true;
            throwIfCancelled();
        }
        const input = bitmap;
        postProgress("render");
        const oriented = drawOrientedImage(input, input.width, input.height, normalizeImageTransform(payload.transform));
        throwIfCancelled();
        postProgress("encode");
        const blob = await encodeLutCanvas(oriented.canvas, "image/png");
        throwIfCancelled();
        return { blob, width: oriented.width, height: oriented.height, mimeType: "image/png" };
    } finally {
        if (ownsBitmap && bitmap) bitmap.close();
    }
}

async function executeJob(request: WorkerJobRequest): Promise<unknown> {
    switch (request.kind) {
        case "thumbnail": {
            const payload = request.payload as ThumbnailJobPayload;
            return resizeToWebp(payload.blob, payload.maxEdge ?? 768, payload.quality ?? 0.86, payload.naturalWidth, payload.naturalHeight);
        }
        case "tier": {
            const payload = request.payload as TierJobPayload;
            return resizeToWebp(payload.blob, payload.edge, payload.quality ?? 0.82, payload.naturalWidth, payload.naturalHeight);
        }
        case "lut-preview":
            return renderLutPreview(request.payload as LutPreviewJobPayload);
        case "lut-bake":
            return renderLutBake(request.payload as LutBakeJobPayload);
        case "ops-preview":
            return renderOpsPreviewJob(request.payload as OpsPreviewJobPayload);
        case "ops-bake":
            return renderOpsBakeJob(request.payload as OpsBakeJobPayload);
        case "encode":
            return renderEncodeJob(request.payload as EncodeJobPayload);
        case "transform-bake":
            return renderTransformBakeJob(request.payload as TransformBakeJobPayload);
        default:
            throw new Error("Unknown image worker job kind.");
    }
}

function closeTransferredBitmap(request: WorkerJobRequest) {
    if (request.kind !== "lut-bake" && request.kind !== "ops-bake" && request.kind !== "encode" && request.kind !== "transform-bake") return;
    const payload = request.payload;
    if (!payload || typeof payload !== "object" || !("bitmap" in payload)) return;
    closeBitmapLike(payload.bitmap);
}

async function handleJob(request: WorkerJobRequest) {
    currentJob = request.id;
    try {
        if (isCancelled()) {
            closeTransferredBitmap(request);
            throw new WorkerAbortError();
        }
        const result = await executeJob(request);
        if (isCancelled()) {
            closeBitmapLike(result);
            throw new WorkerAbortError();
        }
        const transfer = (request.kind === "lut-preview" || request.kind === "ops-preview") && result ? [result as ImageBitmap] : [];
        const response: WorkerResponseMessage = { id: request.id, ok: true, result };
        scope.postMessage(response, transfer);
    } catch (error) {
        const response: WorkerResponseMessage = { id: request.id, ok: false, error: errorPayload(error) };
        scope.postMessage(response);
    } finally {
        cancelledJobs.delete(request.id);
        if (currentJob === request.id) currentJob = null;
    }
}

let jobChain: Promise<void> = Promise.resolve();

scope.addEventListener("message", (event) => {
    const message = event.data as WorkerIncomingMessage | null | undefined;
    if (!message || typeof message !== "object") return;
    if (message.kind === "cancel") {
        const target = message.payload?.targetId;
        if (typeof target === "number") cancelledJobs.add(target);
        return;
    }
    jobChain = jobChain.then(() => handleJob(message)).catch(() => {});
});
