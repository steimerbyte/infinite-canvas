import { Download, ImagePlus, Maximize2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { canvasApply, nodeOpenPanel } from "@infinite-canvas/plugin-sdk/builtin";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { createCanvasNode } from "@workbench/lib/canvas/canvas-node-factory";
import { composeDerivedNode } from "@workbench/lib/canvas/node-creation";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { hostActions, runNodeCommand } from "@workbench/lib/canvas/host-actions";
import { createProcessingImageNode } from "./processing";
import { nodeDeleteTool, nodeInfoTool, registerBuiltinToolGroup } from "./builtin-tool-registry";

export function registerBuiltinProcessingTools() {
    const disposeApplyLut = registerBuiltinToolGroup({
        tools: [["apply-lut", (ctx) => {
            if (ctx.node.type === CanvasNodeType.Processing) return null;
            const resource = readNodeResource(ctx.node, "render", ctx.scope);
            if (resource?.kind !== "image" || !(resource.storageKey || resource.url)) return null;
            return {
                title: "Apply LUT",
                label: "Apply LUT",
                icon: <SlidersHorizontal className="size-4" />,
                run: async () => {
                    const node = createCanvasNode(CanvasNodeType.Processing, { x: 0, y: 0 });
                    const { transaction, openPanelNodeId } = composeDerivedNode(ctx.node, node, { connect: true, openPanel: true });
                    await ctx.commands.execute(canvasApply, transaction, { scope: ctx.scope });
                    if (openPanelNodeId) await ctx.commands.execute(nodeOpenPanel, { nodeId: openPanelNodeId }, { scope: ctx.scope });
                },
            };
        }]],
    });
    const disposeProcessing = registerBuiltinToolGroup({
        prefix: "processing",
        appliesTo: [CanvasNodeType.Processing],
        tools: [
            ["open-panel", (ctx) => ({ title: "Open panel", label: "Open panel", icon: <Maximize2 className="size-4" />, run: () => ctx.openPanel() })],
            ["create-image", (ctx) => {
                if (!(ctx.node.metadata?.storageKey || ctx.node.metadata?.content)) return null;
                return { title: "Create image node", label: "Image node", icon: <ImagePlus className="size-4" />, run: () => createProcessingImageNode(ctx) };
            }],
            ["download", (ctx) => {
                const resource = readNodeResource(ctx.node, "render", ctx.scope);
                if (resource?.kind !== "image") return null;
                return { title: "Download image", label: "Download", icon: <Download className="size-4" />, run: () => hostActions.nodeDownloadResource({ nodeId: ctx.node.id }) };
            }],
            ["retry", (ctx) => ctx.node.metadata?.status === "error" ? {
                title: "Retry LUT processing",
                label: "Retry",
                icon: <RefreshCw className="size-4" />,
                run: runNodeCommand(ctx, canvasApply, { ops: [{ type: "update_node", id: ctx.node.id, metadata: { status: "loading", errorDetails: undefined } }] }),
            } : null],
            nodeInfoTool(),
            nodeDeleteTool(),
        ],
    });
    return () => { disposeApplyLut(); disposeProcessing(); };
}
