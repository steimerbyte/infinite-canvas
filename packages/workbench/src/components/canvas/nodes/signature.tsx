import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, type DragEvent } from "react";
import { nanoid } from "nanoid";
import { Download, Eraser, ImagePlus, LoaderCircle, PenLine, Upload } from "lucide-react";
import type { CanvasNodeContentProps, CanvasNodeContext, CanvasNodePanelProps } from "@infinite-canvas/plugin-sdk";
import type { CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";
import { canvasApply } from "@infinite-canvas/plugin-sdk/builtin";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { CanvasNodeType, type CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { imageMetadata } from "@workbench/lib/canvas/canvas-node-factory";
import { hostActions } from "@workbench/lib/canvas/host-actions";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import {
    CLEAR_SIGNATURE_METADATA, SIGNATURE_ERRORS, SIGNATURE_NO_TRANSPARENCY_WARNING,
    fitSignatureImageNodeSize, fitSignatureNodeSize, signatureErrorMessage,
} from "@workbench/lib/canvas/signature";
import { discardSignatureBlob, uploadSignatureImage, type SignatureUploadResult } from "@workbench/lib/canvas/signature-upload";
import { formatBytes } from "@workbench/lib/image-utils";
import { getImagePreviewRevision, loadImagePreview, previewUrlFor, subscribeImagePreviews } from "@workbench/services/image-storage";

const checkerboard = {
    backgroundImage: "conic-gradient(color-mix(in srgb, var(--fd-border-strong) 35%, var(--fd-surface-2)) 25%, var(--fd-surface-2) 0 50%, color-mix(in srgb, var(--fd-border-strong) 35%, var(--fd-surface-2)) 0 75%, var(--fd-surface-2) 0)",
    backgroundSize: "16px 16px",
};

export function SignatureContent({ ctx }: CanvasNodeContentProps) {
    const { node, theme: ctxTheme } = ctx;
    const theme = ctxTheme as WorkbenchCanvasTheme;
    const resource = readNodeResource(node, "render", ctx.scope);
    const hasImage = resource?.kind === "image";
    useEffect(() => { if (hasImage && resource.storageKey) void loadImagePreview(resource.storageKey).catch(() => {}); }, [hasImage, resource?.storageKey]);
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const source = hasImage ? previewUrlFor(resource.storageKey) ?? resource.url : undefined;
    const [failed, setFailed] = useState<string>();

    if (node.metadata?.status === "error") return (
        <div className="flex h-full w-full items-center justify-center px-5 text-center" data-signature-error="">
            <div className="max-w-[260px] text-xs leading-5" style={{ color: theme.status.error }}>{node.metadata.errorDetails || SIGNATURE_ERRORS.generic}</div>
        </div>
    );
    if (!hasImage) return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-4 text-center" style={{ color: theme.node.placeholder }} data-signature-empty="">
            <div className="flex size-12 items-center justify-center rounded-none border" style={{ background: theme.toolbar.activeBg, borderColor: theme.toolbar.border }}>
                <PenLine className="size-5 opacity-40" />
            </div>
            <span className="text-xs font-medium">Upload signature</span>
            <span className="text-[10px]">Uses a transparent PNG (handwritten signature)</span>
        </div>
    );
    return (
        <div className="relative h-full w-full overflow-hidden rounded-none">
            {source && source !== failed ? (
                <img
                    src={source}
                    alt={node.title}
                    draggable={false}
                    onDragStart={(event) => event.preventDefault()}
                    onError={() => setFailed(source)}
                    data-signature-node-image=""
                    className="pointer-events-none block h-full w-full select-none object-contain"
                />
            ) : (
                <div className="grid size-full place-items-center" style={{ color: theme.node.placeholder }}>
                    <PenLine className="size-6 opacity-40" />
                </div>
            )}
        </div>
    );
}

/** Create a connected Image node from the signature image. Shared by the panel button and node toolbar. */
export async function createSignatureImageNode(ctx: CanvasNodeContext) {
    const current = ctx.getNode(ctx.node.id);
    if (!current || current.type !== CanvasNodeType.Signature) throw new PluginError("PLUGIN_NOT_FOUND");
    const metadata = current.metadata;
    if (!metadata?.storageKey && !metadata?.content) throw new PluginError("PLUGIN_NOT_FOUND");
    const naturalWidth = metadata.naturalWidth && metadata.naturalHeight ? metadata.naturalWidth : current.width;
    const naturalHeight = metadata.naturalWidth && metadata.naturalHeight ? metadata.naturalHeight : current.height;
    const size = fitSignatureImageNodeSize(naturalWidth, naturalHeight, 640, 640);
    const id = nanoid();
    const node: CanvasNodeData = {
        id,
        type: CanvasNodeType.Image,
        title: metadata.fileName ? `${metadata.fileName} image` : "Signature image",
        position: { x: current.position.x + current.width + 96, y: current.position.y + (current.height - size.height) / 2 },
        width: size.width,
        height: size.height,
        metadata: {
            ...imageMetadata({ storageKey: metadata.storageKey, url: metadata.content, width: naturalWidth, height: naturalHeight, bytes: metadata.bytes ?? 0, mimeType: metadata.mimeType || "image/png" }),
            content: metadata.content ?? "",
            mediaKind: "image",
        },
    };
    await ctx.commands.execute(canvasApply, {
        ops: [
            { type: "add_node", node },
            { type: "connect_nodes", connection: { id: nanoid(), fromNodeId: current.id, toNodeId: id } },
        ],
        selection: { nodeIds: [id], connectionId: null },
    }, { scope: ctx.scope });
    return node;
}

export function SignaturePanel({ ctx }: CanvasNodePanelProps) {
    const { node, theme: ctxTheme } = ctx;
    const theme = ctxTheme as WorkbenchCanvasTheme;
    const resource = readNodeResource(node, "render", ctx.scope);
    const hasImage = resource?.kind === "image";
    const storageKey = resource?.storageKey;
    useEffect(() => { if (hasImage && storageKey) void loadImagePreview(storageKey).catch(() => {}); }, [hasImage, storageKey]);
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const previewSource = hasImage ? previewUrlFor(storageKey) ?? resource.url : undefined;
    const [failedPreview, setFailedPreview] = useState<string>();

    const fileInputRef = useRef<HTMLInputElement>(null);
    const uploadControllerRef = useRef<AbortController | null>(null);
    const [uploading, setUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string>();
    const [dragging, setDragging] = useState(false);
    useEffect(() => () => { uploadControllerRef.current?.abort(); }, []);

    const showError = (error: unknown) => {
        if (ctx.scope.signal.aborted) return;
        const message = signatureErrorMessage(error);
        setUploadError(message);
        void toast.error(message, workbenchMessageOptions.error);
    };

    const onUploadFile = async (file: File) => {
        if (uploading) return;
        setUploadError(undefined);
        setFailedPreview(undefined);
        setUploading(true);
        const controller = new AbortController();
        uploadControllerRef.current = controller;
        const signal = AbortSignal.any([ctx.scope.signal, controller.signal]);
        let uploaded: SignatureUploadResult | undefined;
        try {
            uploaded = await uploadSignatureImage(file, signal);
            if (signal.aborted) {
                await discardSignatureBlob(uploaded.storageKey);
                return;
            }
            const current = ctx.getNode(node.id);
            if (!current || current.type !== CanvasNodeType.Signature) throw new PluginError("PLUGIN_NOT_FOUND");
            const size = current.metadata?.userSized ? undefined : fitSignatureNodeSize(uploaded.width, uploaded.height, 340, 240);
            const patch = size ? {
                width: size.width,
                height: size.height,
                position: {
                    x: current.position.x + current.width / 2 - size.width / 2,
                    y: current.position.y + current.height / 2 - size.height / 2,
                },
            } : undefined;
            await ctx.commands.execute(canvasApply, {
                ops: [{ type: "update_node", id: node.id, metadata: uploaded.metadata, ...(patch ? { patch } : {}) }],
            }, { scope: ctx.scope });
        } catch (error) {
            if (uploaded?.storageKey) await discardSignatureBlob(uploaded.storageKey);
            if (signal.aborted) return;
            const message = signatureErrorMessage(error);
            setUploadError(message);
            void toast.error(message, workbenchMessageOptions.error);
        } finally {
            if (uploadControllerRef.current === controller) uploadControllerRef.current = null;
            if (!signal.aborted) setUploading(false);
        }
    };

    const onInputChange = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void onUploadFile(file);
    };
    const onDragOver = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setDragging(event.dataTransfer.types.includes("Files"));
    };
    const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
        event.stopPropagation();
        setDragging(false);
    };
    const onDrop = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file && !uploading) void onUploadFile(file);
    };

    const onRemove = () => {
        setUploadError(undefined);
        setFailedPreview(undefined);
        void ctx.commands.execute(canvasApply, {
            ops: [{ type: "update_node", id: node.id, metadata: CLEAR_SIGNATURE_METADATA }],
        }, { scope: ctx.scope }).catch(showError);
    };
    const onCreateImageNode = () => {
        void createSignatureImageNode(ctx).catch(showError);
    };
    const onDownload = () => {
        void hostActions.nodeDownloadResource({ nodeId: node.id }, ctx.scope.signal).catch(showError);
    };

    const buttonClass = "fd-focus-visible inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none";
    const buttonStyle = { background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text };
    const inlineError = uploadError ?? (node.metadata?.status === "error" ? node.metadata.errorDetails || SIGNATURE_ERRORS.generic : undefined);

    return (
        <div
            data-canvas-no-zoom
            data-signature-panel=""
            className="rounded-none border p-3"
            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
        >
            <div className="grid grid-cols-[minmax(0,1fr)_248px] gap-3">
                <div className="min-w-0 space-y-2">
                    <div
                        data-signature-dropzone=""
                        className="flex min-h-[220px] max-h-[320px] items-center justify-center overflow-hidden rounded-none border p-2"
                        style={{
                            ...checkerboard,
                            borderColor: dragging ? theme.toolbar.activeText : theme.toolbar.border,
                            boxShadow: dragging ? `inset 0 0 0 1px ${theme.toolbar.activeText}` : undefined,
                        }}
                    >
                        {hasImage && previewSource && previewSource !== failedPreview ? (
                            <img
                                data-signature-preview=""
                                src={previewSource}
                                alt="Signature preview"
                                draggable={false}
                                onError={() => setFailedPreview(previewSource)}
                                className="block max-h-[300px] max-w-full object-contain"
                            />
                        ) : hasImage ? (
                            <div className="flex flex-col items-center gap-2 text-xs" style={{ color: theme.node.muted }}>
                                <PenLine className="size-6 opacity-50" />
                                Preview unavailable
                            </div>
                        ) : (
                            <div className="flex flex-col items-center gap-2 px-4 text-center text-xs" style={{ color: theme.node.muted }}>
                                <Upload className="size-6 opacity-60" />
                                <span className="font-medium" style={{ color: theme.node.text }}>Drop a transparent PNG here</span>
                                <span>or choose a file below</span>
                            </div>
                        )}
                    </div>
                    {hasImage ? (
                        <div className="fd-nums flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-4" style={{ color: theme.node.muted }} data-signature-meta="">
                            {node.metadata?.naturalWidth && node.metadata?.naturalHeight ? <span>{node.metadata.naturalWidth} × {node.metadata.naturalHeight}</span> : null}
                            {node.metadata?.bytes ? <span>{formatBytes(node.metadata.bytes)}</span> : null}
                            <span>{node.metadata?.hasAlpha === false ? "No transparency detected" : "Transparent"}</span>
                            {node.metadata?.fileName ? <span className="min-w-0 max-w-full truncate" title={node.metadata.fileName}>{node.metadata.fileName}</span> : null}
                        </div>
                    ) : null}
                    {hasImage && node.metadata?.hasAlpha === false ? (
                        <div className="text-[11px] leading-4" style={{ color: theme.status.warning }} data-signature-alpha-warning="">
                            {SIGNATURE_NO_TRANSPARENCY_WARNING}
                        </div>
                    ) : null}
                </div>
                <div className="flex min-w-0 flex-col gap-2.5">
                    <input
                        ref={fileInputRef}
                        data-signature-input=""
                        type="file"
                        accept="image/png,.png"
                        className="sr-only"
                        aria-label="Upload signature PNG"
                        disabled={uploading}
                        onChange={onInputChange}
                    />
                    <div className="space-y-1">
                        <button
                            type="button"
                            data-signature-upload=""
                            disabled={uploading}
                            className={buttonClass}
                            style={buttonStyle}
                            onClick={() => fileInputRef.current?.click()}
                        >
                            {uploading ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Upload className="size-3.5" />}
                            {uploading ? "Uploading…" : hasImage ? "Replace PNG" : "Upload PNG"}
                        </button>
                        {inlineError ? <div className="text-[11px] leading-4" style={{ color: theme.status.error }} data-signature-error="">{inlineError}</div> : null}
                    </div>
                    {hasImage ? (
                        <>
                            <button type="button" data-signature-create-image="" disabled={uploading} className={buttonClass} style={buttonStyle} onClick={onCreateImageNode}>
                                <ImagePlus className="size-3.5" />Create image node
                            </button>
                            <button type="button" data-signature-download="" disabled={uploading} className={buttonClass} style={buttonStyle} onClick={onDownload}>
                                <Download className="size-3.5" />Download
                            </button>
                            <button type="button" data-signature-remove="" disabled={uploading} className={buttonClass} style={buttonStyle} title="Remove signature" aria-label="Remove signature" onClick={onRemove}>
                                <Eraser className="size-3.5" />Remove
                            </button>
                        </>
                    ) : null}
                    <div className="min-h-[18px] text-[11px] leading-4">
                        {uploading ? (
                            <span className="inline-flex items-center gap-1.5" style={{ color: theme.node.muted }}><LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />Uploading…</span>
                        ) : hasImage ? (
                            <span className="fd-nums" style={{ color: theme.node.muted }}>
                                Transparent PNG{node.metadata?.naturalWidth && node.metadata?.naturalHeight ? ` · ${node.metadata.naturalWidth} × ${node.metadata.naturalHeight}` : ""}{node.metadata?.bytes ? ` · ${formatBytes(node.metadata.bytes)}` : ""}
                            </span>
                        ) : (
                            <span style={{ color: theme.node.muted }}>Upload a transparent PNG signature</span>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
