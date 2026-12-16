import { createElement } from "react";
import { RefreshCw } from "lucide-react";
import type { NodeToolContribution } from "@infinite-canvas/plugin-sdk";

export const reset: NodeToolContribution = {
    resolve: (ctx) => ctx.node.type === "panorama:viewer" && (ctx.node.metadata?.storageKey || ctx.node.metadata?.content) ? {
        title: "Clear the current panorama and upload a new one", label: "Replace image", icon: createElement(RefreshCw),
        run: () => ctx.transact([{ type: "update_node", id: ctx.node.id, metadata: { content: "", storageKey: undefined } }]),
    } : null,
};
