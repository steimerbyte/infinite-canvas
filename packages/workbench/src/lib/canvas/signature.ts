import type { CanvasNodeMetadata } from "@infinite-canvas/shared/canvas/schema/canvas";
import { PluginError, getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { fitNodeSize } from "./canvas-node-size";

export const MAX_SIGNATURE_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_SIGNATURE_EDGE = 8192;
export const MAX_SIGNATURE_PIXELS = 40_000_000;
export const ALPHA_SCAN_MAX_EDGE = 512;
export const MIN_SIGNATURE_IMAGE_NODE_EDGE = 240;
export const PNG_SIGNATURE_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export const SIGNATURE_ERRORS = {
    type: "Only PNG images are supported.",
    tooLarge: "Signature image is too large. The maximum size is 20 MB.",
    decode: "The PNG file could not be decoded.",
    dimensions: "Signature image dimensions are too large. The maximum edge is 8192 px.",
    save: "The signature image could not be saved. Please try again.",
    generic: "Signature upload failed.",
} as const;

export const SIGNATURE_NO_TRANSPARENCY_WARNING = "No transparency detected — use a PNG with a transparent background for best results.";

export type SignatureFileInfo = { readonly name?: string; readonly type?: string; readonly size: number };
export type SignatureUploadErrorCode = "INVALID_FILE" | "DECODE" | "DIMENSIONS" | "SAVE";

export class SignatureUploadError extends Error {
    readonly code: SignatureUploadErrorCode;

    constructor(code: SignatureUploadErrorCode, message: string) {
        super(message);
        this.name = "SignatureUploadError";
        this.code = code;
    }
}

export function isPngBytes(bytes: ArrayLike<number>) {
    if (bytes.length < PNG_SIGNATURE_BYTES.length) return false;
    for (let index = 0; index < PNG_SIGNATURE_BYTES.length; index++) {
        if (bytes[index] !== PNG_SIGNATURE_BYTES[index]) return false;
    }
    return true;
}

export function validateSignatureFileBasics(file: SignatureFileInfo) {
    if (file.size > MAX_SIGNATURE_FILE_BYTES) return SIGNATURE_ERRORS.tooLarge;
    const type = (file.type ?? "").split(";")[0].trim().toLowerCase();
    if (type ? type !== "image/png" : !(file.name ?? "").toLowerCase().endsWith(".png")) return SIGNATURE_ERRORS.type;
    return undefined;
}

export function signatureDimensionsError(width: number, height: number) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return SIGNATURE_ERRORS.decode;
    if (width > MAX_SIGNATURE_EDGE || height > MAX_SIGNATURE_EDGE || width * height > MAX_SIGNATURE_PIXELS) return SIGNATURE_ERRORS.dimensions;
    return undefined;
}

/** Alpha scan over RGBA pixels: transparency requires both a non-opaque pixel and a visible pixel. */
export function detectAlphaFromRgba(data: ArrayLike<number>) {
    let hasTransparency = false;
    let hasVisible = false;
    for (let index = 3; index < data.length; index += 4) {
        const alpha = data[index] ?? 255;
        if (alpha < 255) hasTransparency = true;
        if (alpha > 0) hasVisible = true;
        if (hasTransparency && hasVisible) break;
    }
    return { hasTransparency, hasVisible, hasAlpha: hasTransparency && hasVisible };
}

export function signatureErrorMessage(error: unknown) {
    if (error instanceof SignatureUploadError) return error.message;
    if (error instanceof PluginError) return getPluginErrorMessage(error);
    return SIGNATURE_ERRORS.generic;
}

/** Clears signature metadata without deleting the uploaded blob, so undo can restore it. */
export const CLEAR_SIGNATURE_METADATA: CanvasNodeMetadata = {
    content: "",
    storageKey: undefined,
    naturalWidth: undefined,
    naturalHeight: undefined,
    bytes: undefined,
    mimeType: undefined,
    fileName: undefined,
    hasAlpha: undefined,
    status: "idle",
    errorDetails: undefined,
    mediaKind: "image",
};

/** Fit the signature node into the default box, upscaling small files so the preview stays visible. */
export function fitSignatureNodeSize(width: number, height: number, maxWidth = 340, maxHeight = 240) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const scale = Math.min(maxWidth / w, maxHeight / h);
    return { width: w * scale, height: h * scale };
}

/** Fit a created Image node, keeping small signature PNGs at a usable minimum size. */
export function fitSignatureImageNodeSize(width: number, height: number, maxWidth = 640, maxHeight = 640, minEdge = MIN_SIGNATURE_IMAGE_NODE_EDGE) {
    const size = fitNodeSize(width, height, maxWidth, maxHeight);
    const longEdge = Math.max(size.width, size.height);
    if (longEdge >= minEdge) return size;
    const scale = minEdge / Math.max(1, longEdge);
    return { width: size.width * scale, height: size.height * scale };
}
