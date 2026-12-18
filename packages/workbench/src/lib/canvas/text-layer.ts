import { nanoid } from "nanoid";
import type { CanvasNodeContext } from "@infinite-canvas/plugin-sdk";
import { canvasApply } from "@infinite-canvas/plugin-sdk/builtin";
import type { CanvasDocumentOp } from "@infinite-canvas/shared/canvas/ops/apply";
import { CanvasNodeType, type CanvasNodeData, type CanvasNodeMetadata } from "@infinite-canvas/shared/canvas/schema/canvas";
import { isIdentityImageTransform, normalizeImageTransform, transformDimensions } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { layoutTextLayer, textLayerShadowCanvasSettings, type TextLayerLayout } from "@infinite-canvas/shared/canvas/text-layer/layout";
import { normalizeTextLayer, type TextLayerMetadata } from "@infinite-canvas/shared/canvas/text-layer/schema";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";
import { imageMetadata } from "./canvas-node-factory";
import { fitNodeSize } from "./canvas-node-size";
import { prepareImage } from "./canvas-session-media";
import { ensureOfflineFont, type ResolvedOfflineFont } from "./fonts/runtime";
import { drawOrientedImage } from "./image-ops/render";
import { decodeImageBitmap, findImageUpstream, type ProcessingImageSource } from "./lut/apply";
import { readImageBlob } from "@workbench/services/image-storage";

export const TEXT_LAYER_ERRORS = {
    noSource: "Connect an image node to render the text layer.",
    sourceUnavailable: "The source image is no longer available.",
    decode: "The source image could not be decoded.",
    canvas: "Text rendering is not available in this browser.",
    encode: "The text layer image could not be encoded.",
    save: "The rendered image could not be saved. Please try again.",
    generic: "Text layer rendering failed.",
} as const;

export type TextLayerRenderState = { status: "idle" | "loading" | "error"; error?: string };

const IDLE_RENDER_STATE: TextLayerRenderState = { status: "idle" };
const renderStates = new Map<string, TextLayerRenderState>();
const renderStateListeners = new Set<() => void>();
const activeRenders = new Set<string>();

export function getTextLayerRenderState(nodeId: string): TextLayerRenderState {
    return renderStates.get(nodeId) ?? IDLE_RENDER_STATE;
}

export function subscribeTextLayerRender(listener: () => void) {
    renderStateListeners.add(listener);
    return () => { renderStateListeners.delete(listener); };
}

function setTextLayerRenderState(nodeId: string, state: TextLayerRenderState) {
    if (state.status === "idle") renderStates.delete(nodeId);
    else renderStates.set(nodeId, state);
    for (const listener of [...renderStateListeners]) listener();
}

export function clearTextLayerRenderError(nodeId: string) {
    if (renderStates.get(nodeId)?.status === "error") setTextLayerRenderState(nodeId, IDLE_RENDER_STATE);
}

/** Batch image nodes do not expose a node-level orientation transform. */
export function sourceImageTransform(source: ProcessingImageSource | null | undefined): ImageTransform | undefined {
    if (!source || (source.node.metadata?.images?.length ?? 0) > 1) return undefined;
    const transform = source.node.metadata?.imageTransform;
    return transform && !isIdentityImageTransform(transform) ? normalizeImageTransform(transform) : undefined;
}

export function textLayerErrorMessage(error: unknown) {
    if (error instanceof PluginError) return error.code === "PLUGIN_NOT_FOUND" ? TEXT_LAYER_ERRORS.sourceUnavailable : getPluginErrorMessage(error);
    if (error instanceof Error && (Object.values(TEXT_LAYER_ERRORS) as string[]).includes(error.message)) return error.message;
    return TEXT_LAYER_ERRORS.generic;
}

let measureContext: CanvasRenderingContext2D | null = null;

function measureCanvasText(font: string, text: string) {
    if (!measureContext) {
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");
        if (!context) throw new Error(TEXT_LAYER_ERRORS.canvas);
        measureContext = context;
    }
    if (measureContext.font !== font) measureContext.font = font;
    return measureContext.measureText(text).width;
}

export function computeTextLayerLayout(layer: TextLayerMetadata, naturalWidth: number, naturalHeight: number, resolved: ResolvedOfflineFont): TextLayerLayout {
    const fontSizePx = Math.max(1, layer.fontSize * Math.max(1, naturalHeight));
    return layoutTextLayer(layer, naturalWidth, naturalHeight, `${resolved.weight} ${fontSizePx}px ${resolved.cssFamily}`, measureCanvasText);
}

function fillTextLayerLines(context: CanvasRenderingContext2D, layout: TextLayerLayout) {
    for (const line of layout.lines) {
        if (line.text) context.fillText(line.text, layout.originX + line.x, layout.originY + line.y);
    }
}

function drawPlainTextLayer(context: CanvasRenderingContext2D, layout: TextLayerLayout, scale: number) {
    context.save();
    context.scale(scale, scale);
    context.globalAlpha = layout.opacity;
    context.fillStyle = layout.color;
    context.font = layout.font;
    context.textAlign = "left";
    context.textBaseline = "top";
    fillTextLayerLines(context, layout);
    context.restore();
}

/** Draws the overlay in natural image coordinates; the caller owns the base transform and passes the extra scale. */
export function drawTextLayer(context: CanvasRenderingContext2D, layout: TextLayerLayout, scale: number) {
    if (!layout.hasText) return;
    if (!layout.shadowEnabled || layout.shadows.length === 0) {
        drawPlainTextLayer(context, layout, scale);
        return;
    }
    const settings = textLayerShadowCanvasSettings(layout.shadows, scale);
    const spread = Math.max(0, ...layout.shadows.map((shadow) => Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY)) + shadow.blur * 3));
    const padding = layout.fontSizePx + spread;
    const canvas = context.canvas;
    const left = Math.max(0, Math.floor((layout.originX - padding) * scale));
    const top = Math.max(0, Math.floor((layout.originY - padding) * scale));
    const right = Math.min(canvas.width, Math.ceil((layout.originX + layout.blockWidth + padding) * scale));
    const bottom = Math.min(canvas.height, Math.ceil((layout.originY + layout.blockHeight + padding) * scale));
    const width = right - left;
    const height = bottom - top;
    if (width <= 0 || height <= 0) return;
    const offscreen = document.createElement("canvas");
    offscreen.width = width;
    offscreen.height = height;
    const offscreenContext = offscreen.getContext("2d");
    if (!offscreenContext) {
        drawPlainTextLayer(context, layout, scale);
        return;
    }
    offscreenContext.setTransform(scale, 0, 0, scale, -left, -top);
    offscreenContext.fillStyle = layout.color;
    offscreenContext.font = layout.font;
    offscreenContext.textAlign = "left";
    offscreenContext.textBaseline = "top";
    offscreenContext.globalAlpha = 1;
    for (const shadow of settings) {
        offscreenContext.save();
        offscreenContext.shadowColor = shadow.color;
        offscreenContext.shadowOffsetX = shadow.offsetX;
        offscreenContext.shadowOffsetY = shadow.offsetY;
        offscreenContext.shadowBlur = shadow.blur;
        fillTextLayerLines(offscreenContext, layout);
        offscreenContext.restore();
    }
    offscreenContext.save();
    offscreenContext.shadowColor = "transparent";
    offscreenContext.shadowOffsetX = 0;
    offscreenContext.shadowOffsetY = 0;
    offscreenContext.shadowBlur = 0;
    fillTextLayerLines(offscreenContext, layout);
    offscreenContext.restore();
    context.save();
    context.scale(scale, scale);
    context.globalAlpha = layout.opacity;
    context.drawImage(offscreen, left / scale, top / scale, width / scale, height / scale);
    context.restore();
}

function canvasToPngBlob(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<Blob> {
    signal.throwIfAborted();
    const { promise, resolve, reject } = Promise.withResolvers<Blob>();
    const abort = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", abort, { once: true });
    canvas.toBlob((blob) => {
        signal.removeEventListener("abort", abort);
        if (signal.aborted) reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
        else if (blob) resolve(blob);
        else reject(new Error(TEXT_LAYER_ERRORS.encode));
    }, "image/png");
    return promise;
}

/** Renders the source image 1:1 with the text overlay and updates the connected output Image node in one undoable transaction. */
export async function renderTextLayer(ctx: CanvasNodeContext): Promise<void> {
    const nodeId = ctx.node.id;
    if (activeRenders.has(nodeId)) return;
    const initial = ctx.getNode(nodeId);
    if (!initial || initial.type !== CanvasNodeType.TextLayer) throw new PluginError("PLUGIN_NOT_FOUND");
    const source = findImageUpstream(ctx.getSnapshot(), nodeId, ctx.scope);
    if (!source) {
        const error = new Error(TEXT_LAYER_ERRORS.noSource);
        setTextLayerRenderState(nodeId, { status: "error", error: error.message });
        throw error;
    }
    const requested = normalizeTextLayer(initial.metadata?.textLayer);
    activeRenders.add(nodeId);
    setTextLayerRenderState(nodeId, { status: "loading" });
    let bitmap: ImageBitmap | undefined;
    const scopeSignal = ctx.scope.signal;
    try {
        scopeSignal.throwIfAborted();
        const signal = source.resource.signal ? AbortSignal.any([scopeSignal, source.resource.signal]) : scopeSignal;
        const blob = await readImageBlob(source.resource.storageKey, source.resource.url, { signal }).catch((error) => {
            if (signal.aborted) throw error;
            throw new Error(TEXT_LAYER_ERRORS.sourceUnavailable);
        });
        signal.throwIfAborted();
        const resolved = await ensureOfflineFont(requested.fontId, requested.fontWeight, requested.text || "Aa");
        signal.throwIfAborted();
        try {
            bitmap = await decodeImageBitmap(blob, signal);
        } catch (error) {
            if (signal.aborted) throw error;
            throw new Error(TEXT_LAYER_ERRORS.decode);
        }
        const transform = sourceImageTransform(source);
        const oriented = transformDimensions(bitmap.width, bitmap.height, transform);
        const sourceLayer: CanvasImageSource = transform ? drawOrientedImage(bitmap, bitmap.width, bitmap.height, transform).canvas : bitmap;
        const width = oriented.width;
        const height = oriented.height;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error(TEXT_LAYER_ERRORS.canvas);
        context.drawImage(sourceLayer, 0, 0, width, height);
        const layout = computeTextLayerLayout(requested, width, height, resolved);
        drawTextLayer(context, layout, 1);
        const png = await canvasToPngBlob(canvas, signal);
        signal.throwIfAborted();
        const image = await prepareImage(png, signal).catch((error) => {
            if (signal.aborted) throw error;
            throw new Error(TEXT_LAYER_ERRORS.save);
        });
        signal.throwIfAborted();
        const currentSnapshot = ctx.getSnapshot();
        const current = ctx.getNode(nodeId);
        if (!current || current.type !== CanvasNodeType.TextLayer) {
            setTextLayerRenderState(nodeId, IDLE_RENDER_STATE);
            return;
        }
        const currentLayer = normalizeTextLayer(current.metadata?.textLayer);
        const imageOutputMetadata: CanvasNodeMetadata = { ...imageMetadata(image), content: image.url ?? "", mediaKind: "image" };
        const fitSize = fitNodeSize(width, height, 640, 640);
        const previousOutput = currentLayer.outputNodeId ? currentSnapshot.nodes.find((node) => node.id === currentLayer.outputNodeId) : undefined;
        const connected = previousOutput?.type === CanvasNodeType.Image && currentSnapshot.connections.some((edge) => edge.fromNodeId === nodeId && edge.toNodeId === previousOutput.id);
        const ops: CanvasDocumentOp[] = [];
        let outputNodeId: string;
        if (connected && previousOutput) {
            outputNodeId = previousOutput.id;
            const previousAspect = previousOutput.width / previousOutput.height;
            const nextAspect = width / height;
            const sameAspect = previousOutput.width > 0 && previousOutput.height > 0 && Math.abs(nextAspect - previousAspect) <= Math.max(1, nextAspect) * 1e-4;
            const previousMetadata = previousOutput.metadata as CanvasNodeMetadata | undefined;
            const outputMetadata: CanvasNodeMetadata = previousMetadata ? { ...previousMetadata, ...imageOutputMetadata } : { ...imageOutputMetadata };
            ops.push({
                type: "update_node",
                id: outputNodeId,
                metadata: outputMetadata,
                ...(sameAspect ? {} : { patch: { width: fitSize.width, height: fitSize.height } }),
            });
        } else {
            outputNodeId = nanoid();
            const outputNode: CanvasNodeData = {
                id: outputNodeId,
                type: CanvasNodeType.Image,
                title: current.title ? `${current.title} image` : "Text layer image",
                position: { x: current.position.x + current.width + 96, y: current.position.y + (current.height - fitSize.height) / 2 },
                width: fitSize.width,
                height: fitSize.height,
                metadata: imageOutputMetadata,
            };
            ops.push({ type: "add_node", node: outputNode });
            ops.push({ type: "connect_nodes", connection: { id: nanoid(), fromNodeId: nodeId, toNodeId: outputNodeId } });
        }
        ops.push({ type: "update_node", id: nodeId, metadata: { textLayer: { ...currentLayer, outputNodeId } } });
        await ctx.commands.execute(canvasApply, { ops }, { scope: ctx.scope });
        setTextLayerRenderState(nodeId, IDLE_RENDER_STATE);
    } catch (error) {
        if (scopeSignal.aborted) {
            setTextLayerRenderState(nodeId, IDLE_RENDER_STATE);
            throw error;
        }
        const message = textLayerErrorMessage(error);
        setTextLayerRenderState(nodeId, { status: "error", error: message });
        throw error;
    } finally {
        bitmap?.close();
        activeRenders.delete(nodeId);
    }
}
