import type { CanvasNodeDefinition, PluginMenuItem } from "@infinite-canvas/plugin-sdk";
import { menus, nodeCreate } from "@infinite-canvas/plugin-sdk/builtin";
import type { Position } from "@infinite-canvas/shared/canvas/schema/canvas";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { builtinPlugin } from "@workbench/lib/plugins/registry";
import { getNodeDefinition, getNodePluginId, listNodeDefinitions } from "./node-registry";
import type { CanvasSession } from "./canvas-session";

type CreationChoice = {
    definition: CanvasNodeDefinition;
    title: string;
    description?: string;
};

export function registerCanvasCreationMenus(session: CanvasSession, getCanvasCenter: () => Position) {
    return builtinPlugin.extensions.contribute(menus, {
        id: "builtin:canvas-create",
        value: {
            id: "builtin:canvas-create",
            locations: ["canvas.create", "canvas.connectionCreate", "canvas.toolbar", "canvas.extensions"],
            transform: ({ ctx, canvas, target, items }) => {
                if (session.signal.aborted || canvas.projectId !== session.projectId) return items;
                const definitions = listNodeDefinitions();
                let choices: CreationChoice[];
                if (target.location === "canvas.connectionCreate") choices = definitions.filter((definition) => definition.connectionCreateTitle !== undefined).map((definition) => ({
                    definition, title: definition.connectionCreateTitle!, description: definition.connectionCreateDescription ?? definition.description,
                }));
                else if (target.location === "canvas.toolbar") choices = definitions.filter((definition) => definition.showInCreateMenu !== false).map((definition) => ({
                    definition, title: definition.title, description: definition.description,
                }));
                else if (target.location === "canvas.create") choices = definitions.filter((definition) => (getNodePluginId(definition.type) !== "builtin") === Boolean(target.extensions)).map((definition) => ({
                    definition, title: definition.title, description: definition.description,
                }));
                else if (target.location === "canvas.extensions") choices = definitions.filter((definition) => getNodePluginId(definition.type) !== "builtin").map((definition) => ({
                    definition, title: definition.title, description: definition.description,
                }));
                else return items;
                const position = target.location === "canvas.create" || target.location === "canvas.connectionCreate" ? { ...target.position } : null;
                const connection = target.location === "canvas.connectionCreate" ? { nodeId: target.nodeId, handleType: target.handleType } : undefined;
                const actions: PluginMenuItem[] = choices.flatMap(({ definition, title, description }) => {
                    if (getNodeDefinition(definition.type) !== definition) return [];
                    return [{
                        id: `create:${definition.type}`, type: "action", title, icon: definition.icon, description, hidden: definition.showInCreateMenu === false,
                        run: () => {
                            if (getNodeDefinition(definition.type) !== definition) throw new PluginError("PLUGIN_INACTIVE");
                            return ctx.commands.execute(nodeCreate, { type: definition.type, position: position === null ? { ...getCanvasCenter() } : { ...position }, connection }, { scope: canvas.scope });
                        },
                    }];
                });
                if (target.location !== "canvas.toolbar") return [...actions, ...items];
                const index = items.findIndex((item) => item.id === "builtin:create:separator") + 1;
                return [...items.slice(0, index), ...actions, ...items.slice(index)];
            },
        },
    });
}
