import { z } from "zod";

export const TEXT_LAYER_DEFAULT_FONT_ID = "inter";
export const TEXT_LAYER_DEFAULT_FONT_WEIGHT = 600;
export const TEXT_LAYER_FONT_SIZE_MIN = 0.01;
export const TEXT_LAYER_FONT_SIZE_MAX = 1;
export const TEXT_LAYER_LINE_HEIGHT_MIN = 0.8;
export const TEXT_LAYER_LINE_HEIGHT_MAX = 2.5;
export const TEXT_LAYER_MAX_WIDTH_MIN = 0.05;
export const TEXT_LAYER_MAX_WIDTH_MAX = 1;
export const TEXT_LAYER_DEFAULT_COLOR = "#ffffff";

export const textLayerAlignSchema = z.enum(["left", "center", "right"]);
export type TextLayerAlign = z.infer<typeof textLayerAlignSchema>;

export const textLayerMetadataSchema = z.object({
    text: z.string(),
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
    fontSize: z.number().finite().min(TEXT_LAYER_FONT_SIZE_MIN).max(TEXT_LAYER_FONT_SIZE_MAX),
    fontId: z.string().min(1),
    fontWeight: z.number().int().min(100).max(900),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    opacity: z.number().finite().min(0).max(1),
    align: textLayerAlignSchema,
    lineHeight: z.number().finite().min(TEXT_LAYER_LINE_HEIGHT_MIN).max(TEXT_LAYER_LINE_HEIGHT_MAX),
    wrap: z.boolean(),
    maxWidth: z.number().finite().min(TEXT_LAYER_MAX_WIDTH_MIN).max(TEXT_LAYER_MAX_WIDTH_MAX),
    outputNodeId: z.string().min(1).optional(),
});
export type TextLayerMetadata = z.infer<typeof textLayerMetadataSchema>;

export function defaultTextLayer(): TextLayerMetadata {
    return {
        text: "",
        x: 0.08,
        y: 0.12,
        fontSize: 0.08,
        fontId: TEXT_LAYER_DEFAULT_FONT_ID,
        fontWeight: TEXT_LAYER_DEFAULT_FONT_WEIGHT,
        color: TEXT_LAYER_DEFAULT_COLOR,
        opacity: 1,
        align: "left",
        lineHeight: 1.15,
        wrap: true,
        maxWidth: 0.84,
    };
}

const clampNumber = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** Tolerant reader for node metadata: fills defaults and clamps out-of-range values. */
export function normalizeTextLayer(value: unknown): TextLayerMetadata {
    const raw = value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
    const base = defaultTextLayer();
    const outputNodeId = typeof raw.outputNodeId === "string" && raw.outputNodeId.length > 0 ? raw.outputNodeId : undefined;
    const fontWeight = typeof raw.fontWeight === "number" && Number.isFinite(raw.fontWeight) ? Math.min(900, Math.max(100, Math.round(raw.fontWeight))) : base.fontWeight;
    return {
        text: typeof raw.text === "string" ? raw.text : base.text,
        x: clampNumber(raw.x, 0, 1, base.x),
        y: clampNumber(raw.y, 0, 1, base.y),
        fontSize: clampNumber(raw.fontSize, TEXT_LAYER_FONT_SIZE_MIN, TEXT_LAYER_FONT_SIZE_MAX, base.fontSize),
        fontId: typeof raw.fontId === "string" && raw.fontId.trim() ? raw.fontId.trim() : base.fontId,
        fontWeight,
        color: typeof raw.color === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color.toLowerCase() : base.color,
        opacity: clampNumber(raw.opacity, 0, 1, base.opacity),
        align: raw.align === "left" || raw.align === "center" || raw.align === "right" ? raw.align : base.align,
        lineHeight: clampNumber(raw.lineHeight, TEXT_LAYER_LINE_HEIGHT_MIN, TEXT_LAYER_LINE_HEIGHT_MAX, base.lineHeight),
        wrap: typeof raw.wrap === "boolean" ? raw.wrap : base.wrap,
        maxWidth: clampNumber(raw.maxWidth, TEXT_LAYER_MAX_WIDTH_MIN, TEXT_LAYER_MAX_WIDTH_MAX, base.maxWidth),
        ...(outputNodeId ? { outputNodeId } : {}),
    };
}
