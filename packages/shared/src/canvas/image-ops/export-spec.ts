import { imageExportFormatSchema, type ImageExportFormat, type ImageExportScale, type ImageExportSpec } from "./types.js";
import type { ImageDimensions } from "./transform.js";

/**
 * Export limits mirror the workbench signature limits (MAX_SIGNATURE_EDGE / MAX_SIGNATURE_PIXELS in
 * packages/workbench/src/lib/canvas/signature.ts). shared cannot import workbench, so keep both in sync.
 * Exceeding a limit throws ImageExportError with code IMAGE_EXPORT_TOO_LARGE; dimensions are never clamped.
 */
export const IMAGE_EXPORT_MAX_EDGE = 8192;
export const IMAGE_EXPORT_MAX_PIXELS = 40_000_000;

export const IMAGE_EXPORT_DEFAULT_QUALITY = 0.92;
export const IMAGE_EXPORT_DEFAULT_BACKGROUND = "#ffffff";

export type ImageExportErrorCode =
    | "IMAGE_EXPORT_INVALID_FORMAT"
    | "IMAGE_EXPORT_INVALID_SCALE"
    | "IMAGE_EXPORT_INVALID_DIMENSIONS"
    | "IMAGE_EXPORT_TOO_LARGE";

export class ImageExportError extends Error {
    readonly code: ImageExportErrorCode;

    constructor(code: ImageExportErrorCode, message: string) {
        super(message);
        this.name = "ImageExportError";
        this.code = code;
    }
}

export type ImageExportSpecInput = {
    format?: ImageExportSpec["format"] | null;
    quality?: number | null;
    background?: string | null;
    scale?: ImageExportScale | null;
    filename?: string | null;
};

export type NormalizedImageExportSpec = {
    format: ImageExportFormat;
    /** Present only for lossy formats (jpeg/webp); PNG ignores quality. */
    quality?: number;
    background: string;
    /** 1 by default; a number is a relative scale, an object is exact output pixel dimensions. */
    scale: ImageExportScale;
    filename?: string;
};

const FORMAT_INFO: Record<ImageExportFormat, { mimeType: string; extension: "png" | "jpg" | "webp" }> = {
    png: { mimeType: "image/png", extension: "png" },
    jpeg: { mimeType: "image/jpeg", extension: "jpg" },
    webp: { mimeType: "image/webp", extension: "webp" },
};

export function exportFormatFromMimeType(mimeType?: string | null): ImageExportFormat {
    const mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
    if (mime === "image/jpeg" || mime === "image/jpg") return "jpeg";
    if (mime === "image/webp") return "webp";
    if (mime === "image/png") return "png";
    return "png";
}

export function imageExportMimeType(format: ImageExportFormat): string {
    return FORMAT_INFO[format].mimeType;
}

export function imageExportFileExtension(format: ImageExportFormat): "png" | "jpg" | "webp" {
    return FORMAT_INFO[format].extension;
}

export function normalizeExportScale(scale?: ImageExportScale | null): ImageExportScale {
    if (scale === undefined || scale === null) return 1;
    if (typeof scale === "number") {
        if (!Number.isFinite(scale) || scale <= 0) throw new ImageExportError("IMAGE_EXPORT_INVALID_SCALE", "Export scale must be a positive finite number.");
        return scale;
    }
    if (!Number.isFinite(scale.width) || !Number.isFinite(scale.height) || scale.width <= 0 || scale.height <= 0) {
        throw new ImageExportError("IMAGE_EXPORT_INVALID_SCALE", "Export dimensions must be positive finite numbers.");
    }
    return { width: Math.max(1, Math.round(scale.width)), height: Math.max(1, Math.round(scale.height)) };
}

export function normalizeExportSpec(spec?: ImageExportSpecInput | null, sourceMimeType?: string | null): NormalizedImageExportSpec {
    let format: ImageExportFormat;
    if (spec?.format !== undefined && spec?.format !== null) {
        const parsed = imageExportFormatSchema.safeParse(spec.format);
        if (!parsed.success) throw new ImageExportError("IMAGE_EXPORT_INVALID_FORMAT", `Unsupported export format: ${String(spec.format)}.`);
        format = parsed.data;
    } else {
        format = exportFormatFromMimeType(sourceMimeType);
    }
    const result: NormalizedImageExportSpec = {
        format,
        background: typeof spec?.background === "string" && spec.background.trim() ? spec.background.trim() : IMAGE_EXPORT_DEFAULT_BACKGROUND,
        scale: normalizeExportScale(spec?.scale),
    };
    if (format !== "png") {
        const quality = spec?.quality;
        result.quality = typeof quality === "number" && Number.isFinite(quality) ? Math.min(1, Math.max(0, quality)) : IMAGE_EXPORT_DEFAULT_QUALITY;
    }
    if (typeof spec?.filename === "string" && spec.filename.trim()) result.filename = spec.filename.trim();
    return result;
}

/** Throws ImageExportError when the output dimensions exceed the export limits (never clamps). */
export function assertExportDimensions(width: number, height: number): void {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        throw new ImageExportError("IMAGE_EXPORT_INVALID_DIMENSIONS", "Export dimensions must be positive finite numbers.");
    }
    if (width > IMAGE_EXPORT_MAX_EDGE || height > IMAGE_EXPORT_MAX_EDGE || width * height > IMAGE_EXPORT_MAX_PIXELS) {
        throw new ImageExportError(
            "IMAGE_EXPORT_TOO_LARGE",
            `Export dimensions ${width}x${height} exceed the limits (max edge ${IMAGE_EXPORT_MAX_EDGE}px, max ${IMAGE_EXPORT_MAX_PIXELS} pixels).`,
        );
    }
}

/** Compute output pixel dimensions for a scale/dimensions spec, then enforce the export limits. */
export function resolveExportDimensions(sourceWidth: number, sourceHeight: number, scale?: ImageExportScale | null): ImageDimensions {
    if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth <= 0 || sourceHeight <= 0) {
        throw new ImageExportError("IMAGE_EXPORT_INVALID_DIMENSIONS", "Source image dimensions must be positive finite numbers.");
    }
    const normalizedScale = normalizeExportScale(scale);
    let width: number;
    let height: number;
    if (typeof normalizedScale === "number") {
        width = Math.max(1, Math.round(sourceWidth * normalizedScale));
        height = Math.max(1, Math.round(sourceHeight * normalizedScale));
    } else {
        width = normalizedScale.width;
        height = normalizedScale.height;
    }
    assertExportDimensions(width, height);
    return { width, height };
}

const IMAGE_FILE_EXTENSION_PATTERN = /\.(?:png|jpe?g|webp|gif|bmp|avif|tiff?)$/i;

/** Build `${name || "image"}-${outW}x${outH}.${ext}` from a title, stripping an existing image extension and illegal filename chars. */
export function exportFileName(name: string | null | undefined, outW: number, outH: number, ext: string): string {
    const cleaned = (name ?? "")
        .trim()
        .replace(IMAGE_FILE_EXTENSION_PATTERN, "")
        .replace(/[\\/:*?"<>|]/g, "_")
        .trim();
    const extension = ext.trim().replace(/^\./, "").toLowerCase() || "png";
    return `${cleaned || "image"}-${outW}x${outH}.${extension}`;
}
