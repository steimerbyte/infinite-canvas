import { useCallback, useSyncExternalStore, type CSSProperties } from "react";
import { Copy, LoaderCircle, RefreshCw, Sparkles, Square } from "lucide-react";
import { toast } from "sonner";
import type { CanvasNodeContentProps, CanvasNodeContext } from "@infinite-canvas/plugin-sdk";
import { canvasApply, nodeGenerate, nodeStop } from "@infinite-canvas/plugin-sdk/builtin";
import { CanvasNodeType, type CanvasNodeMetadata } from "@infinite-canvas/shared/canvas/schema/canvas";
import { PluginError, getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import type { CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";
import { buildNodeGenerationContext } from "@workbench/components/canvas/canvas-node-generation";
import { CanvasNodeReferenceBar } from "@workbench/components/canvas/canvas-node-reference-bar";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { isNodeGenerationStopped } from "@workbench/lib/canvas/confirm-node-stop";
import { hostActions } from "@workbench/lib/canvas/host-actions";
import { TAGS_PLACEHOLDER } from "@workbench/lib/canvas/tags";

const IGNORED_PLUGIN_CODES = ["PLUGIN_INACTIVE", "PLUGIN_SCOPE_CLOSED", "PLUGIN_PROJECT_CHANGED"];

function ignoredTagError(error: unknown) {
    return isNodeGenerationStopped(error) || error instanceof PluginError && IGNORED_PLUGIN_CODES.includes(error.code);
}

function useTagsSnapshot(ctx: CanvasNodeContext) {
    const read = useCallback(() => {
        const snapshot = ctx.getSnapshot();
        const node = snapshot.nodes.find((item) => item.id === ctx.node.id) ?? ctx.node;
        const upstreamIds = new Set(snapshot.connections.filter((edge) => edge.toNodeId === node.id).map((edge) => edge.fromNodeId));
        const upstream = snapshot.nodes.filter((item) => upstreamIds.has(item.id));
        const groupIds = new Set(upstream.filter((item) => item.type === CanvasNodeType.Group).map((item) => item.id));
        const related = snapshot.nodes.filter((item) => upstreamIds.has(item.id) || (item.metadata?.groupId !== undefined && groupIds.has(item.metadata.groupId)));
        return JSON.stringify([
            node.metadata?.content ?? "",
            node.metadata?.status ?? "",
            node.metadata?.errorDetails ?? "",
            node.metadata?.model ?? "",
            node.metadata?.reasoningEffort ?? "",
            related.map((item) => [item.id, item.type, item.title, item.metadata?.storageKey ?? "", item.metadata?.content ?? "", item.metadata?.mediaKind ?? "", item.metadata?.status ?? ""]),
        ]);
    }, [ctx]);
    useSyncExternalStore(ctx.subscribe, read, read);
}

export function TagsContent({ ctx }: CanvasNodeContentProps) {
    const theme = ctx.theme as WorkbenchCanvasTheme;
    useTagsSnapshot(ctx);
    const node = ctx.getNode(ctx.node.id) ?? ctx.node;
    const content = node.metadata?.content ?? "";
    const status = node.metadata?.status;
    const loading = Boolean(ctx.isGenerating || status === "loading");
    const hasContent = Boolean(content.trim());
    const hasImage = buildNodeGenerationContext(node.id, ctx.getNodes(), ctx.getConnections(), "", ctx.scope).referenceImages.length > 0;
    const connectedNodes = ctx.getUpstream();
    const nodes = ctx.getNodes();
    const errorText = status === "error" ? node.metadata?.errorDetails || "Tag generation failed" : undefined;

    const report = (error: unknown) => {
        if (ctx.scope.signal.aborted || ignoredTagError(error)) return;
        toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
    };
    const updateContent = (value: string) => {
        const metadata: CanvasNodeMetadata = status === "error"
            ? { content: value, status: value.trim() ? "success" : "idle", errorDetails: undefined }
            : { content: value };
        void ctx.commands.execute(canvasApply, {
            ops: [{ type: "update_node", id: node.id, metadata }],
            coalesceKey: `tags:${node.id}`,
        }, { scope: ctx.scope }).catch(report);
    };
    const generate = () => {
        if (loading || !hasImage) return;
        void ctx.commands.execute(nodeGenerate, { nodeId: node.id, mode: "text", prompt: "" }, { scope: ctx.scope }).catch(report);
    };
    const stop = () => {
        void ctx.commands.execute(nodeStop, { nodeId: node.id, confirm: true }, { scope: ctx.scope }).catch(report);
    };
    const copy = () => {
        if (!hasContent) return;
        void hostActions.nodeCopyTags({ nodeId: node.id }, ctx.scope.signal).catch((error) => {
            if (ctx.scope.signal.aborted || ignoredTagError(error)) return;
            toast.error("Copy failed. Please copy manually.", workbenchMessageOptions.error);
        });
    };
    const disconnectReference = (fromNodeId: string, toNodeId: string) => {
        const ids = ctx.getConnections().filter((edge) => edge.fromNodeId === fromNodeId && edge.toNodeId === toNodeId).map((edge) => edge.id);
        void ctx.commands.execute(canvasApply, { ops: [{ type: "delete_connections", ids }] }, { scope: ctx.scope }).catch(report);
    };
    const startReferenceSelection = (nodeId: string) => {
        void hostActions.nodeSelectReferences({ nodeId }, ctx.scope.signal).catch(report);
    };
    const stopPropagation = (event: { stopPropagation(): void }) => event.stopPropagation();

    return (
        <div className="relative flex h-full w-full flex-col gap-1.5 rounded-none p-3" data-tags-node="">
            <div
                data-canvas-no-zoom
                data-tags-field=""
                className="flex min-h-[56px] flex-1 items-stretch gap-2 rounded-none border px-3 py-2"
                style={{ background: theme.node.panel, borderColor: theme.node.stroke }}
                onWheel={stopPropagation}
            >
                <textarea
                    data-tags-input=""
                    aria-label="Tags"
                    rows={2}
                    value={content}
                    readOnly={loading}
                    aria-busy={loading}
                    placeholder={TAGS_PLACEHOLDER}
                    spellCheck={false}
                    className="thin-scrollbar min-h-[38px] min-w-0 flex-1 resize-none self-stretch select-text bg-transparent text-sm leading-5 outline-none placeholder:text-[var(--tags-placeholder)]"
                    style={{ color: theme.node.text, "--tags-placeholder": theme.node.placeholder } as CSSProperties}
                    onChange={(event) => updateContent(event.target.value)}
                    onMouseDown={stopPropagation}
                    onPointerDown={stopPropagation}
                    onWheel={stopPropagation}
                />
                <button
                    type="button"
                    data-tags-copy=""
                    aria-label="Copy tags"
                    title={hasContent ? "Copy tags" : "No tags to copy"}
                    disabled={!hasContent}
                    className="fd-focus-visible shrink-0 self-start rounded-none p-1.5 transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) disabled:pointer-events-none disabled:opacity-35 motion-reduce:transition-none"
                    style={{ color: theme.node.muted }}
                    onMouseDown={stopPropagation}
                    onPointerDown={stopPropagation}
                    onClick={(event) => { event.stopPropagation(); copy(); }}
                >
                    <Copy className="size-4" />
                </button>
            </div>

            <div
                data-canvas-no-zoom
                data-tags-references=""
                className="shrink-0"
                onMouseDown={stopPropagation}
                onPointerDown={stopPropagation}
                onWheel={stopPropagation}
            >
                <CanvasNodeReferenceBar
                    nodeId={node.id}
                    scope={ctx.scope}
                    nodes={nodes}
                    connectedNodes={connectedNodes}
                    onDisconnect={disconnectReference}
                    onStartSelection={startReferenceSelection}
                />
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                <button
                    type="button"
                    data-tags-generate=""
                    aria-label={hasContent ? "Regenerate tags" : "Generate tags"}
                    title={!hasImage ? "Connect an image to generate tags" : loading ? "Generating tags" : hasContent ? "Regenerate tags" : "Generate tags"}
                    disabled={loading || !hasImage}
                    className="fd-focus-visible inline-flex h-8 shrink-0 items-center gap-1.5 rounded-none border px-2.5 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none"
                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.activeText }}
                    onMouseDown={stopPropagation}
                    onPointerDown={stopPropagation}
                    onClick={(event) => { event.stopPropagation(); generate(); }}
                >
                    {hasContent ? <RefreshCw className="size-3.5" /> : <Sparkles className="size-3.5" />}
                    {hasContent ? "Regenerate" : "Generate tags"}
                </button>
                {loading ? (
                    <button
                        type="button"
                        data-tags-stop=""
                        aria-label="Stop generating"
                        title="Stop generating"
                        className="fd-focus-visible inline-flex h-8 shrink-0 items-center gap-1.5 rounded-none border px-2.5 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] motion-reduce:transition-none"
                        style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.status.error }}
                        onMouseDown={stopPropagation}
                        onPointerDown={stopPropagation}
                        onClick={(event) => { event.stopPropagation(); stop(); }}
                    >
                        <Square className="size-3.5 fill-current" />
                        Stop
                    </button>
                ) : null}
                <div data-tags-status="" className="min-w-[84px] flex-1 text-right text-[11px] leading-4" aria-live="polite">
                    {loading ? (
                        <span role="status" className="inline-flex items-center gap-1" style={{ color: theme.node.muted }}>
                            <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />
                            Generating tags…
                        </span>
                    ) : errorText ? (
                        <span className="line-clamp-2" style={{ color: theme.status.error }} title={errorText}>{errorText}</span>
                    ) : !hasImage ? (
                        <span className="line-clamp-2" style={{ color: theme.node.muted }} title="Connect an image to generate tags">Connect an image to generate tags</span>
                    ) : status === "success" && hasContent ? (
                        <span style={{ color: theme.status.success }}>Generated</span>
                    ) : hasContent ? (
                        <span style={{ color: theme.node.muted }}>Ready</span>
                    ) : (
                        <span style={{ color: theme.node.muted }}>No tags yet</span>
                    )}
                </div>
            </div>
        </div>
    );
}
