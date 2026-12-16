import type { CanvasNodeResource, CanvasSnapshot, ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { applyLutToRgba, LutParseError, type Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";
import type { CanvasLutReference } from "@infinite-canvas/shared/canvas/schema/canvas";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";
import { canvasNeighbors } from "@workbench/lib/canvas/graph-index";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { readImageBlob } from "@workbench/services/image-storage";
import { isAbortError, type SchedulerPriority } from "@workbench/lib/canvas/rendering/scheduler";
import { isWorkerRenderingSupported, runWorkerJob } from "@workbench/lib/canvas/rendering/worker-bridge";
import { createLutCanvas, encodeLutCanvas, getLut2DContext, renderLutWithWebGL } from "./webgl";

export const PREVIEW_MAX_EDGE = 768;

export type ProcessingImageSource = {
    node: ReadonlyCanvasNode;
    resource: CanvasNodeResource & { kind: "image"; signal?: AbortSignal };
};

/** First connected upstream image in connection order. */
export function findImageUpstream(graph: Pick<CanvasSnapshot, "nodes" | "connections">, nodeId: string, scope: ScopeBinding | null | undefined): ProcessingImageSource | null {
    if (!scope) return null;
    for (const node of canvasNeighbors(graph, nodeId, "upstream", "connection")) {
        if (scope.signal.aborted) return null;
        try {
            const resource = readNodeResource(node, "execute", scope);
            if (resource?.kind === "image" && (resource.storageKey || resource.url)) return { node, resource: { kind: "image", storageKey: resource.storageKey, url: resource.url, signal: resource.signal } };
        } catch {
            if (scope.signal.aborted) return null;
        }
    }
    return null;
}

export function processingSignature(input: { sourceNodeId: string; storageKey?: string; url?: string; lut: CanvasLutReference; lutMix: number }) {
    return JSON.stringify([input.sourceNodeId, input.storageKey ?? "", input.url ?? "", input.lut.kind, input.lut.preset ?? "", input.lut.key ?? "", input.lutMix]);
}

export function lutErrorMessage(error: unknown): string {
    if (error instanceof LutParseError) return error.message;
    if (error instanceof PluginError) return error.code === "PLUGIN_NOT_FOUND" ? "The source image is no longer available." : getPluginErrorMessage(error);
    if (error instanceof Error && error.message) return error.message;
    return "LUT processing failed.";
}

export async function decodeImageBitmap(blob: Blob, signal: AbortSignal): Promise<ImageBitmap> {
    signal.throwIfAborted();
    const bitmap = await createImageBitmap(blob);
    if (signal.aborted) {
        bitmap.close();
        signal.throwIfAborted();
    }
    return bitmap;
}

/** Decode and downscale an image bitmap so its longest edge is at most maxEdge. Caller owns the returned bitmap. */
export async function createPreviewBitmap(blob: Blob, maxEdge = PREVIEW_MAX_EDGE, signal: AbortSignal): Promise<ImageBitmap> {
    const full = await decodeImageBitmap(blob, signal);
    const scale = Math.min(1, maxEdge / Math.max(full.width, full.height));
    if (scale >= 1) return full;
    const width = Math.max(1, Math.round(full.width * scale));
    const height = Math.max(1, Math.round(full.height * scale));
    let scaled: ImageBitmap | undefined;
    try {
        const canvas = createLutCanvas(width, height);
        const context = getLut2DContext(canvas);
        if (!context) throw new Error("LUT preview is not available in this browser.");
        context.drawImage(full, 0, 0, width, height);
        signal.throwIfAborted();
        scaled = await createImageBitmap(canvas);
        signal.throwIfAborted();
        return scaled;
    } catch (error) {
        scaled?.close();
        throw error;
    } finally {
        full.close();
    }
}

async function applyLutWithCanvas2D(bitmap: ImageBitmap, lut: Lut3D, mix: number, signal: AbortSignal): Promise<Blob> {
    signal.throwIfAborted();
    const canvas = createLutCanvas(bitmap.width, bitmap.height);
    const context = getLut2DContext(canvas);
    if (!context) throw new Error("Image processing is not available in this browser.");
    context.drawImage(bitmap, 0, 0);
    signal.throwIfAborted();
    let imageData: ImageData;
    try {
        imageData = context.getImageData(0, 0, bitmap.width, bitmap.height);
    } catch {
        throw new Error("The image is too large to process without WebGL2 support.");
    }
    signal.throwIfAborted();
    applyLutToRgba(imageData.data, lut, mix);
    signal.throwIfAborted();
    context.putImageData(imageData, 0, 0);
    const blob = await encodeLutCanvas(canvas, "image/png");
    signal.throwIfAborted();
    return blob;
}

/** Apply a LUT at full source resolution and encode the result as PNG. Runs in the image worker when available; falls back to WebGL2/Canvas2D on the main thread. */
export async function applyLutToImageBlob(bitmap: ImageBitmap, lut: Lut3D, mix: number, signal: AbortSignal): Promise<Blob> {
    signal.throwIfAborted();
    if (isWorkerRenderingSupported() && typeof OffscreenCanvas !== "undefined") {
        try {
            const blob = await runWorkerJob("lut-bake", { bitmap, lut, mix }, { signal, priority: "interactive" });
            signal.throwIfAborted();
            return blob;
        } catch (error) {
            signal.throwIfAborted();
            if (isAbortError(error)) throw error;
            // If the worker accepted (and detached) the transferred bitmap, the main-thread fallback cannot reuse it.
            if (!bitmap || bitmap.width <= 0 || bitmap.height <= 0) throw error;
            // Otherwise fall through to the main-thread WebGL2/Canvas2D path with the intact bitmap.
        }
    }
    try {
        const blob = await renderLutWithWebGL(bitmap, lut, mix);
        signal.throwIfAborted();
        return blob;
    } catch {
        signal.throwIfAborted();
        return applyLutWithCanvas2D(bitmap, lut, mix, signal);
    }
}

/** Decode + LUT bake path that avoids decoding the original on the main thread (worker decodes the blob). */
export async function bakeLutFromBlob(blob: Blob, lut: Lut3D, mix: number, signal: AbortSignal): Promise<Blob> {
    signal.throwIfAborted();
    if (isWorkerRenderingSupported() && typeof OffscreenCanvas !== "undefined") {
        try {
            const result = await runWorkerJob("lut-bake", { blob, lut, mix }, { signal, priority: "interactive" });
            signal.throwIfAborted();
            return result;
        } catch (error) {
            signal.throwIfAborted();
            if (isAbortError(error)) throw error;
            // Worker unavailable/crashed after accepting the blob: fall back to main-thread decode + render.
        }
    }
    const bitmap = await decodeImageBitmap(blob, signal);
    try {
        try {
            const result = await renderLutWithWebGL(bitmap, lut, mix);
            signal.throwIfAborted();
            return result;
        } catch {
            signal.throwIfAborted();
            return await applyLutWithCanvas2D(bitmap, lut, mix, signal);
        }
    } finally {
        bitmap.close();
    }
}

export type LutPreviewInput = {
    sourceKey: string;
    blob: Blob;
    naturalWidth?: number;
    naturalHeight?: number;
    lut?: Lut3D | null;
    mix: number;
    maxEdge?: number;
};

/** Render a 768px LUT preview in the image worker (WebGL2/OffscreenCanvas with CPU fallback inside the worker). */
export async function renderLutPreviewInWorker(input: LutPreviewInput, options: { signal?: AbortSignal; priority?: SchedulerPriority; key?: string; affinityKey?: string } = {}): Promise<ImageBitmap> {
    return runWorkerJob("lut-preview", {
        sourceKey: input.sourceKey,
        blob: input.blob,
        naturalWidth: input.naturalWidth,
        naturalHeight: input.naturalHeight,
        lut: input.lut ?? undefined,
        mix: input.mix,
        maxEdge: input.maxEdge ?? PREVIEW_MAX_EDGE,
    }, {
        signal: options.signal,
        priority: options.priority ?? "interactive",
        key: options.key,
        affinityKey: options.affinityKey ?? `lut-source:${input.sourceKey}`,
    });
}

export async function loadProcessingSourceBlob(source: ProcessingImageSource, signal: AbortSignal): Promise<Blob> {
    return readImageBlob(source.resource.storageKey, source.resource.url, { signal });
}
