import { Brush, Camera, Upload, Copy, Download, Eraser, FileText, FlipHorizontal2, FlipVertical2, FolderPlus, Grid2x2, ImageDown, Images, Lock, LockOpen, Maximize2, RotateCcw, RotateCcwSquare, RotateCw, Scissors, ZoomIn } from "lucide-react";
import type { CanvasNodeContext } from "@infinite-canvas/plugin-sdk";
import { canvasApply, nodePreviewImage } from "@infinite-canvas/plugin-sdk/builtin";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { composeImageTransform } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { hasNodeMedia } from "@workbench/lib/media-source";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { hostActions, runNodeCommand } from "@workbench/lib/canvas/host-actions";
import { nodeImageTransform } from "../oriented-image";
import { nodeDeleteTool, nodeInfoTool, nodeRetryTool, registerBuiltinToolGroup } from "./builtin-tool-registry";

function canTransformImageNode(ctx: CanvasNodeContext) {
    return (ctx.node.metadata?.images?.length ?? 0) <= 1 && readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image";
}

function setImageTransform(ctx: CanvasNodeContext, imageTransform: ImageTransform | undefined) {
    return runNodeCommand(ctx, canvasApply, { ops: [{ type: "update_node", id: ctx.node.id, metadata: { imageTransform } }] });
}

export function registerBuiltinImageTools() {
    return registerBuiltinToolGroup({
        prefix: "image",
        appliesTo: [CanvasNodeType.Image],
        tools: [
            nodeInfoTool(),
            nodeDeleteTool(),
            ["rotate-left", (ctx) => canTransformImageNode(ctx) ? { title: "Rotate left 90°", label: "Rotate left", icon: <RotateCcw className="size-4" />, run: setImageTransform(ctx, composeImageTransform(nodeImageTransform(ctx.node), { rotate: 270 })) } : null],
            ["rotate-right", (ctx) => canTransformImageNode(ctx) ? { title: "Rotate right 90°", label: "Rotate right", icon: <RotateCw className="size-4" />, run: setImageTransform(ctx, composeImageTransform(nodeImageTransform(ctx.node), { rotate: 90 })) } : null],
            ["flip-horizontal", (ctx) => canTransformImageNode(ctx) ? { title: "Flip horizontally", label: "Flip horizontal", icon: <FlipHorizontal2 className="size-4" />, run: setImageTransform(ctx, composeImageTransform(nodeImageTransform(ctx.node), { flipH: true })) } : null],
            ["flip-vertical", (ctx) => canTransformImageNode(ctx) ? { title: "Flip vertically", label: "Flip vertical", icon: <FlipVertical2 className="size-4" />, run: setImageTransform(ctx, composeImageTransform(nodeImageTransform(ctx.node), { flipV: true })) } : null],
            ["reset-transform", (ctx) => canTransformImageNode(ctx) && nodeImageTransform(ctx.node) ? { title: "Reset rotation and flips", label: "Reset transform", icon: <RotateCcwSquare className="size-4" />, run: setImageTransform(ctx, undefined) } : null],
            ["clear", (ctx) => {
                const metadata = ctx.node.metadata;
                const images = metadata?.images ?? [];
                const hasResult = readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" || images.length > 0 || metadata?.status === "success" || metadata?.status === "error";
                if (!hasResult) return null;
                const generating = ctx.isGenerating || metadata?.status === "loading" || images.some((image) => image.status === "loading");
                return {
                    title: "Clear image", label: "Clear", icon: <Eraser className="size-4" />, disabled: generating,
                    run: runNodeCommand(ctx, canvasApply, { ops: [{ type: "update_node", id: ctx.node.id, metadata: {
                        content: "", storageKey: undefined, naturalWidth: undefined, naturalHeight: undefined, bytes: undefined, mimeType: undefined,
                        images: [], primaryImageId: undefined, tasks: undefined, errorDetails: undefined, status: "idle", imageTransform: undefined,
                    } }] }),
                };
            }],
            nodeRetryTool(),
            ["save-asset", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "Add to My Assets", label: "Save asset", icon: <FolderPlus className="size-4" />, run: () => hostActions.nodeSaveAsset({ nodeId: ctx.node.id }) } : null],
            ["download", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? {
                title: "Download image", label: "Download", icon: <Download className="size-4" />,
                run: () => nodeImageTransform(ctx.node)
                    ? hostActions.nodeExportImage({ nodeId: ctx.node.id, spec: {} })
                    : hostActions.nodeDownloadResource({ nodeId: ctx.node.id }),
            } : null],
            ["export", (ctx) => (ctx.node.metadata?.images?.length ?? 0) > 1 ? null : readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "Export image as PNG, JPEG, or WebP", label: "Export…", icon: <ImageDown className="size-4" />, run: () => hostActions.nodeOpenImageEditor({ nodeId: ctx.node.id, tool: "export" }) } : null],
            ["copy-prompt", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "Copy prompt used to generate this image", label: "Copy prompt", icon: <Copy className="size-4" />, run: () => hostActions.nodeCopyPrompt({ nodeId: ctx.node.id }) } : null],
            ["reverse-prompt", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "Create text node with reverse-engineered prompt", label: "Reverse prompt", icon: <FileText className="size-4" />, run: () => hostActions.nodeCreateImageReversePrompt({ nodeId: ctx.node.id }) } : null],
            ["replace", (ctx) => ({ title: `${hasNodeMedia(ctx.node) ? "Replace" : "Upload"} image`, label: `${hasNodeMedia(ctx.node) ? "Replace" : "Upload"} image`, icon: <Upload className="size-4" />, run: () => hostActions.canvasOpenMediaPicker({ nodeId: ctx.node.id }) })],
            ["replace-asset", (ctx) => ({ title: "Replace image from My Assets", label: "Swap asset", icon: <Images className="size-4" />, run: () => hostActions.nodeOpenAssetPicker({ nodeId: ctx.node.id }) })],
            ["resize", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? {
                title: ctx.node.metadata?.freeResize ? "Switch to locked aspect ratio" : "Switch to free aspect ratio",
                label: ctx.node.metadata?.freeResize ? "Free ratio" : "Lock ratio",
                icon: ctx.node.metadata?.freeResize ? <LockOpen className="size-4" /> : <Lock className="size-4" />,
                active: Boolean(ctx.node.metadata?.freeResize), defaultVisible: false,
                run: () => hostActions.nodeSetImageFreeResize({ nodeId: ctx.node.id, freeResize: !ctx.node.metadata?.freeResize }),
            } : null],
            ["mask", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "Add mask and edit locally", label: "Local edit", icon: <Brush className="size-4" />, run: () => hostActions.nodeOpenImageEditor({ nodeId: ctx.node.id, tool: "mask" }) } : null],
            ["crop", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "Crop and generate new node", label: "Crop", icon: <Scissors className="size-4" />, run: () => hostActions.nodeOpenImageEditor({ nodeId: ctx.node.id, tool: "crop" }) } : null],
            ["split", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "Split image by rows and columns", label: "Split", icon: <Grid2x2 className="size-4" />, run: () => hostActions.nodeOpenImageEditor({ nodeId: ctx.node.id, tool: "split" }) } : null],
            ["upscale", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "Upscale image resolution", label: "Upscale", icon: <ZoomIn className="size-4" />, run: () => hostActions.nodeOpenImageEditor({ nodeId: ctx.node.id, tool: "upscale" }) } : null],
            ["angle", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "Generate angles", label: "Multi-angle", icon: <Camera className="size-4" />, defaultVisible: false, run: () => hostActions.nodeOpenImageEditor({ nodeId: ctx.node.id, tool: "angle" }) } : null],
            ["view", (ctx) => readNodeResource(ctx.node, "render", ctx.scope)?.kind === "image" ? { title: "View image details", label: "View full size", icon: <Maximize2 className="size-4" />, run: runNodeCommand(ctx, nodePreviewImage, { nodeId: ctx.node.id }) } : null],
        ],
    });
}
