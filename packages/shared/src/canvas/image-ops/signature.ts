import { normalizeImageOps } from "./params.js";
import { isIdentityImageTransform, normalizeImageTransform } from "./transform.js";
import type { ImageOp, ImageTransform } from "./types.js";

export type ProcessingOpsSignatureInput = {
    sourceNodeId: string;
    storageKey?: string;
    url?: string;
    sourceTransform?: Partial<ImageTransform> | null;
    ops: readonly ImageOp[];
};

/**
 * Signature of a processing node's inputs: source identity/asset, source orientation and canonical ops.
 *
 * Backwards compatibility: for legacy single-LUT metadata { lut, lutMix } without an orientation
 * transform the signature is byte-identical to the previous workbench format:
 * JSON.stringify([sourceNodeId, storageKey ?? "", url ?? "", lut.kind, lut.preset ?? "", lut.key ?? "", mix])
 * so existing projects don't re-bake. Any adjust op, multiple/mixed ops or non-identity sourceTransform
 * uses the versioned "image-ops-v1" tuple instead.
 */
export function processingOpsSignature(input: ProcessingOpsSignatureInput): string {
    const ops = normalizeImageOps(input.ops);
    const transform = normalizeImageTransform(input.sourceTransform);
    const identityTransform = isIdentityImageTransform(transform);
    if (identityTransform && ops.length === 1 && ops[0].kind === "lut") {
        const op = ops[0];
        return JSON.stringify([
            input.sourceNodeId,
            input.storageKey ?? "",
            input.url ?? "",
            op.lut.kind,
            op.lut.preset ?? "",
            op.lut.key ?? "",
            op.mix,
        ]);
    }
    return JSON.stringify([
        input.sourceNodeId,
        input.storageKey ?? "",
        input.url ?? "",
        "image-ops-v1",
        transform,
        ops,
    ]);
}
