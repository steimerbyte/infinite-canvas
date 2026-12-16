import { saveAs } from "file-saver";
import {
    ImageExportError,
    exportFileName,
    imageExportFileExtension,
    normalizeExportSpec,
    resolveExportDimensions,
    type ImageExportSpecInput,
} from "@infinite-canvas/shared/canvas/image-ops/export-spec";
import { isIdentityImageTransform, normalizeImageTransform } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { encodeImageBlob } from "@workbench/lib/canvas/image-ops/encode";
import { bakeImageTransform } from "@workbench/lib/canvas/image-ops/transform-render";
import { readImageBlob } from "@workbench/services/image-storage";

export type ImageExportSource = {
    storageKey?: string;
    url?: string;
    transform?: Partial<ImageTransform> | null;
    mimeType?: string | null;
    naturalWidth?: number;
    naturalHeight?: number;
};

export type ExportedImage = {
    blob: Blob;
    width: number;
    height: number;
    mimeType: string;
    filename: string;
};

export type ImageExportEstimate = {
    bytes: number;
    width: number;
    height: number;
    mimeType: string;
};

export type ExportImageOptions = { signal?: AbortSignal };

export async function measureImageBlob(blob: Blob, signal?: AbortSignal): Promise<{ width: number; height: number }> {
    signal?.throwIfAborted();
    if (typeof createImageBitmap !== "function") throw new Error("Image decoding is not available in this browser.");
    const bitmap = await createImageBitmap(blob);
    try {
        signal?.throwIfAborted();
        return { width: bitmap.width, height: bitmap.height };
    } finally {
        bitmap.close();
    }
}

/** Read the source blob, bake active orientation, encode with the shared export spec and build the output filename. */
export async function exportImageBlob(source: ImageExportSource, spec?: ImageExportSpecInput | null, options: ExportImageOptions = {}): Promise<ExportedImage> {
    const { signal } = options;
    signal?.throwIfAborted();
    const sourceBlob = await readImageBlob(source.storageKey, source.url, { signal });
    signal?.throwIfAborted();
    const sourceMimeType = sourceBlob.type || source.mimeType || "";

    const transform = source.transform && !isIdentityImageTransform(source.transform) ? normalizeImageTransform(source.transform) : undefined;
    let workingBlob = sourceBlob;
    let sourceWidth: number;
    let sourceHeight: number;
    if (transform) {
        const baked = await bakeImageTransform(sourceBlob, transform, { signal });
        signal?.throwIfAborted();
        workingBlob = baked.blob;
        sourceWidth = baked.width;
        sourceHeight = baked.height;
    } else if (source.naturalWidth && source.naturalHeight && source.naturalWidth > 0 && source.naturalHeight > 0) {
        sourceWidth = source.naturalWidth;
        sourceHeight = source.naturalHeight;
    } else {
        const measured = await measureImageBlob(sourceBlob, signal);
        sourceWidth = measured.width;
        sourceHeight = measured.height;
    }

    const normalized = normalizeExportSpec(spec, sourceMimeType);
    // Validate dimensions before encoding so limit errors surface with the requested output sizes (never clamped).
    resolveExportDimensions(sourceWidth, sourceHeight, normalized.scale);
    signal?.throwIfAborted();
    const encoded = await encodeImageBlob(
        workingBlob,
        {
            format: normalized.format,
            ...(normalized.quality !== undefined ? { quality: normalized.quality } : {}),
            background: normalized.background,
            scale: normalized.scale,
            ...(normalized.filename !== undefined ? { filename: normalized.filename } : {}),
        },
        { signal, sourceWidth, sourceHeight },
    );
    signal?.throwIfAborted();
    const filename = exportFileName(normalized.filename, encoded.width, encoded.height, imageExportFileExtension(normalized.format));
    return { blob: encoded.blob, width: encoded.width, height: encoded.height, mimeType: encoded.mimeType, filename };
}

export async function estimateImageExport(source: ImageExportSource, spec?: ImageExportSpecInput | null, options: ExportImageOptions = {}): Promise<ImageExportEstimate> {
    const result = await exportImageBlob(source, spec, options);
    return { bytes: result.blob.size, width: result.width, height: result.height, mimeType: result.mimeType };
}

export async function downloadExportedImage(source: ImageExportSource, spec?: ImageExportSpecInput | null, options: ExportImageOptions = {}): Promise<ExportedImage> {
    const result = await exportImageBlob(source, spec, options);
    options.signal?.throwIfAborted();
    saveAs(result.blob, result.filename);
    return result;
}

/** Unwrap PluginError causes thrown by host actions so export limit errors stay user-readable. */
export function imageExportErrorMessage(error: unknown): string {
    let current: unknown = error;
    for (let depth = 0; depth < 5 && current && typeof current === "object"; depth += 1) {
        if (current instanceof ImageExportError) return current.message;
        if (!("cause" in current)) break;
        const cause: unknown = current.cause;
        if (!cause || cause === current) break;
        current = cause;
    }
    if (current instanceof Error && current.message) return current.message;
    return "Image export failed. Please try again.";
}

/** Strip a known image extension for the filename input; shared `exportFileName` adds `-WxH.ext`. */
export function defaultExportBaseName(title?: string | null): string {
    const cleaned = (title ?? "").trim().replace(/\.(?:png|jpe?g|webp|gif|bmp|avif|tiff?)$/i, "").trim();
    return cleaned || "image";
}

/** Alpha matters for JPEG compositing: explicit metadata wins, otherwise assume non-JPEG sources may be transparent. */
export function sourceMayHaveAlpha(mimeType?: string | null, hasAlpha?: boolean | null): boolean {
    if (typeof hasAlpha === "boolean") return hasAlpha;
    const mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
    return !mime.startsWith("image/jpeg");
}
