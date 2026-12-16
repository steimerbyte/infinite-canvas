import { Download, Eraser, ImagePlus, Maximize2, Upload } from "lucide-react";
import { canvasApply } from "@infinite-canvas/plugin-sdk/builtin";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { hostActions, runNodeCommand } from "@workbench/lib/canvas/host-actions";
import { CLEAR_SIGNATURE_METADATA } from "@workbench/lib/canvas/signature";
import { createSignatureImageNode } from "./signature";
import { nodeDeleteTool, nodeInfoTool, registerBuiltinToolGroup } from "./builtin-tool-registry";

export function registerBuiltinSignatureTools() {
    return registerBuiltinToolGroup({
        prefix: "signature",
        appliesTo: [CanvasNodeType.Signature],
        tools: [
            ["open-panel", (ctx) => ({ title: "Open panel", label: "Open panel", icon: <Maximize2 className="size-4" />, run: () => ctx.openPanel() })],
            ["create-image", (ctx) => {
                if (!(ctx.node.metadata?.storageKey || ctx.node.metadata?.content)) return null;
                return { title: "Create image node", label: "Image node", icon: <ImagePlus className="size-4" />, run: () => createSignatureImageNode(ctx) };
            }],
            ["download", (ctx) => {
                const resource = readNodeResource(ctx.node, "render", ctx.scope);
                if (resource?.kind !== "image") return null;
                return { title: "Download image", label: "Download", icon: <Download className="size-4" />, run: () => hostActions.nodeDownloadResource({ nodeId: ctx.node.id }) };
            }],
            ["replace", (ctx) => {
                const hasImage = Boolean(ctx.node.metadata?.storageKey || ctx.node.metadata?.content);
                return { title: `${hasImage ? "Replace" : "Upload"} signature`, label: hasImage ? "Replace" : "Upload", icon: <Upload className="size-4" />, run: () => ctx.openPanel() };
            }],
            ["clear", (ctx) => {
                if (readNodeResource(ctx.node, "render", ctx.scope)?.kind !== "image") return null;
                return {
                    title: "Remove signature",
                    label: "Remove",
                    icon: <Eraser className="size-4" />,
                    run: runNodeCommand(ctx, canvasApply, { ops: [{ type: "update_node", id: ctx.node.id, metadata: CLEAR_SIGNATURE_METADATA }] }),
                };
            }],
            nodeInfoTool(),
            nodeDeleteTool(),
        ],
    });
}
