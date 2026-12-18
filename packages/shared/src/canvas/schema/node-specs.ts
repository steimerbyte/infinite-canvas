import { CanvasNodeType, type CanvasNodeMetadata } from "./canvas.js";
import { defaultTextLayer } from "../text-layer/schema.js";

type CanvasNodeSpec = {
    width: number;
    height: number;
    title: string;
    metadata?: CanvasNodeMetadata;
};

export const NODE_SPECS = {
    [CanvasNodeType.Image]: {
        width: 340, height: 240, title: "Image",
        metadata: { content: "", status: "idle" },
    },
    [CanvasNodeType.Text]: {
        width: 340, height: 240, title: "Text",
        metadata: { content: "", status: "idle", fontSize: 14 },
    },
    [CanvasNodeType.Video]: {
        width: 420, height: 236, title: "Video",
        metadata: { content: "", status: "idle" },
    },
    [CanvasNodeType.Audio]: {
        width: 340, height: 120, title: "Audio",
        metadata: { content: "", status: "idle" },
    },
    [CanvasNodeType.Group]: {
        width: 760, height: 480, title: "Group",
        metadata: { status: "idle" },
    },
    [CanvasNodeType.Processing]: {
        width: 340, height: 240, title: "Processing",
        metadata: { content: "", status: "idle", mediaKind: "image", lutMix: 1 },
    },
    [CanvasNodeType.Signature]: {
        width: 340, height: 240, title: "Signature",
        metadata: { content: "", status: "idle", mediaKind: "image" },
    },
    [CanvasNodeType.Sketch]: {
        width: 560, height: 360, title: "Sketch",
        metadata: { content: "", status: "idle" },
    },
    [CanvasNodeType.Tags]: {
        width: 340, height: 220, title: "Tags",
        metadata: { content: "", status: "idle" },
    },
    [CanvasNodeType.TextLayer]: {
        width: 420, height: 300, title: "Text Layer",
        metadata: { content: "", status: "idle", textLayer: defaultTextLayer() },
    },
} satisfies Record<CanvasNodeType, CanvasNodeSpec>;

export const NODE_DEFAULT_SIZE = Object.fromEntries(
    Object.entries(NODE_SPECS).map(([type, { width, height, title }]) => [type, { width, height, title }]),
) as Record<CanvasNodeType, { width: number; height: number; title: string }>;
