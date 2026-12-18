import { Frame, Hand, MousePointerClick, Ungroup } from "lucide-react";
import { canvasApply, canvasUngroupNodes } from "@infinite-canvas/plugin-sdk/builtin";
import { groupFitPatch } from "@infinite-canvas/shared/canvas/ops/groups";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { getNodeDefinition } from "@workbench/lib/canvas/node-registry";
import { runNodeCommand } from "@workbench/lib/canvas/host-actions";
import { nodeDeleteTool, nodeInfoTool, nodeRetryTool, registerBuiltinToolGroup } from "./builtin-tool-registry";

const EXCLUDED_NODE_TYPES = new Set<string>([
    CanvasNodeType.Image,
    CanvasNodeType.Video,
    CanvasNodeType.Audio,
    CanvasNodeType.Processing,
    CanvasNodeType.Signature,
    CanvasNodeType.Sketch,
    CanvasNodeType.Tags,
    CanvasNodeType.TextLayer,
]);

export function registerBuiltinNodeTools() {
    return registerBuiltinToolGroup({
        appliesTo: (nodeType) => !EXCLUDED_NODE_TYPES.has(nodeType),
        tools: [
            nodeInfoTool(),
            ["ungroup", (ctx) => ctx.node.type === CanvasNodeType.Group && getNodeDefinition(ctx.node.type) ? { title: "Ungroup nodes", label: "Ungroup", icon: <Ungroup className="size-4" />, run: runNodeCommand(ctx, canvasUngroupNodes, { nodeIds: [ctx.node.id] }) } : null],
            ["fit-group", (ctx) => {
                if (ctx.node.type !== CanvasNodeType.Group) return null;
                const patch = groupFitPatch(ctx.node.id, [...ctx.getNodes()]);
                return patch ? { title: "Fit group to contents", label: "Fit group", icon: <Frame className="size-4" />, run: runNodeCommand(ctx, canvasApply, { ops: [{ type: "update_node", id: ctx.node.id, patch, propagateGroupMove: false }] }) } : null;
            }],
            nodeDeleteTool(),
            nodeRetryTool({ when: (ctx) => Boolean(getNodeDefinition(ctx.node.type)) }),
            ["interaction-toggle", (ctx) => {
                const definition = getNodeDefinition(ctx.node.type);
                if (!definition?.interactionToggle || !ctx.node.metadata?.content || definition.forceInteractive?.(ctx.node)) return null;
                const interactive = Boolean(ctx.node.metadata.interactive);
                return {
                    title: interactive ? "Current: Interactive. Click to switch back to Move — drag to move the node" : "Current: Movable. Click to switch to Interactive — operate node content (e.g., rotate panoramas)",
                    label: interactive ? "Move" : "Interact",
                    icon: interactive ? <Hand className="size-4" /> : <MousePointerClick className="size-4" />,
                    active: interactive,
                    run: runNodeCommand(ctx, canvasApply, { ops: [{ type: "update_node", id: ctx.node.id, metadata: { interactive: !interactive } }] }),
                };
            }],
        ],
    });
}
