import type { SketchColor, SketchSize, SketchTool } from "@infinite-canvas/shared/canvas/sketch/schema";
import { PluginError, getPluginErrorMessage } from "@infinite-canvas/shared/plugins";

export const SKETCH_DEFAULT_TOOL = "pen" satisfies SketchTool;
export const SKETCH_DEFAULT_COLOR = "ink" satisfies SketchColor;
export const SKETCH_DEFAULT_SIZE = "medium" satisfies SketchSize;

export const SKETCH_UNDERLAY_MAX_BYTES = 20 * 1024 * 1024;
export const SKETCH_UNDERLAY_MAX_EDGE = 8192;
export const SKETCH_UNDERLAY_MAX_PIXELS = 40_000_000;

export const SKETCH_ERRORS = {
    type: "Only PNG, JPEG, or WebP images are supported.",
    tooLarge: "Reference image is too large. The maximum size is 20 MB.",
    dimensions: "Reference image dimensions are too large. The maximum edge is 8192 px.",
    decode: "The reference image could not be decoded.",
    save: "The reference image could not be saved. Please try again.",
    generic: "Reference image upload failed.",
} as const;

export type SketchUnderlayUploadErrorCode = "INVALID_FILE" | "DECODE" | "DIMENSIONS" | "SAVE";

export class SketchUnderlayUploadError extends Error {
    readonly code: SketchUnderlayUploadErrorCode;

    constructor(code: SketchUnderlayUploadErrorCode, message: string) {
        super(message);
        this.name = "SketchUnderlayUploadError";
        this.code = code;
    }
}

export type SketchUnderlayFileInfo = { readonly name?: string; readonly type?: string; readonly size: number };

const SKETCH_UNDERLAY_MIME_TYPES: Record<string, true> = { "image/png": true, "image/jpeg": true, "image/webp": true };
const SKETCH_UNDERLAY_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"];

export function validateSketchUnderlayFile(file: SketchUnderlayFileInfo): string | undefined {
    if (file.size > SKETCH_UNDERLAY_MAX_BYTES) return SKETCH_ERRORS.tooLarge;
    const type = (file.type ?? "").split(";")[0].trim().toLowerCase();
    if (type) return SKETCH_UNDERLAY_MIME_TYPES[type] ? undefined : SKETCH_ERRORS.type;
    const name = (file.name ?? "").toLowerCase();
    return SKETCH_UNDERLAY_EXTENSIONS.some((extension) => name.endsWith(extension)) ? undefined : SKETCH_ERRORS.type;
}

export function sketchUnderlayDimensionsError(width: number, height: number): string | undefined {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return SKETCH_ERRORS.decode;
    if (width > SKETCH_UNDERLAY_MAX_EDGE || height > SKETCH_UNDERLAY_MAX_EDGE || width * height > SKETCH_UNDERLAY_MAX_PIXELS) return SKETCH_ERRORS.dimensions;
    return undefined;
}

export function sketchUnderlayErrorMessage(error: unknown): string {
    if (error instanceof SketchUnderlayUploadError) return error.message;
    if (error instanceof PluginError) return getPluginErrorMessage(error);
    return SKETCH_ERRORS.generic;
}
