import { Copy, RefreshCw, Sparkles, Square, Tags as TagsIcon } from "lucide-react";
import type { CanvasNodeContext } from "@infinite-canvas/plugin-sdk";
import { canvasApply, nodeGenerate, nodeStop } from "@infinite-canvas/plugin-sdk/builtin";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { createCanvasNode } from "@workbench/lib/canvas/canvas-node-factory";
import { isNodeGenerationStopped } from "@workbench/lib/canvas/confirm-node-stop";
import { hostActions, runNodeCommand } from "@workbench/lib/canvas/host-actions";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { composeDerivedNode } from "@workbench/lib/canvas/node-creation";
import { buildNodeGenerationContext } from "@workbench/components/canvas/canvas-node-generation";
import { nodeDeleteTool, nodeInfoTool, registerBuiltinToolGroup } from "./builtin-tool-registry";

function startTagsGeneration(ctx: CanvasNodeContext) {
    return ctx.commands.execute(nodeGenerate, { nodeId: ctx.node.id, mode: "text", prompt: "" }, { scope: ctx.scope }).catch((error) => {
        if (!isNodeGenerationStopped(error)) throw error;
    });
}

export function registerBuiltinTagsTools() {
    const disposeGenerateTags = registerBuiltinToolGroup({
        tools: [["generate-tags", (ctx) => {
            if (ctx.node.type === CanvasNodeType.Tags) return null;
            const resource = readNodeResource(ctx.node, "render", ctx.scope);
            if (resource?.kind !== "image" || !(resource.storageKey || resource.url)) return null;
            return {
                title: "Generate tags",
                label: "Tags",
                icon: <TagsIcon className="size-4" />,
                run: async () => {
                    const node = createCanvasNode(CanvasNodeType.Tags, { x: 0, y: 0 });
                    const { transaction } = composeDerivedNode(ctx.node, node, { connect: true, openPanel: false });
                    await ctx.commands.execute(canvasApply, transaction, { scope: ctx.scope });
                    try {
                        await ctx.commands.execute(nodeGenerate, { nodeId: node.id, mode: "text", prompt: "" }, { scope: ctx.scope });
                    } catch (error) {
                        if (!isNodeGenerationStopped(error)) throw error;
                    }
                },
            };
        }]],
    });
    const disposeTags = registerBuiltinToolGroup({
        prefix: "tags",
        appliesTo: [CanvasNodeType.Tags],
        tools: [
            ["generate", (ctx) => {
                const generating = Boolean(ctx.isGenerating || ctx.node.metadata?.status === "loading");
                const hasContent = Boolean(ctx.node.metadata?.content?.trim());
                const hasImage = buildNodeGenerationContext(ctx.node.id, ctx.getNodes(), ctx.getConnections(), "", ctx.scope).referenceImages.length > 0;
                return {
                    title: hasContent ? "Regenerate tags" : "Generate tags",
                    label: hasContent ? "Regenerate" : "Generate",
                    icon: hasContent ? <RefreshCw className="size-4" /> : <Sparkles className="size-4" />,
                    disabled: generating || !hasImage,
                    run: () => startTagsGeneration(ctx),
                };
            }],
            ["copy", (ctx) => {
                const content = ctx.node.metadata?.content ?? "";
                return {
                    title: "Copy tags",
                    label: "Copy tags",
                    icon: <Copy className="size-4" />,
                    disabled: !content.trim(),
                    run: () => hostActions.nodeCopyTags({ nodeId: ctx.node.id }),
                };
            }],
            ["stop", (ctx) => (ctx.isGenerating || ctx.node.metadata?.status === "loading") ? {
                title: "Stop generating tags",
                label: "Stop",
                icon: <Square className="size-4 fill-current" />,
                run: runNodeCommand(ctx, nodeStop, { nodeId: ctx.node.id, confirm: true }),
            } : null],
            nodeInfoTool(),
            nodeDeleteTool(),
        ],
    });
    return [disposeGenerateTags, disposeTags];
}
