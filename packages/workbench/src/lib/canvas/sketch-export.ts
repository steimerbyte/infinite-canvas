import { assertExportDimensions, exportFileName } from "@infinite-canvas/shared/canvas/image-ops/export-spec";
import { serializeSketchSvg } from "@infinite-canvas/shared/canvas/sketch/svg";
import type { SketchMetadata } from "@infinite-canvas/shared/canvas/sketch/schema";

export type SketchExportFormat = "png" | "svg";
export const SKETCH_EXPORT_SCALE = 2;

export function sketchPngDimensions(paper: { width: number; height: number }, scale = SKETCH_EXPORT_SCALE): { width: number; height: number } {
    const width = Math.round(paper.width * scale);
    const height = Math.round(paper.height * scale);
    assertExportDimensions(width, height);
    return { width, height };
}

export function sketchExportFileName(title: string | null | undefined, sketch: SketchMetadata, format: SketchExportFormat): string {
    if (format === "svg") return exportFileName(title, sketch.paper.width, sketch.paper.height, "svg");
    const { width, height } = sketchPngDimensions(sketch.paper);
    return exportFileName(title, width, height, "png");
}

export function sketchExportErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim()) return error.message;
    return "Sketch export failed.";
}

function abortReason(signal: AbortSignal): unknown {
    return signal.reason ?? new DOMException("Aborted", "AbortError");
}

function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal, onAbort?: () => void): Promise<T> {
    if (!signal) return promise;
    if (signal.aborted) {
        onAbort?.();
        return Promise.reject(abortReason(signal));
    }
    const { promise: raced, resolve, reject } = Promise.withResolvers<T>();
    const abort = () => {
        onAbort?.();
        reject(abortReason(signal));
    };
    signal.addEventListener("abort", abort, { once: true });
    promise.then(
        (value) => {
            signal.removeEventListener("abort", abort);
            resolve(value);
        },
        (error) => {
            signal.removeEventListener("abort", abort);
            reject(error);
        },
    );
    return raced;
}

function loadSketchImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
    signal?.throwIfAborted();
    const { promise, resolve, reject } = Promise.withResolvers<HTMLImageElement>();
    const image = new Image();
    const cleanup = () => {
        image.onload = null;
        image.onerror = null;
        signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
        cleanup();
        image.removeAttribute("src");
        if (signal) reject(abortReason(signal));
    };
    image.onload = () => {
        cleanup();
        resolve(image);
    };
    image.onerror = () => {
        cleanup();
        reject(new Error("Sketch image could not be rendered."));
    };
    signal?.addEventListener("abort", abort, { once: true });
    image.src = url;
    return promise;
}

function canvasToPngBlob(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Blob> {
    signal?.throwIfAborted();
    const { promise, resolve, reject } = Promise.withResolvers<Blob>();
    const abort = () => {
        if (signal) reject(abortReason(signal));
    };
    signal?.addEventListener("abort", abort, { once: true });
    canvas.toBlob((blob) => {
        signal?.removeEventListener("abort", abort);
        if (blob) resolve(blob);
        else reject(new Error("Sketch PNG could not be encoded."));
    }, "image/png");
    return promise;
}

async function renderSketchPng(svg: string, width: number, height: number, signal?: AbortSignal): Promise<Blob> {
    signal?.throwIfAborted();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    try {
        const image = await loadSketchImage(url, signal);
        signal?.throwIfAborted();
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Sketch PNG rendering is not available.");
        context.drawImage(image, 0, 0, width, height);
        signal?.throwIfAborted();
        return await canvasToPngBlob(canvas, signal);
    } finally {
        URL.revokeObjectURL(url);
    }
}

export async function downloadSketchExport(
    sketch: SketchMetadata,
    title: string | null | undefined,
    format: SketchExportFormat,
    signal?: AbortSignal,
): Promise<void> {
    signal?.throwIfAborted();
    const filename = sketchExportFileName(title, sketch, format);

    let underlayDataUrl: string | undefined;
    if (sketch.underlay?.visible) {
        // Dynamic import: image storage touches browser storage adapters, so keep this module Node-importable.
        const { readImageBlob, blobToDataUrl } = await import("@workbench/services/image-storage");
        signal?.throwIfAborted();
        try {
            const blob = await readImageBlob(sketch.underlay.storageKey, undefined, { signal });
            signal?.throwIfAborted();
            underlayDataUrl = await raceAbort(blobToDataUrl(blob), signal);
            signal?.throwIfAborted();
        } catch {
            signal?.throwIfAborted();
            throw new Error("Reference image could not be loaded.");
        }
    }

    const svg = serializeSketchSvg(sketch, { underlayDataUrl });
    signal?.throwIfAborted();

    let output: Blob;
    if (format === "svg") {
        output = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    } else {
        const { width, height } = sketchPngDimensions(sketch.paper);
        output = await renderSketchPng(svg, width, height, signal);
    }
    signal?.throwIfAborted();

    // Dynamic import: file-saver uses DOM APIs, so keep this module Node-importable.
    const fileSaver = await import("file-saver");
    const saveAs = fileSaver.default ?? fileSaver.saveAs;
    signal?.throwIfAborted();
    saveAs(output, filename);
}
