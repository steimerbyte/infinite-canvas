import type { ToolName } from "./schemas.js";
import { nextCanvasX } from "./tools.js";
import type { CanvasSnapshot } from "./types.js";

export type CanvasToolRequest = { name: "canvas_apply_ops"; input: Record<string, unknown> };

/** Converts high-level canvas tool calls into batch operations executable by the frontend. */
export function buildCanvasToolRequest(name: ToolName, input: Record<string, unknown>, state: CanvasSnapshot | null, createId: () => string): CanvasToolRequest {
    if (name === "canvas_apply_ops") return { name, input };
    if (name === "canvas_create_text_nodes") {
        const data = input as { items: Array<{ text: string; title?: string; x?: number; y?: number; width?: number; height?: number }>; x?: number; y?: number; gap?: number; direction?: "row" | "column" };
        const x = Number(data.x ?? nextCanvasX(state));
        const y = Number(data.y ?? 0);
        const gap = Number(data.gap ?? 40);
        let offset = 0;
        return applyOps(data.items.map((item) => {
            const op = textNodeOp(item, item.x ?? (data.direction === "row" ? x + offset : x), item.y ?? (data.direction === "row" ? y : y + offset));
            offset += (data.direction === "row" ? item.width ?? 340 : item.height ?? 240) + gap;
            return op;
        }));
    }
    if (name === "canvas_create_generation_flow") return applyOps(generationFlowOps(input, state, createId));
    throw new Error(`Unknown tool: ${name}`);
}

/** Creates a unified batch canvas operation request. */
function applyOps(ops: unknown[]): CanvasToolRequest {
    return { name: "canvas_apply_ops", input: { ops } };
}

/** Creates a text node operation. */
function textNodeOp(input: { id?: string; text?: string; title?: string; width?: number; height?: number }, x: number, y: number) {
    return { type: "add_node", id: input.id, nodeType: "text", title: input.title, position: { x, y }, width: input.width, height: input.height, metadata: { content: input.text || "", status: "success", fontSize: 14 } };
}

/** Creates the target node and connects the specified reference assets directly into it. */
function generationFlowOps(input: Record<string, unknown>, state: CanvasSnapshot | null, createId: () => string) {
    const mode = generationMode(input.mode);
    const id = `${mode}-${createId()}`;
    const prompt = String(input.prompt || "");
    const referenceNodeIds = (input.referenceNodeIds ?? []) as string[];
    const metadata = cleanRecord({
        prompt,
        model: input.model,
        size: input.size,
        quality: input.quality,
        ...(mode === "text" ? { textCount: input.count } : { count: input.count }),
        seconds: input.seconds,
        vquality: input.vquality,
        generateAudio: input.generateAudio,
        watermark: input.watermark,
        videoMode: input.videoMode,
        audioVoice: input.audioVoice,
        audioFormat: input.audioFormat,
        audioSpeed: input.audioSpeed,
        audioInstructions: input.audioInstructions,
    });
    return [
        { type: "add_node", id, nodeType: mode, title: input.title || generationTitle(mode), metadata,
            position: { x: input.x ?? nextCanvasX(state), y: input.y ?? 0 }, width: input.width, height: input.height },
        ...referenceNodeIds.map((fromNodeId) => ({ type: "connect_nodes", fromNodeId, toNodeId: id })),
        { type: "select_nodes", ids: [id] },
        ...(input.autoRun ? [runGenerationOp(id, mode, prompt)] : []),
    ];
}

/** Creates a canvas operation that triggers node generation. */
function runGenerationOp(nodeId: string, mode?: string, prompt?: string) {
    return { type: "run_generation", nodeId, mode, prompt };
}

/** Normalizes an unknown generation mode to a mode supported by canvas. */
function generationMode(value: unknown): "text" | "image" | "video" | "audio" {
    return value === "text" || value === "video" || value === "audio" ? value : "image";
}

/** Gets the default node title for a generation mode. */
function generationTitle(mode: "text" | "image" | "video" | "audio") {
    if (mode === "text") return "Text Generation";
    if (mode === "video") return "Video Generation";
    if (mode === "audio") return "Audio Generation";
    return "Image Generation";
}

/** Removes generation parameters that are not set on the object. */
function cleanRecord(value: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined && item !== ""));
}
