import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { LoaderCircle, Music2, RefreshCw, Video } from "lucide-react";
import type { CanvasNodeContentProps } from "@infinite-canvas/plugin-sdk";
import type { CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";
import { nodeRetry } from "@infinite-canvas/plugin-sdk/builtin";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { MediaPlayer } from "@workbench/components/media-player";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";

export function MediaContent({ ctx }: CanvasNodeContentProps) {
    const { node, theme: ctxTheme } = ctx;
    const theme = ctxTheme as WorkbenchCanvasTheme;
    if (node.metadata?.status === "loading") return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3" style={{ color: theme.node.activeStroke }}>
            <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span className="fd-micro">Generating</span>
        </div>
    );
    if (node.metadata?.status === "error") return (
        <div className="flex max-w-[260px] flex-col items-center gap-3 px-5 text-center">
            <div className="text-xs leading-5" style={{ color: theme.status.error }}>{node.metadata.errorDetails || "Generation failed"}</div>
            <button
                type="button"
                className="fd-focus-visible inline-flex h-8 items-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] motion-reduce:transition-none"
                style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                onClick={(event) => {
                    event.stopPropagation();
                    void ctx.commands.execute(nodeRetry, { nodeId: node.id }, { scope: ctx.scope }).catch((error) => {
                        if (!ctx.scope.signal.aborted) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
                    });
                }}
                onMouseDown={(event) => event.stopPropagation()}
            >
                <RefreshCw className="size-3.5" />
                {node.metadata.tasks?.length ? "Check original task" : "Retry"}
            </button>
        </div>
    );
    const video = node.type === CanvasNodeType.Video;
    const resource = readNodeResource(node, "render", ctx.scope);
    if (!resource || (resource.kind !== "video" && resource.kind !== "audio") || !(resource.storageKey || resource.url)) return (
        <div className={`flex h-full w-full flex-col items-center justify-center ${video ? "gap-3" : "gap-2"}`} style={{ color: theme.node.placeholder }}>
            {video ? <Video className="size-7 opacity-35" /> : <Music2 className="size-7 opacity-35" />}
            <span className="text-sm">{video ? "Empty video node" : "Empty audio node"}</span>
        </div>
    );
    const source = { kind: resource.kind, storageKey: resource.storageKey, url: resource.url, signal: resource.signal };
    const canvas = { projectId: ctx.getSnapshot().projectId, nodeId: node.id, contributionId: resource.contributionId };
    if (resource.kind === "video") return <MediaPlayer source={source} read={ctx.media.read} canvas={canvas} className="h-full w-full rounded-none bg-well object-contain" />;
    return (
        <div className="flex h-full w-full flex-col justify-center gap-3 px-4" style={{ background: theme.node.fill, color: theme.node.text }}>
            <div className="flex min-w-0 items-center gap-2 text-sm opacity-70">
                <Music2 className="size-4 shrink-0" />
                <span className="truncate">Audio</span>
            </div>
            <MediaPlayer source={source} read={ctx.media.read} canvas={canvas} className="w-full" />
        </div>
    );
}
