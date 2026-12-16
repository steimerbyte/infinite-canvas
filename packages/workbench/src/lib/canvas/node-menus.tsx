import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter, AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, ArrowLeftRight, Copy, Frame, Group, Plus, Trash2, Ungroup } from "lucide-react";
import type { PluginMenuItem } from "@infinite-canvas/plugin-sdk";
import { canvasApply, canvasDeleteNodes, canvasGroupNodes, canvasUngroupNodes, menus, nodeDuplicate } from "@infinite-canvas/plugin-sdk/builtin";
import { alignSelection, distributeSelection } from "@infinite-canvas/shared/canvas/ops/arrange";
import { groupFitPatch, nodeBounds } from "@infinite-canvas/shared/canvas/ops/groups";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { builtinPlugin } from "@workbench/lib/plugins/registry";
import { hostActions } from "./host-actions";
import type { CanvasSession } from "./canvas-session";

const DUPLICATE_OFFSET = 36;
const ALIGN_OPTIONS = [
    ["builtin:align-left", "left", "Align Left", AlignStartVertical],
    ["builtin:align-center-horizontal", "centerX", "Align Center Horizontal", AlignCenterVertical],
    ["builtin:align-right", "right", "Align Right", AlignEndVertical],
    ["builtin:align-top", "top", "Align Top", AlignStartHorizontal],
    ["builtin:align-center-vertical", "centerY", "Align Center Vertical", AlignCenterHorizontal],
    ["builtin:align-bottom", "bottom", "Align Bottom", AlignEndHorizontal],
] as const;
const DISTRIBUTE_OPTIONS = [
    ["builtin:distribute-horizontal", "horizontal", "Distribute Horizontal", AlignHorizontalDistributeCenter],
    ["builtin:distribute-vertical", "vertical", "Distribute Vertical", AlignVerticalDistributeCenter],
] as const;

async function duplicateNodesWithOffset(nodeIds: string[]) {
    const fragment = await hostActions.canvasCopyNodes({ nodeIds });
    const bounds = nodeBounds(fragment.nodes);
    return hostActions.canvasPasteNodes({
        fragment,
        position: { x: (bounds.left + bounds.right) / 2 + DUPLICATE_OFFSET, y: (bounds.top + bounds.bottom) / 2 + DUPLICATE_OFFSET },
    });
}

export function registerCanvasNodeMenus(session: CanvasSession) {
    return builtinPlugin.extensions.contribute(menus, {
        id: "builtin:canvas-node-actions",
        value: {
            id: "builtin:canvas-node-actions",
            locations: ["canvas.nodeContext", "canvas.connectionContext", "canvas.selectionToolbar"],
            transform: ({ ctx, canvas, target, items }) => {
                if (session.signal.aborted || canvas.projectId !== session.projectId) return items;
                const options = { scope: canvas.scope };
                if (target.location === "canvas.connectionContext") {
                    const snapshot = canvas.getSnapshot();
                    const edge = snapshot.connections.find((connection) => connection.id === target.connectionId);
                    const reverseBlocked = (connection: typeof edge, nodes: typeof snapshot.nodes, connections: typeof snapshot.connections) => {
                        if (!connection || connection.fromNodeId === connection.toNodeId) return true;
                        const from = nodes.find((node) => node.id === connection.fromNodeId);
                        const to = nodes.find((node) => node.id === connection.toNodeId);
                        if (!from || !to || from.type === CanvasNodeType.Group) return true;
                        return connections.some((item) => item.fromNodeId === connection.toNodeId && item.toNodeId === connection.fromNodeId);
                    };
                    return [...items, {
                        id: "builtin:reverse-connection", type: "action", icon: <ArrowLeftRight className="size-4" />, title: "Reverse direction", tooltip: "Swap connection direction",
                        disabled: reverseBlocked(edge, snapshot.nodes, snapshot.connections),
                        run: () => {
                            const current = canvas.getSnapshot();
                            const connection = current.connections.find((item) => item.id === target.connectionId);
                            if (!connection || reverseBlocked(connection, current.nodes, current.connections)) throw new PluginError("PLUGIN_INACTIVE");
                            return ctx.commands.execute(canvasApply, { ops: [
                                { type: "delete_connections", ids: [connection.id] },
                                { type: "connect_nodes", connection: { id: connection.id, fromNodeId: connection.toNodeId, toNodeId: connection.fromNodeId } },
                            ] }, options);
                        },
                    }, {
                        id: "builtin:delete", type: "action", icon: <Trash2 />, title: "Delete", danger: true,
                        run: () => ctx.commands.execute(canvasApply, { ops: [{ type: "delete_connections", ids: [target.connectionId] }] }, options),
                    }];
                }
                if (target.location !== "canvas.nodeContext" && target.location !== "canvas.selectionToolbar") return items;
                const nodeIds = target.location === "canvas.selectionToolbar" ? [...target.nodeIds] : [...canvas.getSelectedIds()];
                const selected = new Set(nodeIds);
                const actions: PluginMenuItem[] = [];
                for (const [command, title, tooltip, Icon] of [[canvasGroupNodes, "Group", "Wrap selected nodes in a group node", Group], [canvasUngroupNodes, "Ungroup", "Remove node grouping", Ungroup]] as const) {
                    if (!ctx.commands.canExecute(command, { nodeIds }, options)) continue;
                    actions.push({
                        id: command === canvasGroupNodes ? "builtin:group" : "builtin:ungroup",
                        type: "action", icon: <Icon className="size-4" />, title, tooltip,
                        run: () => {
                            if (target.location === "canvas.nodeContext") {
                                const current = canvas.getSelectedIds();
                                if (current.length !== selected.size || current.some((id) => !selected.has(id))) throw new PluginError("PLUGIN_INACTIVE");
                            }
                            return ctx.commands.execute(command, { nodeIds }, options);
                        },
                    });
                }
                const assertSelection = () => {
                    if (target.location !== "canvas.nodeContext") return;
                    const current = canvas.getSelectedIds();
                    if (current.length !== selected.size || current.some((id) => !selected.has(id))) throw new PluginError("PLUGIN_INACTIVE");
                };
                const fitPatches = (nodes: Parameters<typeof groupFitPatch>[1]) => nodeIds.flatMap((id) => {
                    const patch = groupFitPatch(id, nodes);
                    return patch ? [{ id, patch }] : [];
                });
                const fitGroupItem = (): PluginMenuItem => ({
                    id: "builtin:fit-groups", type: "action", icon: <Frame className="size-4" />, title: "Fit to contents", tooltip: "Resize groups to wrap their member nodes",
                    disabled: fitPatches(canvas.getSnapshot().nodes).length === 0,
                    run: () => {
                        assertSelection();
                        const patches = fitPatches(canvas.getSnapshot().nodes);
                        return patches.length ? ctx.commands.execute(canvasApply, { ops: patches.map(({ id, patch }) => ({ type: "update_node" as const, id, patch, propagateGroupMove: false })) }, options) : undefined;
                    },
                });
                const moveTo = (moves: Map<string, { x: number; y: number }>) => {
                    const items = [...moves].map(([id, position]) => ({ id, x: position.x, y: position.y }));
                    return ctx.commands.execute(canvasApply, { ops: [{ type: "move_nodes", items }] }, options);
                };
                const alignItems = ALIGN_OPTIONS.map(([id, edge, title, Icon]): PluginMenuItem => ({
                    id, type: "action", icon: <Icon className="size-4" />, title, tooltip: title, showLabel: false,
                    disabled: alignSelection(canvas.getSnapshot().nodes, nodeIds, edge).size === 0,
                    run: () => {
                        assertSelection();
                        const moves = alignSelection(canvas.getSnapshot().nodes, nodeIds, edge);
                        return moves.size ? moveTo(moves) : undefined;
                    },
                }));
                const distributeItems = DISTRIBUTE_OPTIONS.map(([id, axis, title, Icon]): PluginMenuItem => ({
                    id, type: "action", icon: <Icon className="size-4" />, title, tooltip: title, showLabel: false,
                    disabled: distributeSelection(canvas.getSnapshot().nodes, nodeIds, axis).size === 0,
                    run: () => {
                        assertSelection();
                        const moves = distributeSelection(canvas.getSnapshot().nodes, nodeIds, axis);
                        return moves.size ? moveTo(moves) : undefined;
                    },
                }));
                const duplicateSelectionItem = (): PluginMenuItem => ({
                    id: "builtin:duplicate", type: "action", icon: <Copy className="size-4" />, title: "Duplicate", tooltip: "Duplicate", disabled: !nodeIds.length,
                    run: () => {
                        assertSelection();
                        return duplicateNodesWithOffset(nodeIds);
                    },
                });
                if (target.location === "canvas.selectionToolbar") {
                    return [
                        ...actions,
                        fitGroupItem(),
                        { id: "builtin:arrange-separator", type: "separator" },
                        ...alignItems,
                        ...distributeItems,
                        ...(nodeIds.length ? [duplicateSelectionItem()] : []),
                        ...items,
                    ];
                }
                const duplicate = selected.size > 1
                    ? duplicateSelectionItem()
                    : {
                        id: "builtin:duplicate", type: "action", icon: <Plus />, title: "Duplicate",
                        disabled: !ctx.commands.canExecute(nodeDuplicate, { nodeId: target.nodeId }, options),
                        run: () => ctx.commands.execute(nodeDuplicate, { nodeId: target.nodeId }, options),
                    } satisfies PluginMenuItem;
                return [
                    ...actions,
                    fitGroupItem(),
                    duplicate,
                    { id: "builtin:arrange-separator", type: "separator" },
                    ...alignItems,
                    ...distributeItems,
                    ...items,
                    {
                        id: "builtin:delete", type: "action", icon: <Trash2 />, title: "Delete", danger: true,
                        disabled: !ctx.commands.canExecute(canvasDeleteNodes, { nodeIds: [target.nodeId] }, options),
                        run: () => ctx.commands.execute(canvasDeleteNodes, { nodeIds: [target.nodeId] }, options),
                    },
                ];
            },
        },
    });
}
