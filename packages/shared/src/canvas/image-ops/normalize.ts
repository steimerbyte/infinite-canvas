import { cloneLutReference, normalizeImageOps, normalizeLutMix } from "./params.js";
import type { CanvasLutReference, ImageOp } from "./types.js";

/**
 * Processing metadata read/write rules (additive, schemaVersion stays 1):
 * - Read: a present `imageOps` array always wins (even when empty); otherwise legacy `lut`/`lutMix`
 *   is read as a single LUT op with mix defaulting to 1.
 * - Write (`processingMetadataFromOps`): a stack with exactly one LUT op additionally mirrors
 *   `lut`/`lutMix`; every other stack (including empty or multiple ops) writes `imageOps` and clears
 *   `lut`/`lutMix` to undefined.
 */
export type ProcessingMetadataInput = {
    imageOps?: readonly ImageOp[] | null;
    lut?: CanvasLutReference | null;
    lutMix?: number | null;
};

export function normalizeProcessingOps(metadata?: ProcessingMetadataInput | null): ImageOp[] {
    if (!metadata) return [];
    if (metadata.imageOps !== undefined && metadata.imageOps !== null) return normalizeImageOps(metadata.imageOps);
    if (!metadata.lut) return [];
    return [{ kind: "lut", lut: cloneLutReference(metadata.lut), mix: normalizeLutMix(metadata.lutMix ?? 1) }];
}

export type ProcessingMetadataMirror = {
    imageOps: ImageOp[];
    lut: CanvasLutReference | undefined;
    lutMix: number | undefined;
};

export function processingMetadataFromOps(ops: readonly ImageOp[] | null | undefined): ProcessingMetadataMirror {
    const normalized = normalizeImageOps(ops);
    if (normalized.length === 1 && normalized[0].kind === "lut") {
        const op = normalized[0];
        return { imageOps: normalized, lut: cloneLutReference(op.lut), lutMix: op.mix };
    }
    return { imageOps: normalized, lut: undefined, lutMix: undefined };
}
