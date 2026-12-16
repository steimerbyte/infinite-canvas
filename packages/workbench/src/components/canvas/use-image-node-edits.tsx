import { commitHostTransaction } from "@workbench/lib/canvas/host-transaction";
import { useCallback, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { nanoid } from "nanoid";
import type { CommandContext, ImageCropRect, ImageSplitParams, ImageUpscaleParams, ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { nodeOpenPanel } from "@infinite-canvas/plugin-sdk/builtin";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";
import { CanvasNodeType, type CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import { isIdentityImageTransform, normalizeImageTransform, transformDimensions } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { CanvasImageExportDialog } from "@workbench/components/canvas/canvas-image-export-dialog";
import { CanvasNodeAngleDialog } from "@workbench/components/canvas/canvas-node-angle-dialog";
import { CanvasNodeCropDialog } from "@workbench/components/canvas/canvas-node-crop-dialog";
import { CanvasNodeMaskEditDialog } from "@workbench/components/canvas/canvas-node-mask-edit-dialog";
import { CanvasNodeSplitDialog } from "@workbench/components/canvas/canvas-node-split-dialog";
import { CanvasNodeUpscaleDialog } from "@workbench/components/canvas/canvas-node-upscale-dialog";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import { prepareImage } from "@workbench/lib/canvas/canvas-session-media";
import { cropImage, splitImage, upscaleImage } from "@workbench/lib/canvas/canvas-image-data";
import { bakeImageTransform } from "@workbench/lib/canvas/image-ops/transform-render";
import { downloadExportedImage, estimateImageExport, measureImageBlob, type ImageExportSource } from "@workbench/lib/canvas/image-export";
import { fitNodeSize } from "@workbench/lib/canvas/canvas-node-size";
import { imageMetadata } from "@workbench/lib/canvas/canvas-node-factory";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { registerCanvasNodeAsset } from "@workbench/lib/canvas/register-canvas-asset";
import { pluginRegistry } from "@workbench/lib/plugins/registry";
import { bindHostActions } from "@workbench/lib/canvas/host-actions";
import { executeCommand } from "@workbench/lib/plugins/commands";
import { MAX_DIRECT_ORIGINAL_EDGE } from "@workbench/lib/canvas/rendering/tiers";
import { EDITOR_STAGE_EDGE, loadMidTierBlob } from "@workbench/lib/canvas/rendering/tier-cache";
import { loadImagePreview, previewUrlFor, readImageBlob, readImagePreview } from "@workbench/services/image-storage";

type ImageTool = "crop" | "split" | "upscale" | "angle" | "mask" | "export";
type ImageEdit = { tool: "crop"; crop: ImageCropRect } | { tool: "split"; params: ImageSplitParams } | { tool: "upscale"; params: ImageUpscaleParams };
type ImageSize = { width: number; height: number };
type NodeMetadata = NonNullable<ReadonlyCanvasNode["metadata"]>;
const STAGE_TOOL_NAMES: Record<ImageTool, boolean> = { crop: true, split: true, upscale: true, angle: true, mask: true, export: false };
/** Matches the Duplicate/Create copy stagger so repeated editor children do not stack exactly. */
const CHILD_STAGGER_OFFSET = 36;

type EditorRecord = {
    id: string;
    nodeId: string;
    tool: ImageTool;
    scope: ScopeBinding;
    controller: AbortController;
    sourceUrl?: string;
    storageKey?: string;
    dataUrl?: string;
    image: ImageSize | null;
    loadingPreview: boolean;
    ownedUrls: string[];
    stageReady: boolean;
    stageError?: string;
    title?: string;
    mimeType?: string;
    hasAlpha?: boolean;
    transform?: ImageTransform;
    release: () => void;
};

export type ImageNodeEditorProps = {
    nodeId: string;
    scope: ScopeBinding;
    dataUrl?: string;
    image: ImageSize | null;
    loadingPreview: boolean;
    open: boolean;
    onClose: () => void;
    onLoadPreview: () => void;
    stageReady?: boolean;
    stageError?: string;
    title?: string;
    mimeType?: string;
    hasAlpha?: boolean;
    transform?: ImageTransform;
};

function metadataForResource(node: ReadonlyCanvasNode, resource: { storageKey?: string; url?: string }): NodeMetadata | undefined {
    const metadata = node.metadata;
    if (!metadata) return undefined;
    if (resource.storageKey) return resource.storageKey === metadata.storageKey ? metadata : undefined;
    return resource.url === metadata.content ? metadata : undefined;
}

function metadataImageSize(metadata?: NodeMetadata): ImageSize | null {
    return metadata?.naturalWidth && metadata.naturalHeight ? { width: metadata.naturalWidth, height: metadata.naturalHeight } : null;
}

/** Canonical active transform for a single image; batch roots stay unrotated. */
function nodeTransformForEdit(node: ReadonlyCanvasNode): ImageTransform | undefined {
    if ((node.metadata?.images?.length ?? 0) > 1) return undefined;
    const transform = node.metadata?.imageTransform;
    if (!transform || isIdentityImageTransform(transform)) return undefined;
    return normalizeImageTransform(transform);
}

function stageErrorMessage(error: unknown) {
    if (error instanceof PluginError) return getPluginErrorMessage(error);
    return error instanceof Error && error.message ? error.message : getPluginErrorMessage(error);
}

function fitStageDimensions(width: number, height: number): ImageSize {
    const scale = Math.min(1, EDITOR_STAGE_EDGE / Math.max(1, width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function stageImageEstimate(sourceSize: ImageSize | null, transform?: ImageTransform): ImageSize | null {
    if (!sourceSize) return null;
    const oriented = transformDimensions(sourceSize.width, sourceSize.height, transform);
    return Math.max(oriented.width, oriented.height) > MAX_DIRECT_ORIGINAL_EDGE ? fitStageDimensions(oriented.width, oriented.height) : oriented;
}

type PreparedEditStage = { blob: Blob; size: ImageSize; sourceSize: ImageSize; usedMidTier: boolean; fallbackOriginal: boolean };

/**
 * Load the editor working stage: originals up to 4096px are baked directly; larger originals use the
 * cached 3072px mid-tier first (falling back to the original with a visible warning). Active node
 * orientation is applied before sizing so crop/split/upscale/mask operate in the displayed orientation.
 */
async function prepareEditStage(options: { storageKey?: string; sourceUrl?: string; metadataSize: ImageSize | null; transform?: ImageTransform; signal: AbortSignal }): Promise<PreparedEditStage> {
    const { storageKey, sourceUrl, metadataSize, transform, signal } = options;
    signal.throwIfAborted();
    let sourceSize = metadataSize;
    let original: Blob | undefined;
    let stageBlob: Blob | undefined;
    let usedMidTier = false;
    let fallbackOriginal = false;

    if (sourceSize && Math.max(sourceSize.width, sourceSize.height) > MAX_DIRECT_ORIGINAL_EDGE && storageKey) {
        try {
            stageBlob = await loadMidTierBlob(storageKey, EDITOR_STAGE_EDGE, {
                naturalWidth: sourceSize.width,
                naturalHeight: sourceSize.height,
                signal,
                priority: "interactive",
            });
            usedMidTier = true;
        } catch (error) {
            if (signal.aborted) throw error;
            fallbackOriginal = true;
        }
    }
    if (!stageBlob) {
        original = await readImageBlob(storageKey, sourceUrl, { signal });
        signal.throwIfAborted();
        if (!sourceSize) sourceSize = await measureImageBlob(original, signal);
        if (!fallbackOriginal && Math.max(sourceSize.width, sourceSize.height) > MAX_DIRECT_ORIGINAL_EDGE && storageKey) {
            try {
                stageBlob = await loadMidTierBlob(storageKey, EDITOR_STAGE_EDGE, {
                    original,
                    naturalWidth: sourceSize.width,
                    naturalHeight: sourceSize.height,
                    signal,
                    priority: "interactive",
                });
                usedMidTier = true;
            } catch (error) {
                if (signal.aborted) throw error;
                fallbackOriginal = true;
            }
        }
        if (!stageBlob) stageBlob = original;
    }
    signal.throwIfAborted();
    if (!sourceSize) throw new Error("Image dimensions are unavailable.");
    const resolvedSourceSize = sourceSize;
    let resultBlob = stageBlob;
    let resultSize = usedMidTier ? fitStageDimensions(resolvedSourceSize.width, resolvedSourceSize.height) : resolvedSourceSize;
    if (transform) {
        const baked = await bakeImageTransform(stageBlob, transform, { signal });
        signal.throwIfAborted();
        resultBlob = baked.blob;
        resultSize = { width: baked.width, height: baked.height };
    }
    return { blob: resultBlob, size: resultSize, sourceSize: resolvedSourceSize, usedMidTier, fallbackOriginal };
}

function exportSourceFor(node: ReadonlyCanvasNode, resource: { storageKey?: string; url?: string }): ImageExportSource {
    const metadata = metadataForResource(node, resource);
    return {
        storageKey: resource.storageKey,
        url: resource.url,
        transform: nodeTransformForEdit(node),
        mimeType: metadata?.mimeType,
        naturalWidth: metadata?.naturalWidth,
        naturalHeight: metadata?.naturalHeight,
    };
}

function imageTarget(session: CanvasSession, nodeId: string, context: CommandContext) {
    context.signal.throwIfAborted();
    if (session.signal.aborted || context.canvas?.projectId !== session.projectId) throw new PluginError("PLUGIN_PROJECT_CHANGED");
    const node = context.canvas.getNodes().find((item) => item.id === nodeId);
    if (!node) throw new PluginError("PLUGIN_NOT_FOUND");
    const resource = readNodeResource(node, "execute", context.scope);
    if (resource?.kind !== "image" || !(resource.storageKey || resource.url)) throw new PluginError("PLUGIN_NOT_FOUND");
    resource.signal.throwIfAborted();
    return { node, resource };
}

async function editImage(session: CanvasSession, nodeId: string, edit: ImageEdit, context: CommandContext, setDialogNodeId: Dispatch<SetStateAction<string | null>>) {
    const { node, resource } = imageTarget(session, nodeId, context);
    const canvas = context.canvas!;
    const controller = new AbortController();
    const signal = AbortSignal.any([context.signal, session.signal, resource.signal, controller.signal]);
    const revision = session.getSnapshot().revision;
    const check = () => {
        if (signal.aborted) return;
        try {
            const current = imageTarget(session, nodeId, context);
            if (current.node.type !== node.type || current.resource.contributionId !== resource.contributionId || current.resource.storageKey !== resource.storageKey || current.resource.url !== resource.url) controller.abort(new PluginError("PLUGIN_NOT_FOUND"));
        } catch (error) { controller.abort(error); }
    };
    const unsubscribe = session.on("document.committed", check);
    const releaseTarget = session.on("document.committed", (event) => {
        if (event.revision > revision && event.removedNodeIds?.includes(nodeId)) controller.abort(new PluginError("PLUGIN_NOT_FOUND"));
    });
    const unsubscribeRegistry = pluginRegistry.subscribeAll(check);
    try {
        const metadata = metadataForResource(node, resource);
        const transform = nodeTransformForEdit(node);
        const isAiUpscale = edit.tool === "upscale" && edit.params.engine === "ai";
        // Browser editing works on the same oriented stage (original or 3072px tier) the dialog displayed;
        // the AI upscale path keeps using the stored resource unchanged.
        let sourceBlob: Blob | undefined;
        if (!isAiUpscale) {
            const stage = await prepareEditStage({ storageKey: resource.storageKey, sourceUrl: resource.url, metadataSize: metadataImageSize(metadata), transform, signal });
            signal.throwIfAborted();
            sourceBlob = stage.blob;
        }
        const pieces = edit.tool === "split" ? await splitImage(resource, edit.params, signal, sourceBlob) : [{ row: 0, column: 0, blob: edit.tool === "crop" ? await cropImage(resource, edit.crop, signal, sourceBlob) : await upscaleImage(resource, edit.params, signal, sourceBlob) }];
        signal.throwIfAborted();
        const existingChildIds = new Set(canvas.getConnections().filter((connection) => connection.fromNodeId === nodeId).map((connection) => connection.toNodeId));
        const childOffset = existingChildIds.size * CHILD_STAGGER_OFFSET;
        const results = await Promise.allSettled(pieces.map(async (piece) => {
            try {
                const image = await prepareImage(piece.blob, signal);
                const width = Math.min(node.width, Math.max(220, image.width));
                const size = edit.tool === "split" ? { width: node.width / edit.params.columns, height: node.height / edit.params.rows } : edit.tool === "crop" ? { width, height: width * image.height / image.width } : fitNodeSize(image.width, image.height);
                return {
                    id: nanoid(), type: CanvasNodeType.Image,
                    title: edit.tool === "split" ? `${node.title || "Image"} ${piece.row + 1}-${piece.column + 1}` : edit.tool === "crop" ? "Crop Image" : "Upscale Image",
                    position: { x: node.position.x + node.width + 96 + childOffset + piece.column * (size.width + 16), y: node.position.y + childOffset + piece.row * (size.height + 16) },
                    ...size, metadata: { ...imageMetadata(image), prompt: node.metadata?.prompt },
                } satisfies CanvasNodeData;
            } catch (error) { controller.abort(error); throw error; }
        }));
        const children: CanvasNodeData[] = [];
        for (const result of results) {
            if (result.status === "rejected") throw result.reason;
            children.push(result.value);
        }
        check();
        signal.throwIfAborted();
        const snapshot = commitHostTransaction(canvas, [
            ...children.map((child) => ({ type: "add_node" as const, node: child })),
            ...children.map((child) => ({ type: "connect_nodes" as const, connection: { id: nanoid(), fromNodeId: nodeId, toNodeId: child.id } })),
        ], { selection: { nodeIds: children.map((child) => child.id), connectionId: null } });
        signal.throwIfAborted();
        await Promise.all(children.map((child) => registerCanvasNodeAsset(child, "Upload")));
        if (edit.tool === "split") setDialogNodeId(null);
        else await executeCommand(nodeOpenPanel, { nodeId: children[0].id }, { scope: context.scope, signal, session });
        signal.throwIfAborted();
        return snapshot;
    } finally {
        unsubscribe();
        releaseTarget();
        unsubscribeRegistry();
    }
}

export function registerImageNodeEdits(session: CanvasSession, openEditor: (tool: ImageTool, node: ReadonlyCanvasNode, context: CommandContext) => void, setDialogNodeId: Dispatch<SetStateAction<string | null>>) {
    return bindHostActions(session, {
        nodeOpenImageEditor: ({ nodeId, tool }, context) => { openEditor(tool, imageTarget(session, nodeId, context).node, context); },
        nodeCropImage: ({ nodeId, crop }, context) => editImage(session, nodeId, { tool: "crop", crop }, context, setDialogNodeId),
        nodeSplitImage: ({ nodeId, params }, context) => editImage(session, nodeId, { tool: "split", params }, context, setDialogNodeId),
        nodeUpscaleImage: ({ nodeId, params }, context) => editImage(session, nodeId, { tool: "upscale", params }, context, setDialogNodeId),
        nodeExportImage: async ({ nodeId, spec }, context) => {
            const { node, resource } = imageTarget(session, nodeId, context);
            const signal = AbortSignal.any([context.signal, resource.signal]);
            // Download/quick actions keep the established `canvas-image-<id>` base unless a filename was passed explicitly.
            const filename = spec.filename !== undefined ? spec.filename : `canvas-image-${node.id}`;
            await downloadExportedImage(exportSourceFor(node, resource), { ...spec, filename }, { signal });
        },
        nodeEstimateImageExport: async ({ nodeId, spec }, context) => {
            const { node, resource } = imageTarget(session, nodeId, context);
            const signal = AbortSignal.any([context.signal, resource.signal]);
            return estimateImageExport(exportSourceFor(node, resource), spec, { signal });
        },
    });
}

export function useImageNodeEdits(session: CanvasSession, setDialogNodeId: Dispatch<SetStateAction<string | null>>) {
    const records = useRef(new Map<ImageTool, EditorRecord>());
    const [editors, setEditors] = useState<EditorRecord[]>([]);
    const close = useCallback((record: EditorRecord) => {
        if (records.current.get(record.tool) !== record) return;
        records.current.delete(record.tool);
        record.release();
        record.controller.abort(new PluginError("PLUGIN_SCOPE_CLOSED"));
        for (const url of record.ownedUrls) URL.revokeObjectURL(url);
        record.ownedUrls = [];
        setEditors([...records.current.values()]);
    }, []);

    const syncRecord = (record: EditorRecord) => {
        if (records.current.get(record.tool) === record) setEditors([...records.current.values()]);
    };

    const replaceDataUrl = (record: EditorRecord, url: string, owned: boolean) => {
        const previous = record.dataUrl;
        if (owned) record.ownedUrls.push(url);
        record.dataUrl = url;
        if (previous && previous !== url && record.ownedUrls.includes(previous)) {
            URL.revokeObjectURL(previous);
            record.ownedUrls = record.ownedUrls.filter((item) => item !== previous);
        }
    };

    async function runStageLoad(record: EditorRecord, showPreview: boolean) {
        if (record.stageReady || record.loadingPreview) return;
        record.loadingPreview = true;
        record.stageError = undefined;
        syncRecord(record);
        const signal = record.scope.signal;
        try {
            signal.throwIfAborted();
            const node = session.getSnapshot().nodes.find((item) => item.id === record.nodeId);
            if (!node) throw new PluginError("PLUGIN_NOT_FOUND");
            const resource = readNodeResource(node, "execute", record.scope);
            if (resource?.kind !== "image" || resource.storageKey !== record.storageKey || resource.url !== record.sourceUrl) throw new PluginError("PLUGIN_NOT_FOUND");
            const metadata = metadataForResource(node, resource);
            const transform = record.tool === "angle" ? undefined : nodeTransformForEdit(node);
            const metadataSize = metadataImageSize(metadata);

            // Show the cached 768px preview immediately (baked to the active orientation) while the stage loads.
            if (showPreview && record.tool !== "mask" && record.tool !== "angle" && !record.stageReady) {
                try {
                    if (!transform) {
                        const preview = previewUrlFor(record.storageKey);
                        if (preview && records.current.get(record.tool) === record && !signal.aborted) {
                            replaceDataUrl(record, preview, false);
                            syncRecord(record);
                        }
                    } else if (record.storageKey) {
                        const previewBlob = await readImagePreview(record.storageKey);
                        signal.throwIfAborted();
                        if (previewBlob) {
                            const orientedPreview = await bakeImageTransform(previewBlob, transform, { signal });
                            signal.throwIfAborted();
                            if (records.current.get(record.tool) === record && !record.stageReady) {
                                replaceDataUrl(record, URL.createObjectURL(orientedPreview.blob), true);
                                syncRecord(record);
                            }
                        }
                    }
                } catch (error) {
                    if (signal.aborted) throw error;
                    // Preview failures are non-fatal; the full stage below still provides the image.
                }
            }

            const prepared = await prepareEditStage({ storageKey: record.storageKey, sourceUrl: record.sourceUrl, metadataSize, transform, signal });
            signal.throwIfAborted();
            if (records.current.get(record.tool) !== record) return;
            replaceDataUrl(record, URL.createObjectURL(prepared.blob), true);
            record.image = prepared.size;
            record.stageReady = true;
            record.loadingPreview = false;
            record.stageError = undefined;
            if (prepared.usedMidTier) {
                toast.info("Large image: editing uses a 3072px working copy.", { ...workbenchMessageOptions.info, id: `image-stage-${record.nodeId}` });
            } else if (prepared.fallbackOriginal && Math.max(prepared.sourceSize.width, prepared.sourceSize.height) > MAX_DIRECT_ORIGINAL_EDGE) {
                toast.warning("Could not prepare the 3072px working copy; editing uses the original resolution.", { ...workbenchMessageOptions.warning, id: `image-stage-${record.nodeId}` });
            }
            syncRecord(record);
        } catch (error) {
            if (!signal.aborted && records.current.get(record.tool) === record) {
                console.error("[canvas] image editor stage", record.nodeId, error);
                const message = stageErrorMessage(error);
                toast.error(message, workbenchMessageOptions.error);
                record.stageError = message;
                record.loadingPreview = false;
                syncRecord(record);
            }
        } finally {
            if (!signal.aborted && records.current.get(record.tool) === record && record.loadingPreview) {
                record.loadingPreview = false;
                syncRecord(record);
            }
        }
    }

    useLayoutEffect(() => {
        const dispose = registerImageNodeEdits(session, (tool, node, context) => {
            if (tool === "export" && (node.metadata?.images?.length ?? 0) > 1) return;
            const previous = records.current.get(tool);
            if (previous) close(previous);
            const { resource } = imageTarget(session, node.id, context);
            const revision = session.getSnapshot().revision;
            const controller = new AbortController();
            const scope = Object.freeze({ ...context.scope, signal: AbortSignal.any([context.signal, session.signal, resource.signal, controller.signal]) });
            scope.signal.throwIfAborted();
            const metadata = metadataForResource(node, resource);
            const metadataSize = metadataImageSize(metadata);
            const transform = nodeTransformForEdit(node);
            const orientedSourceSize = metadataSize ? transformDimensions(metadataSize.width, metadataSize.height, transform) : null;
            const stepTools = tool === "crop" || tool === "split" || tool === "upscale";
            const rawPreview = previewUrlFor(resource.storageKey);
            const initialDataUrl = tool === "export" || tool === "angle" || (stepTools && !transform) ? rawPreview : undefined;
            const record: EditorRecord = {
                id: nanoid(), nodeId: node.id, tool, scope, controller, sourceUrl: resource.url, storageKey: resource.storageKey, loadingPreview: false,
                dataUrl: initialDataUrl,
                image: tool === "export" ? orientedSourceSize : tool === "angle" ? metadataSize : stageImageEstimate(metadataSize, transform),
                ownedUrls: [], stageReady: false,
                title: node.title, mimeType: metadata?.mimeType, hasAlpha: metadata?.hasAlpha,
                transform: tool === "export" ? transform : undefined,
                release: () => { unsubscribe(); releaseTarget(); unsubscribeRegistry(); scope.signal.removeEventListener("abort", abort); },
            };
            const abort = () => close(record);
            const check = () => {
                if (scope.signal.aborted || session.signal.aborted) { close(record); return; }
                const current = session.getSnapshot().nodes.find((item) => item.id === record.nodeId);
                const currentResource = current ? readNodeResource(current, "render", scope) : null;
                if (current?.type !== node.type || currentResource?.kind !== "image" || currentResource.contributionId !== resource.contributionId || currentResource.storageKey !== record.storageKey || currentResource.url !== record.sourceUrl) close(record);
            };
            const unsubscribe = session.on("document.committed", check);
            const releaseTarget = session.on("document.committed", (event) => {
                if (event.revision > revision && event.removedNodeIds?.includes(node.id)) close(record);
            });
            const unsubscribeRegistry = pluginRegistry.subscribeAll(check);
            scope.signal.addEventListener("abort", abort, { once: true });
            records.current.set(tool, record);
            setEditors([...records.current.values()]);
            if (STAGE_TOOL_NAMES[tool]) {
                void runStageLoad(record, true);
            } else if (tool === "export") {
                if (!record.dataUrl && record.storageKey) void loadImagePreview(record.storageKey).then((preview) => {
                    if (!preview || scope.signal.aborted || records.current.get(tool) !== record || record.dataUrl) return;
                    record.dataUrl = preview;
                    syncRecord(record);
                });
                if (!record.image) void (async () => {
                    try {
                        const blob = await readImageBlob(resource.storageKey, resource.url, { signal: scope.signal });
                        const size = await measureImageBlob(blob, scope.signal);
                        if (scope.signal.aborted || records.current.get(tool) !== record) return;
                        record.image = transformDimensions(size.width, size.height, record.transform);
                        syncRecord(record);
                    } catch (error) {
                        if (!scope.signal.aborted) console.error("[canvas] image export info", node.id, error);
                    }
                })();
            }
        }, setDialogNodeId);
        return () => { dispose(); for (const record of [...records.current.values()]) close(record); };
    }, [session, setDialogNodeId, close]);
    const loadPreview = async (record: EditorRecord) => {
        if (record.tool === "export") return;
        await runStageLoad(record, true);
    };
    return <>{editors.map((record) => {
        const props: ImageNodeEditorProps = {
            nodeId: record.nodeId, scope: record.scope, dataUrl: record.dataUrl, image: record.image, loadingPreview: record.loadingPreview,
            open: true, onClose: () => close(record), onLoadPreview: () => { void loadPreview(record); },
            stageReady: record.stageReady, stageError: record.stageError,
            title: record.title, mimeType: record.mimeType, hasAlpha: record.hasAlpha, transform: record.transform,
        };
        return record.tool === "crop" ? <CanvasNodeCropDialog key={record.id} {...props} /> : record.tool === "split" ? <CanvasNodeSplitDialog key={record.id} {...props} /> : record.tool === "upscale" ? <CanvasNodeUpscaleDialog key={record.id} {...props} /> : record.tool === "angle" ? <CanvasNodeAngleDialog key={record.id} {...props} /> : record.tool === "export" ? <CanvasImageExportDialog key={record.id} {...props} /> : <CanvasNodeMaskEditDialog key={record.id} {...props} />;
    })}</>;
}
