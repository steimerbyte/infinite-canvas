import type { CanvasNodeResource, ImageUpscaleParams } from "@infinite-canvas/plugin-sdk";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { network } from "@workbench/services/network/runtime";
import { readImageBlob } from "@workbench/services/image-storage";

export type UpscaleModelInfo = { id: string; label?: string };
export type UpscaleStatus = {
    engine: { available: boolean; binary: string | null; models: UpscaleModelInfo[]; reason?: string };
    limits: {
        maxInputBytes: number;
        maxInputEdge: number;
        maxInputPixels: number;
        maxOutputEdge: number;
        maxOutputPixels: number;
        scales: number[];
        formats: string[];
        timeoutMs: number;
    };
};

export type UpscaleErrorCode = "UPSCALE_ENGINE_MISSING" | "VULKAN_UNAVAILABLE" | "MODEL_MISSING" | "UNSUPPORTED_FORMAT" | "TOO_LARGE" | "TIMEOUT" | "BUSY" | "FAILED";

const issueMessages: Record<UpscaleErrorCode, string> = {
    UPSCALE_ENGINE_MISSING: "Local AI upscaling is unavailable: the Upscayl binary was not found. Install upscayl-bin (AUR) or set INFINITE_CANVAS_UPSCAYL_BIN.",
    VULKAN_UNAVAILABLE: "Vulkan GPU acceleration is unavailable. Install the Vulkan loader and a GPU driver such as vulkan-intel, vulkan-radeon or nvidia-utils.",
    MODEL_MISSING: "No Upscayl models were found. Install Upscayl models or set INFINITE_CANVAS_UPSCAYL_MODELS.",
    UNSUPPORTED_FORMAT: "Only PNG, JPEG and WebP images can be upscaled with AI.",
    TOO_LARGE: "The image is too large for AI upscaling. Use an image under 25 MB with an output within 8192 px and 40 MP.",
    TIMEOUT: "AI upscaling timed out. Try a smaller image or a faster model.",
    BUSY: "The local AI upscaler is busy with another image. Wait for it to finish and try again.",
    FAILED: "AI upscaling failed. Check the Upscayl installation and try again.",
};

export function upscaleIssueMessage(code?: string) {
    return code && code in issueMessages ? issueMessages[code as UpscaleErrorCode] : issueMessages.FAILED;
}

export class UpscaleApiError extends Error {
    constructor(readonly code: UpscaleErrorCode, message?: string, readonly status?: number) {
        super(message ?? upscaleIssueMessage(code));
        this.name = "UpscaleApiError";
    }
}

/** Returns a user-facing message for errors thrown by AI upscaling, including errors wrapped by hostActions. */
export function upscaleErrorMessage(error: unknown) {
    for (let current: unknown = error; current; current = current instanceof Error ? current.cause : undefined) {
        if (current instanceof UpscaleApiError) return current.message;
    }
    return getPluginErrorMessage(error);
}

export function isLocalUpscaleMode() {
    return network?.kind === "server";
}

export async function fetchUpscaleStatus(signal?: AbortSignal): Promise<UpscaleStatus> {
    let response: Response;
    try {
        response = await fetch("/api/tools/upscale/status", { signal });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new UpscaleApiError("FAILED", "Could not reach the local AI upscaler service.");
    }
    if (!response.ok) {
        throw new UpscaleApiError("FAILED", response.status === 404 ? "This server does not provide local AI upscaling." : "Could not load the local AI upscaler status.");
    }
    const status = await response.json() as UpscaleStatus;
    return {
        engine: {
            available: Boolean(status.engine?.available),
            binary: status.engine?.binary ?? null,
            models: Array.isArray(status.engine?.models) ? status.engine.models : [],
            ...(status.engine?.reason ? { reason: status.engine.reason } : {}),
        },
        limits: status.limits,
    };
}

export async function upscaleImageWithAi(resource: Pick<CanvasNodeResource, "storageKey" | "url">, params: ImageUpscaleParams, signal?: AbortSignal) {
    const model = params.model;
    if (!model) throw new UpscaleApiError("MODEL_MISSING", "Choose an AI upscaling model.");
    const scale = params.scale === 2 ? 2 : 4;
    const format = params.format === "webp" ? "webp" : "png";
    const source = await readImageBlob(resource.storageKey, resource.url, { signal });
    const { blob, contentType } = await prepareUpscaleInput(source, signal);
    signal?.throwIfAborted();
    const query = new URLSearchParams({ model, scale: String(scale), format });
    let response: Response;
    try {
        response = await fetch(`/api/tools/upscale?${query.toString()}`, {
            method: "POST",
            headers: { "content-type": contentType },
            body: blob,
            signal,
        });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new UpscaleApiError("FAILED", "Could not reach the local AI upscaler service.");
    }
    if (!response.ok) {
        if (signal?.aborted) signal.throwIfAborted();
        const body = await response.json().catch(() => null) as { code?: string; message?: string } | null;
        if (body?.code && body.code in issueMessages) throw new UpscaleApiError(body.code as UpscaleErrorCode, body.message, response.status);
        throw new UpscaleApiError("FAILED", body?.message || undefined, response.status);
    }
    const result = await response.blob();
    if (result.size === 0) throw new UpscaleApiError("FAILED", "The local AI upscaler returned an empty image.");
    return result;
}

const inputContentTypes: Record<string, string> = {
    "image/png": "image/png",
    "image/jpeg": "image/jpeg",
    "image/jpg": "image/jpeg",
    "image/webp": "image/webp",
};

async function prepareUpscaleInput(blob: Blob, signal?: AbortSignal) {
    const normalized = (blob.type || "").split(";")[0].trim().toLowerCase();
    const contentType = inputContentTypes[normalized];
    if (contentType) return { blob, contentType };
    return { blob: await convertToPng(blob, signal), contentType: "image/png" };
}

/** Converts GIF, AVIF, SVG and other browser-decodable images to PNG before sending them to the local AI engine. */
async function convertToPng(blob: Blob, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const url = URL.createObjectURL(blob);
    try {
        const loaded = Promise.withResolvers<HTMLImageElement>();
        const element = new Image();
        const cleanup = () => {
            element.onload = null;
            element.onerror = null;
            signal?.removeEventListener("abort", abort);
        };
        const abort = () => {
            cleanup();
            loaded.reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
        };
        element.onload = () => {
            cleanup();
            loaded.resolve(element);
        };
        element.onerror = () => {
            cleanup();
            loaded.reject(new UpscaleApiError("UNSUPPORTED_FORMAT", "The image format cannot be converted for AI upscaling."));
        };
        signal?.addEventListener("abort", abort, { once: true });
        element.src = url;
        const image = await loaded.promise;
        signal?.throwIfAborted();
        if (!image.naturalWidth || !image.naturalHeight) throw new UpscaleApiError("UNSUPPORTED_FORMAT", "The image format cannot be converted for AI upscaling.");
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new UpscaleApiError("FAILED", "The image could not be prepared for AI upscaling.");
        context.drawImage(image, 0, 0);
        const encoded = Promise.withResolvers<Blob>();
        canvas.toBlob((result) => result ? encoded.resolve(result) : encoded.reject(new UpscaleApiError("FAILED", "The image could not be prepared for AI upscaling.")), "image/png");
        return await encoded.promise;
    } finally {
        URL.revokeObjectURL(url);
    }
}
