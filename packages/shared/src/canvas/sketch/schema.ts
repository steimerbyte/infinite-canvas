import { z } from "zod";

export const SKETCH_VERSION = 1;
export const SKETCH_PAPER_WIDTH = 556;
export const SKETCH_PAPER_HEIGHT = 312;

export const sketchColorSchema = z.enum(["ink", "gray", "white", "accent"]);
export type SketchColor = z.infer<typeof sketchColorSchema>;
export const sketchSizeSchema = z.enum(["thin", "medium", "thick"]);
export type SketchSize = z.infer<typeof sketchSizeSchema>;

export const sketchPointSchema = z.tuple([z.number().finite(), z.number().finite(), z.number().min(0).max(1)]);
export type SketchPoint = [number, number, number];

function sketchStrokeElementSchema<K extends "rect" | "ellipse" | "line" | "arrow">(kind: K) {
    return z.object({
        id: z.string().min(1),
        kind: z.literal(kind),
        color: sketchColorSchema,
        size: sketchSizeSchema,
        x1: z.number().finite(),
        y1: z.number().finite(),
        x2: z.number().finite(),
        y2: z.number().finite(),
    });
}

export const sketchElementSchema = z.discriminatedUnion("kind", [
    z.object({
        id: z.string().min(1),
        kind: z.literal("pen"),
        color: sketchColorSchema,
        size: sketchSizeSchema,
        points: z.array(sketchPointSchema).min(1),
    }),
    sketchStrokeElementSchema("rect"),
    sketchStrokeElementSchema("ellipse"),
    sketchStrokeElementSchema("line"),
    sketchStrokeElementSchema("arrow"),
    z.object({
        id: z.string().min(1),
        kind: z.literal("text"),
        color: sketchColorSchema,
        size: sketchSizeSchema,
        x: z.number().finite(),
        y: z.number().finite(),
        text: z.string().min(1),
    }),
]);
export type SketchElement = z.infer<typeof sketchElementSchema>;

export const sketchUnderlaySchema = z.object({
    storageKey: z.string().min(1),
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().finite().positive(),
    naturalWidth: z.number().finite().positive(),
    naturalHeight: z.number().finite().positive(),
    opacity: z.number().min(0).max(1),
    visible: z.boolean(),
    locked: z.boolean(),
    mimeType: z.string().optional(),
    bytes: z.number().optional(),
    fileName: z.string().optional(),
});
export type SketchUnderlay = z.infer<typeof sketchUnderlaySchema>;

export const sketchMetadataSchema = z.object({
    version: z.literal(SKETCH_VERSION),
    paper: z.object({ width: z.number().finite().positive(), height: z.number().finite().positive() }),
    elements: z.array(sketchElementSchema),
    underlay: sketchUnderlaySchema.optional(),
});
export type SketchMetadata = z.infer<typeof sketchMetadataSchema>;

export function emptySketch(): SketchMetadata {
    return { version: SKETCH_VERSION, paper: { width: SKETCH_PAPER_WIDTH, height: SKETCH_PAPER_HEIGHT }, elements: [] };
}

export function parseSketch(value: unknown): SketchMetadata {
    const result = sketchMetadataSchema.safeParse(value);
    return result.success ? result.data : emptySketch();
}

export type SketchTool = "pen" | "eraser" | "rect" | "ellipse" | "line" | "arrow" | "text";

export const SKETCH_COLOR_HEX = {
    ink: "#292524",
    gray: "#8a8479",
    white: "#fffdf8",
    accent: "#2563eb",
} satisfies Record<SketchColor, string>;

export const SKETCH_STROKE_WIDTH = {
    thin: 1.5,
    medium: 2.5,
    thick: 4,
} satisfies Record<SketchSize, number>;

export const SKETCH_TEXT_SIZE = {
    thin: 11,
    medium: 12.5,
    thick: 16,
} satisfies Record<SketchSize, number>;
