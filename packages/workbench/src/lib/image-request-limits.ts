import { ModelExecutionError } from "@infinite-canvas/shared/model-http";
import type { ReferenceImage } from "../types/image";

/** Provider pixel bounds for reference images sent to image models, inclusive. */
export const IMAGE_REQUEST_MIN_DIMENSION = 128;
export const IMAGE_REQUEST_MAX_DIMENSION = 8192;

export type ImageRequestSizeDecision =
    | { action: "keep"; width: number; height: number }
    | { action: "resize"; width: number; height: number }
    | { action: "invalid"; width: number; height: number };

/**
 * Decide whether a decoded reference image already fits the provider bounds or must be scaled.
 * Scaling preserves the aspect ratio: the shorter side reaches 128 px for undersized images,
 * the longer side reaches 8192 px for oversized images. Ratios too extreme to satisfy both
 * bounds at once (more than 64:1) are rejected instead of distorting the image.
 */
export function resolveImageRequestSize(width: number, height: number): ImageRequestSizeDecision {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        return { action: "invalid", width, height };
    }
    const shortSide = Math.min(width, height);
    const longSide = Math.max(width, height);
    if (shortSide >= IMAGE_REQUEST_MIN_DIMENSION && longSide <= IMAGE_REQUEST_MAX_DIMENSION) {
        return { action: "keep", width, height };
    }
    if (shortSide < IMAGE_REQUEST_MIN_DIMENSION) {
        const scale = IMAGE_REQUEST_MIN_DIMENSION / shortSide;
        const nextWidth = Math.round(width * scale);
        const nextHeight = Math.round(height * scale);
        if (Math.max(nextWidth, nextHeight) > IMAGE_REQUEST_MAX_DIMENSION) return { action: "invalid", width, height };
        return { action: "resize", width: nextWidth, height: nextHeight };
    }
    const scale = IMAGE_REQUEST_MAX_DIMENSION / longSide;
    const nextWidth = Math.round(width * scale);
    const nextHeight = Math.round(height * scale);
    if (Math.min(nextWidth, nextHeight) < IMAGE_REQUEST_MIN_DIMENSION) return { action: "invalid", width, height };
    return { action: "resize", width: nextWidth, height: nextHeight };
}

export function imageSizeErrorMessage(index: number, width: number, height: number) {
    return `Reference image ${index + 1} (image[${index}]) is ${width}x${height} px and cannot fit the allowed 128-8192 px range without distortion. Resize or replace the image, then try again.`;
}

export function imageUnreadableErrorMessage(index: number) {
    return `Reference image ${index + 1} (image[${index}]) could not be read or decoded; its pixel dimensions must be within 128-8192 px. Resize or replace the image, then try again.`;
}

export type ImageRequestNormalizeDeps = {
    loadBlob: (reference: ReferenceImage, signal?: AbortSignal) => Promise<Blob | undefined>;
    measure: (blob: Blob, signal?: AbortSignal) => Promise<{ width: number; height: number }>;
    resize: (blob: Blob, width: number, height: number, signal?: AbortSignal) => Promise<Blob>;
    toDataUrl: (blob: Blob) => Promise<string>;
};

function rethrowIfAbort(error: unknown, signal?: AbortSignal): void {
    if (signal?.aborted) throw error;
    if (error instanceof Error && error.name === "AbortError") throw error;
}

/**
 * Validate every reference image before an image generation request and normalize out-of-range ones.
 * Images already within 128-8192 px are returned untouched (same URL / storageKey / bytes).
 * Resized images are replaced by a PNG data URL and drop their storageKey so both the browser
 * and local HTTP model adapters send the normalized bytes.
 */
export async function normalizeReferenceImages(
    references: readonly ReferenceImage[],
    deps: ImageRequestNormalizeDeps,
    options: { signal?: AbortSignal } = {},
): Promise<ReferenceImage[]> {
    const { signal } = options;
    const normalized: ReferenceImage[] = [];
    for (const [index, reference] of references.entries()) {
        signal?.throwIfAborted();
        let blob: Blob | undefined;
        try {
            blob = await deps.loadBlob(reference, signal);
        } catch (error) {
            rethrowIfAbort(error, signal);
            throw new ModelExecutionError("MODEL_IMAGE_UNREADABLE", imageUnreadableErrorMessage(index));
        }
        if (!blob) {
            normalized.push(reference);
            continue;
        }
        let dimensions: { width: number; height: number };
        try {
            dimensions = await deps.measure(blob, signal);
        } catch (error) {
            rethrowIfAbort(error, signal);
            throw new ModelExecutionError("MODEL_IMAGE_UNREADABLE", imageUnreadableErrorMessage(index));
        }
        signal?.throwIfAborted();
        const decision = resolveImageRequestSize(dimensions.width, dimensions.height);
        if (decision.action === "keep") {
            normalized.push(reference);
            continue;
        }
        if (decision.action === "invalid") {
            throw new ModelExecutionError("MODEL_IMAGE_SIZE_INVALID", imageSizeErrorMessage(index, dimensions.width, dimensions.height));
        }
        try {
            const resized = await deps.resize(blob, decision.width, decision.height, signal);
            signal?.throwIfAborted();
            const dataUrl = await deps.toDataUrl(resized);
            signal?.throwIfAborted();
            normalized.push({ ...reference, type: "image/png", url: dataUrl, dataUrl, storageKey: undefined });
        } catch (error) {
            rethrowIfAbort(error, signal);
            throw new ModelExecutionError("MODEL_IMAGE_UNREADABLE", imageUnreadableErrorMessage(index));
        }
    }
    return normalized;
}
