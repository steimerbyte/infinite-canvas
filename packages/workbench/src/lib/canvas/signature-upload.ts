import type { CanvasNodeMetadata } from "@infinite-canvas/shared/canvas/schema/canvas";
import { prepareImage } from "@workbench/lib/canvas/canvas-session-media";
import type { UploadedImage } from "@workbench/services/image-storage";
import { storage } from "@workbench/services/storage/runtime";
import {
    ALPHA_SCAN_MAX_EDGE, PNG_SIGNATURE_BYTES, SIGNATURE_ERRORS, SignatureUploadError,
    detectAlphaFromRgba, isPngBytes, signatureDimensionsError, validateSignatureFileBasics,
} from "./signature";

export type SignatureUploadResult = {
    storageKey: string;
    width: number;
    height: number;
    bytes: number;
    fileName: string;
    hasAlpha: boolean;
    metadata: CanvasNodeMetadata;
};

async function scanBitmapAlpha(bitmap: ImageBitmap, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const scale = Math.min(1, ALPHA_SCAN_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return { hasTransparency: true, hasVisible: true, hasAlpha: true };
    context.clearRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const data = context.getImageData(0, 0, width, height).data;
    signal?.throwIfAborted();
    return detectAlphaFromRgba(data);
}

export async function discardSignatureBlob(storageKey: string) {
    await Promise.allSettled([storage.images.removeItem(storageKey), storage.previews.removeItem(storageKey)]);
}

export async function uploadSignatureImage(file: File, signal?: AbortSignal): Promise<SignatureUploadResult> {
    const effectiveSignal = signal ?? new AbortController().signal;
    effectiveSignal.throwIfAborted();
    const basicsError = validateSignatureFileBasics(file);
    if (basicsError) throw new SignatureUploadError("INVALID_FILE", basicsError);

    const header = new Uint8Array(await file.slice(0, PNG_SIGNATURE_BYTES.length).arrayBuffer());
    effectiveSignal.throwIfAborted();
    if (!isPngBytes(header)) throw new SignatureUploadError("INVALID_FILE", SIGNATURE_ERRORS.type);

    let bitmap: ImageBitmap;
    try {
        bitmap = await createImageBitmap(file);
    } catch {
        effectiveSignal.throwIfAborted();
        throw new SignatureUploadError("DECODE", SIGNATURE_ERRORS.decode);
    }

    let width: number;
    let height: number;
    let hasAlpha: boolean;
    try {
        width = bitmap.width;
        height = bitmap.height;
        if (!width || !height) throw new SignatureUploadError("DECODE", SIGNATURE_ERRORS.decode);
        const dimensionsError = signatureDimensionsError(width, height);
        if (dimensionsError) throw new SignatureUploadError("DIMENSIONS", dimensionsError);
        hasAlpha = (await scanBitmapAlpha(bitmap, effectiveSignal)).hasAlpha;
        effectiveSignal.throwIfAborted();
    } finally {
        bitmap.close();
    }

    const png = file.type === "image/png" ? file : file.slice(0, file.size, "image/png");
    let image: Omit<UploadedImage, "url"> & { url?: string };
    try {
        image = await prepareImage(png, effectiveSignal);
    } catch (error) {
        if (effectiveSignal.aborted) throw error;
        if (error instanceof SignatureUploadError) throw error;
        throw new SignatureUploadError("SAVE", SIGNATURE_ERRORS.save);
    }
    const storageKey = image.storageKey;
    if (!storageKey) throw new SignatureUploadError("SAVE", SIGNATURE_ERRORS.save);
    try {
        effectiveSignal.throwIfAborted();
    } catch (error) {
        await discardSignatureBlob(storageKey);
        throw error;
    }

    const fileName = file.name || "signature.png";
    const bytes = file.size;
    const metadata: CanvasNodeMetadata = {
        content: "",
        storageKey,
        mediaKind: "image",
        mimeType: "image/png",
        naturalWidth: width,
        naturalHeight: height,
        bytes,
        status: "success",
        errorDetails: undefined,
        fileName,
        hasAlpha,
    };
    return { storageKey, width, height, bytes, fileName, hasAlpha, metadata };
}
