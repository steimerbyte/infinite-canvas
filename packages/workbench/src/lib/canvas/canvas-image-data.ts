import type { CanvasNodeResource, ImageCropRect, ImageSplitParams, ImageUpscaleAlgorithm, ImageUpscaleFormat, ImageUpscaleParams } from "@infinite-canvas/plugin-sdk";
import { readImageBlob } from "@workbench/services/image-storage";
import { upscaleImageWithAi } from "@workbench/services/api/upscale";
import { encodeImageBlob } from "./image-ops/encode";

type ImageSplitPiece = {
    row: number;
    column: number;
    blob: Blob;
};

/** Pixel rectangle and output size of a normalized crop, shared by crop rendering and the crop dialog readout. */
export function cropPixelRect(crop: ImageCropRect, image: { width: number; height: number }) {
    return {
        x: Math.floor(crop.x * image.width),
        y: Math.floor(crop.y * image.height),
        width: Math.max(1, Math.ceil(crop.width * image.width)),
        height: Math.max(1, Math.ceil(crop.height * image.height)),
    };
}

export async function cropImage(resource: Pick<CanvasNodeResource, "storageKey" | "url">, crop?: ImageCropRect, signal?: AbortSignal, sourceBlob?: Blob) {
    const image = await loadImage(resource, signal, sourceBlob);
    signal?.throwIfAborted();
    if (crop) {
        const rect = cropPixelRect(crop, image);
        return drawCrop(image, rect.x, rect.y, rect.width, rect.height);
    }
    const size = Math.min(image.width, image.height);
    const sx = Math.max(0, Math.floor((image.width - size) / 2));
    const sy = Math.max(0, Math.floor((image.height - size) / 2));
    return drawCrop(image, sx, sy, size, size);
}

export async function splitImage(resource: Pick<CanvasNodeResource, "storageKey" | "url">, params: ImageSplitParams, signal?: AbortSignal, sourceBlob?: Blob): Promise<ImageSplitPiece[]> {
    const image = await loadImage(resource, signal, sourceBlob);
    signal?.throwIfAborted();
    const xCuts = buildSplitCuts(params.verticalLines, image.width, Math.max(1, Math.floor(params.columns)));
    const yCuts = buildSplitCuts(params.horizontalLines, image.height, Math.max(1, Math.floor(params.rows)));
    const pieces: ImageSplitPiece[] = [];

    for (let row = 0; row < yCuts.length - 1; row += 1) {
        const sy = yCuts[row];
        const sh = yCuts[row + 1] - sy;
        for (let column = 0; column < xCuts.length - 1; column += 1) {
            const sx = xCuts[column];
            const sw = xCuts[column + 1] - sx;
            signal?.throwIfAborted();
            pieces.push({ row, column, blob: await drawCrop(image, sx, sy, sw, sh) });
        }
    }

    return pieces;
}

function buildSplitCuts(lines: number[] | undefined, size: number, count: number) {
    if (!lines?.length) return Array.from({ length: count + 1 }, (_, index) => Math.floor((index * size) / count));
    return [0, ...lines.map((line) => Math.round(line * size)).filter((line) => line > 0 && line < size).sort((a, b) => a - b), size];
}

export async function upscaleImage(resource: Pick<CanvasNodeResource, "storageKey" | "url">, params: ImageUpscaleParams, signal?: AbortSignal, sourceBlob?: Blob) {
    // The AI path keeps using the stored resource unchanged; orientation/source blobs only affect the browser path.
    if (params.engine === "ai") return upscaleImageWithAi(resource, params, signal);
    const image = await loadImage(resource, signal, sourceBlob);
    signal?.throwIfAborted();
    const scale = params.scale === 2 ? 2 : 4;
    const { width, height } = resolveUpscaleFactorSize(image.width, image.height, scale);
    const canvas = params.algorithm === "high" ? drawStepUpscale(image, width, height) : drawResizeCanvas(image, image.width, image.height, width, height, params.algorithm);
    return encodeUpscaleCanvas(canvas, params.format ?? "png", signal);
}

async function encodeUpscaleCanvas(canvas: HTMLCanvasElement, format: ImageUpscaleFormat, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const bitmap = await createImageBitmap(canvas);
    try {
        const encoded = await encodeImageBlob(bitmap, { format, scale: 1 }, { signal, sourceWidth: canvas.width, sourceHeight: canvas.height });
        return encoded.blob;
    } finally {
        try {
            bitmap.close();
        } catch {
            // The worker transferred and closed the bitmap when encoding succeeded.
        }
    }
}

export function resolveUpscaleFactorSize(width: number, height: number, scale: 2 | 4) {
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function drawCrop(image: HTMLImageElement, sx: number, sy: number, sw: number, sh: number) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, sw);
    canvas.height = Math.max(1, sh);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image processing failed");
    context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return pngBlob(canvas);
}

function pngBlob(canvas: HTMLCanvasElement) {
    return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Image processing failed")), "image/png"));
}

function drawStepUpscale(image: HTMLImageElement, width: number, height: number) {
    let source: CanvasImageSource = image;
    let sourceWidth = image.width;
    let sourceHeight = image.height;

    while (sourceWidth * 2 < width && sourceHeight * 2 < height) {
        const nextWidth = sourceWidth * 2;
        const nextHeight = sourceHeight * 2;
        const next = drawResizeCanvas(source, sourceWidth, sourceHeight, nextWidth, nextHeight, "high");
        source = next;
        sourceWidth = nextWidth;
        sourceHeight = nextHeight;
    }

    return drawResizeCanvas(source, sourceWidth, sourceHeight, width, height, "high");
}

function drawResizeCanvas(source: CanvasImageSource, sourceWidth: number, sourceHeight: number, width: number, height: number, algorithm: ImageUpscaleAlgorithm) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image processing failed");
    context.imageSmoothingEnabled = algorithm !== "nearest";
    context.imageSmoothingQuality = algorithm === "bilinear" ? "medium" : "high";
    context.drawImage(source, 0, 0, sourceWidth, sourceHeight, 0, 0, width, height);
    return canvas;
}

async function loadImage(resource: Pick<CanvasNodeResource, "storageKey" | "url">, signal?: AbortSignal, sourceBlob?: Blob) {
    signal?.throwIfAborted();
    const blob = sourceBlob ?? await readImageBlob(resource.storageKey, resource.url, { signal });
    signal?.throwIfAborted();
    const url = URL.createObjectURL(blob);
    try {
        return await new Promise<HTMLImageElement>((resolve, reject) => {
            const image = new Image();
            const cleanup = () => {
                image.onload = null;
                image.onerror = null;
                signal?.removeEventListener("abort", abort);
            };
            const abort = () => { cleanup(); image.src = ""; reject(signal!.reason); };
            image.onload = () => { cleanup(); resolve(image); };
            image.onerror = () => { cleanup(); reject(new Error("Failed to read image")); };
            signal?.addEventListener("abort", abort, { once: true });
            image.src = url;
        });
    } finally { URL.revokeObjectURL(url); }
}
