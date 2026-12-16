import { Info, RefreshCw, Trash2 } from "lucide-react";
import type { CanvasNodeContext, NodeToolContribution } from "@infinite-canvas/plugin-sdk";
import { canvasDeleteNodes, nodeRetry, nodeTools } from "@infinite-canvas/plugin-sdk/builtin";
import { builtinPlugin } from "@workbench/lib/plugins/registry";
import { hostActions, runNodeCommand } from "@workbench/lib/canvas/host-actions";

export type BuiltinToolResolve = NodeToolContribution["resolve"];
export type BuiltinToolEntry = readonly [id: string, resolve: BuiltinToolResolve];
export type BuiltinToolAppliesTo = readonly string[] | ((nodeType: string) => boolean);

export function registerBuiltinToolGroup({ prefix, appliesTo, tools }: {
    prefix?: string;
    appliesTo?: BuiltinToolAppliesTo;
    tools: readonly BuiltinToolEntry[];
}) {
    const matches = (nodeType: string) => {
        if (!appliesTo) return true;
        return typeof appliesTo === "function" ? appliesTo(nodeType) : appliesTo.includes(nodeType);
    };
    const disposers = tools.map(([id, resolve]) => builtinPlugin.extensions.contribute(nodeTools, {
        id: prefix ? `builtin:${prefix}-${id}` : `builtin:${id}`,
        value: { resolve: (ctx) => matches(ctx.node.type) ? resolve(ctx) : null },
    }));
    return () => { for (const dispose of disposers) dispose(); };
}

export function nodeInfoTool(): BuiltinToolEntry {
    return ["info", (ctx) => ({ title: "View node info", label: "Info", icon: <Info className="size-4" />, run: () => hostActions.nodeOpenInfo({ nodeId: ctx.node.id }) })];
}

export function nodeDeleteTool(): BuiltinToolEntry {
    return ["delete", (ctx) => ({ title: "Remove node", label: "Delete", icon: <Trash2 className="size-4" />, danger: true, run: runNodeCommand(ctx, canvasDeleteNodes, { nodeIds: [ctx.node.id] }) })];
}

export function nodeRetryTool(options: { title?: string; when?: (ctx: CanvasNodeContext) => boolean } = {}): BuiltinToolEntry {
    const { title = "Regenerate", when } = options;
    return ["retry", (ctx) => {
        if (ctx.node.metadata?.status !== "error" || (when && !when(ctx))) return null;
        return { title, label: "Retry", icon: <RefreshCw className="size-4" />, run: runNodeCommand(ctx, nodeRetry, { nodeId: ctx.node.id }) };
    }];
}
