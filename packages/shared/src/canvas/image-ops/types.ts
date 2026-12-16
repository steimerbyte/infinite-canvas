import { z } from "zod";
import { IMAGE_ADJUST_RANGES, IMAGE_LUT_MIX_RANGE, type ImageAdjustKind } from "./params.js";

/**
 * LUT reference schema lives here (and is re-exported by canvas/schema/canvas.ts) so image-ops
 * types and the canvas metadata schema can share it without a circular module import.
 */
export const canvasLutReferenceSchema = z.object({
    kind: z.enum(["preset", "file"]),
    preset: z.string().optional(),
    key: z.string().optional(),
    name: z.string(),
    size: z.number().optional(),
});
export type CanvasLutReference = z.infer<typeof canvasLutReferenceSchema>;

function adjustValueSchema(kind: ImageAdjustKind) {
    const range = IMAGE_ADJUST_RANGES[kind];
    return z.number().finite().min(range.min).max(range.max);
}

export const imageOpSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("brightness"), value: adjustValueSchema("brightness") }),
    z.object({ kind: z.literal("contrast"), value: adjustValueSchema("contrast") }),
    z.object({ kind: z.literal("temperature"), value: adjustValueSchema("temperature") }),
    z.object({ kind: z.literal("tint"), value: adjustValueSchema("tint") }),
    z.object({ kind: z.literal("saturation"), value: adjustValueSchema("saturation") }),
    z.object({ kind: z.literal("grayscale"), value: adjustValueSchema("grayscale") }),
    z.object({ kind: z.literal("sepia"), value: adjustValueSchema("sepia") }),
    z.object({ kind: z.literal("vignette"), value: adjustValueSchema("vignette") }),
    z.object({ kind: z.literal("lut"), lut: canvasLutReferenceSchema, mix: z.number().finite().min(IMAGE_LUT_MIX_RANGE.min).max(IMAGE_LUT_MIX_RANGE.max) }),
]);
export type ImageOp = z.infer<typeof imageOpSchema>;
export type ImageLutOp = Extract<ImageOp, { kind: "lut" }>;
export type ImageAdjustOp = Exclude<ImageOp, ImageLutOp>;
export const imageOpsSchema = z.array(imageOpSchema);

export const imageRotationSchema = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
export type ImageRotation = z.infer<typeof imageRotationSchema>;
export const imageTransformSchema = z.object({
    rotate: imageRotationSchema,
    flipH: z.boolean(),
    flipV: z.boolean(),
});
export type ImageTransform = z.infer<typeof imageTransformSchema>;

export const imageExportFormatSchema = z.enum(["png", "jpeg", "webp"]);
export type ImageExportFormat = z.infer<typeof imageExportFormatSchema>;
export const imageExportScaleSchema = z.union([
    z.number().finite().positive(),
    z.object({ width: z.number().finite().positive(), height: z.number().finite().positive() }),
]);
export type ImageExportScale = z.infer<typeof imageExportScaleSchema>;
export const imageExportSpecSchema = z.object({
    format: imageExportFormatSchema,
    quality: z.number().finite().min(0).max(1).optional(),
    background: z.string().optional(),
    scale: imageExportScaleSchema.optional(),
    filename: z.string().optional(),
});
export type ImageExportSpec = z.infer<typeof imageExportSpecSchema>;
