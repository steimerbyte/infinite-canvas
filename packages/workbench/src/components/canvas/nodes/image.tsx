import { useState } from "react";
import type { CSSProperties } from "react";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { ChevronRight, Copy, Download, Image as ImageIcon, RefreshCw, Star, Trash2 } from "lucide-react";
import { nanoid } from "nanoid";
import type { CanvasNodeContentProps, ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { canvasApply, nodeOpenPanel, nodePreviewImage, nodeRetry } from "@infinite-canvas/plugin-sdk/builtin";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";
import { transformDimensions } from "@infinite-canvas/shared/canvas/image-ops/transform";
import { formatGenerationError, formatGenerationErrorDetails } from "@workbench/lib/canvas/generation-error-message";
import { hostActions } from "@workbench/lib/canvas/host-actions";
import { formatBytes } from "@workbench/lib/image-utils";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { canvasThemes, type CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { useImageDisplaySource, useImagePreviewUrl } from "@workbench/hooks/use-image-display-source";
import { CanvasNodeBatchFrame } from "../canvas-node-batch-frame";
import { OrientedImage, nodeImageTransform } from "../oriented-image";
import { buildImageSlotCopy, buildImageSlotRemoval, buildImageSlotSelection } from "./image-transactions";

type ImageSlot = NonNullable<NonNullable<ReadonlyCanvasNode["metadata"]>["images"]>[number];
const selectionColor = "var(--canvas-node-activeStroke, #2f80ff)";

export function ImageContent({ ctx }: CanvasNodeContentProps) {
    const { node, theme: ctxTheme, expanded: batchExpanded } = ctx;
    const theme = ctxTheme as WorkbenchCanvasTheme;
    const showImageInfo = useCanvasStore((state) => state.projects.find((project) => project.id === ctx.scope.projectId)?.showImageInfo);
    const resource = readNodeResource(node, "render", ctx.scope);
    const hasImage = resource?.kind === "image";
    const info = showImageInfo && hasImage ? <ImageInfoBar node={node} /> : null;
    const [failedPreview, setFailedPreview] = useState<string>();
    const [failedDisplay, setFailedDisplay] = useState<string>();
    const naturalWidth = node.metadata?.naturalWidth;
    const naturalHeight = node.metadata?.naturalHeight;
    const images = node.metadata?.images || [];
    const batchCount = images.length;
    const isBatchRoot = batchCount > 1;
    const transform = nodeImageTransform(node);
    const orientedNatural = naturalWidth && naturalHeight ? transformDimensions(naturalWidth, naturalHeight, transform) : undefined;
    // Node frame border-2 consumes 4px per axis; rotated layers must fit the padded content box.
    const imageBox = { width: Math.max(1, node.width - 4), height: Math.max(1, node.height - 4) };
    const display = useImageDisplaySource({
        storageKey: hasImage ? resource.storageKey : undefined,
        enabled: hasImage,
        nodeSize: { width: node.width, height: node.height },
        naturalSize: orientedNatural,
        freeResize: node.metadata?.freeResize,
        mimeType: node.metadata?.mimeType,
        viewportK: ctx.scale,
    });
    const run = async (action: () => Promise<unknown>) => {
        try { await action(); } catch (error) {
            if (!ctx.scope.signal.aborted && !(error instanceof PluginError && ["PLUGIN_INACTIVE", "PLUGIN_SCOPE_CLOSED", "PLUGIN_PROJECT_CHANGED"].includes(error.code))) toast.error(formatGenerationError(error), workbenchMessageOptions.error);
        }
    };
    const currentNode = () => {
        const current = ctx.getNode(node.id);
        if (!current) throw new PluginError("PLUGIN_NOT_FOUND");
        return current;
    };
    const onViewBatchImage = (slotId?: string) => { void run(() => ctx.commands.execute(nodePreviewImage, { nodeId: node.id, slotId }, { scope: ctx.scope })); };
    const onDownloadBatchImage = (slotId: string, fallbackToNode = false) => {
        const slotResource = readNodeResource(node, "render", ctx.scope, slotId);
        const hasSlotMedia = Boolean(slotResource && slotResource.kind !== "text" && (slotResource.storageKey || slotResource.url));
        void run(() => hostActions.nodeDownloadResource(!hasSlotMedia && fallbackToNode ? { nodeId: node.id } : { nodeId: node.id, slotId }, ctx.scope.signal));
    };
    const onRetryBatchImage = (slotId?: string) => { void run(() => ctx.commands.execute(nodeRetry, { nodeId: node.id, slotId }, { scope: ctx.scope })); };
    const onSetBatchPrimary = (slotId: string) => { void run(() => ctx.commands.execute(canvasApply, { ops: [buildImageSlotSelection(currentNode(), slotId)] }, { scope: ctx.scope })); };
    const onDeleteBatchImage = (slotId: string) => { void run(async () => {
        const result = await ctx.commands.execute(canvasApply, { ops: [buildImageSlotRemoval(currentNode(), slotId)] }, { scope: ctx.scope });
        if ((result.nodes.find((item) => item.id === node.id)?.metadata?.images?.length || 0) < 2) ctx.setExpanded(false);
    }); };
    const onDuplicateBatchImage = (slotId: string) => { void run(async () => {
        const copy = buildImageSlotCopy(currentNode(), slotId, nanoid());
        await ctx.commands.execute(canvasApply, { ops: [{ type: "add_node", node: copy }], selection: { nodeIds: [copy.id], connectionId: null } }, { scope: ctx.scope });
        await ctx.commands.execute(nodeOpenPanel, { nodeId: copy.id }, { scope: ctx.scope });
    }); };
    const onToggleBatch = () => {
        try { ctx.setExpanded(!batchExpanded); } catch (error) { if (!ctx.scope.signal.aborted) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error); }
    };
    const primaryImageId = node.metadata?.primaryImageId || images[0]?.id;
    const primaryImage = images.find((image) => image.id === primaryImageId);
    const primarySource = display.previewUrl;
    const displaySource = display.displayUrl;

    let content;
    if (!isBatchRoot && node.metadata?.status === "loading") content = (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3" style={{ color: theme.node.activeStroke }}>
            <div className="size-10 animate-spin rounded-full border-2" style={{ borderColor: theme.node.stroke, borderTopColor: theme.node.activeStroke }} />
            <span className="text-[10px] tracking-[0.2em]">Generating</span>
        </div>
    );
    else if (!isBatchRoot && node.metadata?.status === "error") content = (
        <div className="flex h-full w-full min-w-0 flex-col items-center justify-center gap-2 overflow-hidden px-3 py-2 text-center">
            <div className="max-h-full min-h-0 w-full max-w-[260px] min-w-0 overflow-y-auto break-words text-xs leading-5 [overflow-wrap:anywhere]" style={{ color: theme.status.error }}>{formatGenerationErrorDetails(node.metadata.errorDetails) || "Generation failed"}</div>
            <button type="button" className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }} onClick={(event) => { event.stopPropagation(); onRetryBatchImage(); }} onMouseDown={(event) => event.stopPropagation()}>
                <RefreshCw className="size-3.5 shrink-0" />{node.metadata.tasks?.length ? "Check original task" : "Retry"}
            </button>
        </div>
    );
    else if (!isBatchRoot && !hasImage) content = <div className="flex h-full w-full flex-col items-center justify-center gap-3" style={{ color: theme.node.placeholder }}>
        <div className="flex size-14 items-center justify-center rounded-2xl" style={{ background: theme.toolbar.activeBg }}><ImageIcon className="size-6 opacity-30" /></div>
        <span className="text-[10px] tracking-[0.18em] opacity-50">Empty image node</span>
    </div>;

    else content = (
        <CanvasNodeBatchFrame batchCount={batchCount} expanded={batchExpanded}>
            {batchExpanded
                ? images
                      .filter((image) => image.id !== primaryImageId)
                      .map((image, index) => <ExpandedImageCard key={image.id} node={node} image={image} index={index} scope={ctx.scope} onView={() => onViewBatchImage(image.id)} onSetPrimary={() => onSetBatchPrimary(image.id)} onDuplicate={() => onDuplicateBatchImage(image.id)} onDownload={() => onDownloadBatchImage(image.id)} onRetry={() => onRetryBatchImage(image.id)} onDelete={() => onDeleteBatchImage(image.id)} />)
                : null}
            <div className="relative h-full w-full overflow-hidden rounded-3xl">
                {primarySource && primarySource !== failedPreview ? (
                    <OrientedImage
                        src={primarySource}
                        alt={node.title}
                        draggable={false}
                        decoding="async"
                        width={naturalWidth}
                        height={naturalHeight}
                        transform={transform}
                        box={imageBox}
                        onDragStart={(event) => event.preventDefault()}
                        onError={() => setFailedPreview(primarySource)}
                        className={`pointer-events-none block h-full w-full select-none ${node.metadata?.freeResize ? "object-fill" : "object-contain"}`}
                    />
                ) : hasImage ? <div className="grid size-full place-items-center" title="Double-click to view image"><ImageIcon className="size-6 opacity-40" /></div> : (
                    <ImageSlotStatus image={primaryImage} />
                )}
                {displaySource && displaySource !== failedDisplay ? (
                    <OrientedImage
                        src={displaySource}
                        alt=""
                        aria-hidden="true"
                        draggable={false}
                        decoding="async"
                        width={naturalWidth}
                        height={naturalHeight}
                        transform={transform}
                        box={imageBox}
                        onDragStart={(event) => event.preventDefault()}
                        onError={() => setFailedDisplay(displaySource)}
                        className={`pointer-events-none absolute inset-0 block h-full w-full select-none ${node.metadata?.freeResize ? "object-fill" : "object-contain"}`}
                    />
                ) : null}
            </div>
            {(primaryImage && (hasImage || primaryImage.status === "error")) || isBatchRoot ? (
                <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-30 flex flex-wrap items-start gap-1.5">
                    {primaryImage && (hasImage || primaryImage.status === "error") ? (
                        <div className="pointer-events-none flex min-w-[80px] flex-1 flex-wrap items-center gap-1.5">
                            {hasImage ? (
                                <button type="button" className="pointer-events-none flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[10px] font-medium opacity-0 shadow-[0_6px_18px_rgba(15,23,42,.16)] backdrop-blur-md transition hover:scale-[1.02] focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current group-hover/node:pointer-events-auto group-hover/node:opacity-100" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.activeText }} title="Download" onClick={(event) => (event.stopPropagation(), onDownloadBatchImage(primaryImage.id, true))}>
                                    <Download className="size-3 shrink-0" />
                                    Download
                                </button>
                            ) : null}
                            {primaryImage.status === "error" ? <BatchImageFailureActions onRetry={() => onRetryBatchImage(primaryImage.id)} onDelete={() => onDeleteBatchImage(primaryImage.id)} /> : null}
                        </div>
                    ) : null}
                    {isBatchRoot ? (
                        <button
                            type="button"
                            className="pointer-events-auto ml-auto flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold shadow-[0_6px_18px_rgba(28,25,23,.16)] backdrop-blur-md transition hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
                            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.activeText }}
                            aria-label={batchExpanded ? "Image group expanded" : "Image group collapsed"}
                            onClick={(event) => {
                                event.stopPropagation();
                                onToggleBatch();
                            }}
                            onMouseDown={(event) => event.stopPropagation()}
                            onPointerDown={(event) => event.stopPropagation()}
                        >
                            <span className="leading-none">{`${batchCount} image${batchCount === 1 ? "" : "s"}`}</span>
                            <ChevronRight className={`size-3.5 opacity-80 transition-transform ${batchExpanded ? "rotate-90" : ""}`} />
                        </button>
                    ) : null}
                </div>
            ) : null}
        </CanvasNodeBatchFrame>
    );
    return <div className="flex h-full w-full items-center justify-center" onDoubleClick={(event) => { if (hasImage) { event.stopPropagation(); onViewBatchImage(); } }}>
        {content}
        {info}
    </div>;
}

function ExpandedImageCard({ node, image, index, scope, onView, onSetPrimary, onDuplicate, onDownload, onRetry, onDelete }: { node: ReadonlyCanvasNode; image: ImageSlot; index: number; scope: ScopeBinding; onView: () => void; onSetPrimary: () => void; onDuplicate: () => void; onDownload: () => void; onRetry: () => void; onDelete: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const resource = readNodeResource(node, "render", scope, image.id);
    const hasImage = resource?.kind === "image";
    const [failedPreview, setFailedPreview] = useState<string>();
    const count = node.metadata?.images?.length || 0;
    const columns = Math.min(count, 4);
    const rows = Math.ceil(count / columns);
    const rootSlot = (rows - 1) * columns;
    const slot = index >= rootSlot ? index + 1 : index;
    const column = slot % columns;
    const row = Math.floor(slot / columns);
    const x = column * (node.width + 18);
    const y = (row - rows + 1) * (node.height + 18);
    const source = useImagePreviewUrl(hasImage ? resource?.storageKey : undefined, hasImage);
    const cardWidth = image.naturalWidth || node.metadata?.naturalWidth;
    const cardHeight = image.naturalHeight || node.metadata?.naturalHeight;

    return (
        <div
            className={`absolute z-20 overflow-hidden rounded-3xl ${hasImage ? "" : "border shadow-[0_18px_50px_rgba(28,25,23,.18)]"}`}
            style={{
                    left: x,
                    top: y,
                    width: node.width,
                    height: node.height,
                    background: "transparent",
                    borderColor: theme.node.stroke,
                    "--batch-from-x": `${-x}px`,
                    "--batch-from-y": `${-y}px`,
                    "--batch-from-rotate": `${4 + index * 2}deg`,
                    animation: `canvas-batch-child-in 320ms ${index * 35}ms cubic-bezier(.2,.85,.18,1) both`,
                } as CSSProperties}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => {
                if (!hasImage || (event.target instanceof Element && event.target.closest("button"))) return;
                event.stopPropagation();
                onView();
            }}
        >
            {source && source !== failedPreview ? <img src={source} alt={node.title} draggable={false} decoding="async" width={cardWidth} height={cardHeight} onDragStart={(event) => event.preventDefault()} onError={() => setFailedPreview(source)} className="pointer-events-none h-full w-full select-none object-contain" /> : hasImage ? <div className="grid size-full place-items-center" title="Double-click to view image"><ImageIcon className="size-6 opacity-40" /></div> : <ImageSlotStatus image={image} />}
            {hasImage || image.status === "error" ? (
                <div className="pointer-events-none absolute inset-x-2 top-2 z-30 flex flex-col items-stretch gap-1.5">
                    {image.status === "error" ? <BatchImageFailureActions placement="end" onRetry={onRetry} onDelete={onDelete} /> : null}
                    {hasImage ? (
                        <div className="pointer-events-none flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover/node:pointer-events-auto group-hover/node:opacity-100">
                            <button type="button" className="flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border px-1.5 text-[10px] font-medium shadow-[0_6px_18px_rgba(15,23,42,.16)] backdrop-blur-md transition hover:scale-[1.02]" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.activeText }} title="Download" onClick={(event) => (event.stopPropagation(), onDownload())}>
                                <Download className="size-3 shrink-0" />
                                <span className="truncate">Download</span>
                            </button>
                            <button type="button" className="flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border px-1.5 text-[10px] font-medium shadow-[0_6px_18px_rgba(15,23,42,.16)] backdrop-blur-md transition hover:scale-[1.02]" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.activeText }} title="Create copy" onClick={(event) => (event.stopPropagation(), onDuplicate())}>
                                <Copy className="size-3 shrink-0" />
                                <span className="truncate">Create copy</span>
                            </button>
                            <button type="button" className="flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border px-1.5 text-[10px] font-medium shadow-[0_6px_18px_rgba(15,23,42,.16)] backdrop-blur-md transition hover:scale-[1.02]" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.activeText }} title="Set as primary image" onClick={(event) => (event.stopPropagation(), onSetPrimary())}>
                                <Star className="size-3 shrink-0" style={{ color: selectionColor }} />
                                <span className="truncate">Set as primary</span>
                            </button>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

function BatchImageFailureActions({ placement = "start", onRetry, onDelete }: { placement?: "start" | "end"; onRetry: () => void; onDelete: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    return (
        <div className={`pointer-events-auto flex min-w-0 flex-wrap items-center gap-1.5 ${placement === "end" ? "self-end" : ""}`}>
            <button type="button" title="Retry" className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium shadow-sm transition hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }} onClick={(event) => (event.stopPropagation(), onRetry())}>
                <RefreshCw className="size-3.5 shrink-0" />
                Retry
            </button>
            <button type="button" className="grid size-8 shrink-0 place-items-center rounded-lg border shadow-sm transition hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }} onClick={(event) => (event.stopPropagation(), onDelete())} aria-label="Delete" title="Delete">
                <Trash2 className="size-3.5" />
            </button>
        </div>
    );
}

function ImageSlotStatus({ image }: { image?: ImageSlot }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    const failed = image?.status === "error";
    return (
        <div className="flex h-full w-full min-w-0 flex-col items-center justify-center gap-2 overflow-hidden px-3 py-2 text-center" style={{ background: theme.node.fill, color: failed ? theme.status.error : theme.node.activeStroke }}>
            {failed ? <span className="max-h-full min-h-0 w-full max-w-[260px] min-w-0 overflow-y-auto break-words text-xs leading-5 [overflow-wrap:anywhere]">{formatGenerationErrorDetails(image?.errorDetails) || "Generation failed"}</span> : <div className="size-10 animate-spin rounded-full border-2" style={{ borderColor: theme.node.stroke, borderTopColor: theme.node.activeStroke }} />}
            {!failed ? <span className="text-[10px] tracking-[0.2em]">Generating</span> : null}
        </div>
    );
}

function ImageInfoBar({ node }: { node: ReadonlyCanvasNode }) {
    const dims = transformDimensions(Math.round(node.metadata?.naturalWidth || node.width), Math.round(node.metadata?.naturalHeight || node.height), nodeImageTransform(node));
    const width = dims.width;
    const height = dims.height;
    const size = formatBytes(node.metadata?.bytes || 0);
    return (
        <div className="pointer-events-none absolute bottom-3 right-3 z-40 max-w-[calc(100%-24px)]">
            <span className="max-w-full truncate rounded-md bg-black/55 px-2 py-1 text-[11px] font-medium leading-none text-white backdrop-blur-sm">
                {width} x {height}
                {size ? ` · ${size}` : ""}
            </span>
        </div>
    );
}

