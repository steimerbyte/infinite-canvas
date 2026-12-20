import { useSyncExternalStore } from "react";
import { ImagePlus, LoaderCircle, Maximize2, Type } from "lucide-react";
import { toast } from "sonner";
import { canvasApply, nodeOpenPanel } from "@infinite-canvas/plugin-sdk/builtin";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { normalizeTextLayer } from "@infinite-canvas/shared/canvas/text-layer/schema";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { createCanvasNode } from "@workbench/lib/canvas/canvas-node-factory";
import { composeDerivedNode } from "@workbench/lib/canvas/node-creation";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { findImageUpstream } from "@workbench/lib/canvas/lut/apply";
import {
    getTextLayerRenderState,
    renderTextLayer,
    subscribeTextLayerRender,
    textLayerErrorMessage,
} from "@workbench/lib/canvas/text-layer";
import { nodeDeleteTool, nodeInfoTool, registerBuiltinToolGroup } from "./builtin-tool-registry";

function RenderTextLayerIcon({ nodeId }: { nodeId: string }) {
    const state = useSyncExternalStore(subscribeTextLayerRender, () => getTextLayerRenderState(nodeId), () => getTextLayerRenderState(nodeId));
    return state.status === "loading" ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : <ImagePlus className="size-4" />;
}

export function registerBuiltinTextLayerTools() {
    const disposeCreate = registerBuiltinToolGroup({
        tools: [["create-text-layer", (ctx) => {
            if (ctx.node.type === CanvasNodeType.TextLayer) return null;
            const resource = readNodeResource(ctx.node, "render", ctx.scope);
            if (resource?.kind !== "image" || !(resource.storageKey || resource.url)) return null;
            return {
                title: "Add text layer",
                label: "Text Layer",
                icon: <Type className="size-4" />,
                run: async () => {
                    const node = createCanvasNode(CanvasNodeType.TextLayer, { x: 0, y: 0 });
                    const { transaction, openPanelNodeId } = composeDerivedNode(ctx.node, node, { connect: true, openPanel: true });
                    await ctx.commands.execute(canvasApply, transaction, { scope: ctx.scope });
                    if (openPanelNodeId) await ctx.commands.execute(nodeOpenPanel, { nodeId: openPanelNodeId }, { scope: ctx.scope });
                },
            };
        }]],
    });
    const disposeTextLayer = registerBuiltinToolGroup({
        prefix: "text-layer",
        appliesTo: [CanvasNodeType.TextLayer],
        tools: [
            ["open-panel", (ctx) => ({ title: "Open text layer panel", label: "Edit", icon: <Maximize2 className="size-4" />, run: () => ctx.openPanel() })],
            ["render", (ctx) => {
                const source = findImageUpstream(ctx.getSnapshot(), ctx.node.id, ctx.scope);
                const layer = normalizeTextLayer(ctx.node.metadata?.textLayer);
                const loading = getTextLayerRenderState(ctx.node.id).status === "loading";
                return {
                    title: !source ? "Connect an image node to render" : !layer.text.trim() ? "Add text to render" : "Render text layer to an image node",
                    label: "Render",
                    icon: <RenderTextLayerIcon nodeId={ctx.node.id} />,
                    disabled: !source || !layer.text.trim() || loading,
                    run: () => renderTextLayer(ctx).catch((error) => {
                        if (ctx.scope.signal.aborted) return;
                        void toast.error(textLayerErrorMessage(error), workbenchMessageOptions.error);
                    }),
                };
            }],
            nodeInfoTool(),
            nodeDeleteTool(),
        ],
    });
    return () => { disposeCreate(); disposeTextLayer(); };
}
