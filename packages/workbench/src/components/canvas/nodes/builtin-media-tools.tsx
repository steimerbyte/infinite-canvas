import { Download, FolderPlus, Music2, RefreshCw, Video } from "lucide-react";
import { nodeRetry } from "@infinite-canvas/plugin-sdk/builtin";
import { CanvasNodeType, isWebVideoTaskOwner } from "@infinite-canvas/shared/canvas/schema/canvas";
import { hostActions, runNodeCommand } from "@workbench/lib/canvas/host-actions";
import { hasNodeMedia } from "@workbench/lib/media-source";
import { models } from "@workbench/services/api/models/runtime";
import { nodeDeleteTool, nodeInfoTool, nodeRetryTool, registerBuiltinToolGroup, type BuiltinToolEntry } from "./builtin-tool-registry";

export function registerBuiltinMediaTools() {
    const disposers = [CanvasNodeType.Video, CanvasNodeType.Audio].map((kind) => {
        const name = kind === CanvasNodeType.Audio ? "audio" : "video";
        const tools: BuiltinToolEntry[] = [nodeInfoTool(), nodeDeleteTool()];
        if (kind === CanvasNodeType.Video) tools.push(["query-task", (ctx) => {
            const task = ctx.node.metadata?.webVideoTask;
            if (!task || models.tasks || !ctx.scope.projectId || !isWebVideoTaskOwner(ctx.scope.projectId, ctx.node, task) || (!task.paused && ctx.node.metadata?.status === "loading")) return null;
            return { title: "Query video generation status by task ID", label: "Get task status", icon: <RefreshCw className="size-4" />, run: runNodeCommand(ctx, nodeRetry, { nodeId: ctx.node.id }) };
        }]);
        tools.push(nodeRetryTool({ when: (ctx) => !ctx.node.metadata?.webVideoTask }));
        if (kind === CanvasNodeType.Video) tools.push(["save-asset", (ctx) => hasNodeMedia(ctx.node)
            ? { title: "Add to My Assets", label: "Save asset", icon: <FolderPlus className="size-4" />, run: () => hostActions.nodeSaveAsset({ nodeId: ctx.node.id }) } : null]);
        tools.push(["download", (ctx) => hasNodeMedia(ctx.node)
            ? { title: kind === CanvasNodeType.Audio ? "Download audio" : "Download video", label: "Download", icon: <Download className="size-4" />, run: () => hostActions.nodeDownloadResource({ nodeId: ctx.node.id }) } : null]);
        tools.push(["replace", (ctx) => ({ title: `${hasNodeMedia(ctx.node) ? "Replace" : "Upload"} ${name}`, label: `${hasNodeMedia(ctx.node) ? "Replace" : "Upload"} ${name}`, icon: kind === CanvasNodeType.Audio ? <Music2 className="size-4" /> : <Video className="size-4" />, run: () => hostActions.canvasOpenMediaPicker({ nodeId: ctx.node.id }) })]);
        return registerBuiltinToolGroup({ prefix: kind, appliesTo: [kind], tools });
    });
    return () => { for (const dispose of disposers) dispose(); };
}
