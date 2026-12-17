import { prepareImage } from "@workbench/lib/canvas/canvas-session-media";
import type { UploadedImage } from "@workbench/services/image-storage";
import { storage } from "@workbench/services/storage/runtime";
import { SKETCH_ERRORS, SketchUnderlayUploadError, sketchUnderlayDimensionsError, validateSketchUnderlayFile } from "./sketch";

export type SketchUnderlayUploadResult = {
    storageKey: string;
    naturalWidth: number;
    naturalHeight: number;
    bytes: number;
    mimeType: string;
    fileName: string;
};

export async function discardSketchUnderlayBlob(storageKey: string) {
    await Promise.allSettled([storage.images.removeItem(storageKey), storage.previews.removeItem(storageKey)]);
}

export async function uploadSketchUnderlay(file: File, signal?: AbortSignal): Promise<SketchUnderlayUploadResult> {
    const effectiveSignal = signal ?? new AbortController().signal;
    effectiveSignal.throwIfAborted();
    const basicsError = validateSketchUnderlayFile(file);
    if (basicsError) throw new SketchUnderlayUploadError("INVALID_FILE", basicsError);

    let image: Omit<UploadedImage, "url"> & { url?: string };
    try {
        image = await prepareImage(file, effectiveSignal);
    } catch (error) {
        if (effectiveSignal.aborted) throw error;
        if (error instanceof SketchUnderlayUploadError) throw error;
        if (error instanceof Error && error.message === "Failed to read image") throw new SketchUnderlayUploadError("DECODE", SKETCH_ERRORS.decode);
        throw new SketchUnderlayUploadError("SAVE", SKETCH_ERRORS.save);
    }

    const storageKey = image.storageKey;
    if (!storageKey) throw new SketchUnderlayUploadError("SAVE", SKETCH_ERRORS.save);

    const dimensionsError = sketchUnderlayDimensionsError(image.width, image.height);
    if (dimensionsError) {
        await discardSketchUnderlayBlob(storageKey);
        const code = dimensionsError === SKETCH_ERRORS.decode ? "DECODE" : "DIMENSIONS";
        throw new SketchUnderlayUploadError(code, dimensionsError);
    }

    try {
        effectiveSignal.throwIfAborted();
    } catch (error) {
        await discardSketchUnderlayBlob(storageKey);
        throw error;
    }

    return {
        storageKey,
        naturalWidth: image.width,
        naturalHeight: image.height,
        bytes: image.bytes,
        mimeType: image.mimeType || file.type,
        fileName: file.name || "reference.png",
    };
}
