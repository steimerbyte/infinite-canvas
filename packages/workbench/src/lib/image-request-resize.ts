import { blobToDataUrl, readImageBlob } from "../services/image-storage";
import type { ReferenceImage } from "../types/image";
import type { ImageRequestNormalizeDeps } from "./image-request-limits";

async function loadReferenceBlob(reference: ReferenceImage, signal?: AbortSignal) {
    if (reference.storageKey) return await readImageBlob(reference.storageKey, undefined, { signal });
    const url = reference.url || reference.dataUrl;
    if (!url) return undefined;
    if (/^https?:\/\//i.test(url)) {
        try {
            return await readImageBlob(undefined, url, { signal });
        } catch (error) {
            if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
            // Remote links may be unreadable from the browser (for example CORS); keep the original reference for the provider or local service.
            return undefined;
        }
    }
    return await readImageBlob(undefined, url, { signal });
}

async function measureReferenceImage(blob: Blob, signal?: AbortSignal) {
    if (typeof createImageBitmap !== "function") throw new Error("Image decoding is not available in this browser.");
    const bitmap = await createImageBitmap(blob);
    try {
        signal?.throwIfAborted();
        return { width: bitmap.width, height: bitmap.height };
    } finally {
        bitmap.close();
    }
}

function createResizeCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
    if (typeof document !== "undefined") {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        return canvas;
    }
    throw new Error("Image encoding is not available in this browser.");
}

async function encodePng(canvas: OffscreenCanvas | HTMLCanvasElement, signal?: AbortSignal) {
    let blob: Blob | null;
    if (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas) {
        blob = await canvas.convertToBlob({ type: "image/png" });
    } else {
        const element = canvas as HTMLCanvasElement;
        const { promise, resolve } = Promise.withResolvers<Blob | null>();
        element.toBlob((result) => resolve(result), "image/png");
        blob = await promise;
    }
    signal?.throwIfAborted();
    if (!blob) throw new Error("Failed to encode image.");
    return blob;
}

async function resizeReferenceImage(blob: Blob, width: number, height: number, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (typeof createImageBitmap !== "function") throw new Error("Image decoding is not available in this browser.");
    const bitmap = await createImageBitmap(blob);
    try {
        signal?.throwIfAborted();
        const canvas = createResizeCanvas(width, height);
        const context = typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas
            ? canvas.getContext("2d")
            : (canvas as HTMLCanvasElement).getContext("2d");
        if (!context) throw new Error("2D canvas context is not available.");
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        context.drawImage(bitmap, 0, 0, width, height);
        signal?.throwIfAborted();
        return await encodePng(canvas, signal);
    } finally {
        bitmap.close();
    }
}

/** Browser dependencies for reference image normalization: read storage/URLs, decode bitmaps, scale on a canvas, encode PNG. */
export const browserImageRequestDeps: ImageRequestNormalizeDeps = {
    loadBlob: loadReferenceBlob,
    measure: measureReferenceImage,
    resize: resizeReferenceImage,
    toDataUrl: blobToDataUrl,
};
