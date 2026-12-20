import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from "react";
import { nanoid } from "nanoid";
import { Image as ImageIcon, ImagePlus, LoaderCircle, RefreshCw, RotateCcw, SlidersHorizontal, Upload } from "lucide-react";
import type { CanvasNodeContentProps, CanvasNodeContext, CanvasNodePanelProps } from "@infinite-canvas/plugin-sdk";
import type { CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";
import { canvasApply } from "@infinite-canvas/plugin-sdk/builtin";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { CanvasNodeType, type CanvasNodeData, type CanvasLutReference } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";
import {
    IMAGE_ADJUST_DEFAULTS,
    IMAGE_ADJUST_RANGES,
    imageAdjustOpsFromParams,
    normalizeAdjustValue,
    normalizeImageOps,
    type ImageAdjustKind,
    type ImageAdjustParams,
} from "@infinite-canvas/shared/canvas/image-ops/params";
import { normalizeProcessingOps, processingMetadataFromOps } from "@infinite-canvas/shared/canvas/image-ops/normalize";
import { normalizeImageTransform } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageOp } from "@infinite-canvas/shared/canvas/image-ops/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { imageMetadata } from "@workbench/lib/canvas/canvas-node-factory";
import { fitNodeSize } from "@workbench/lib/canvas/canvas-node-size";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { formatBytes } from "@workbench/lib/image-utils";
import { readImageBlob } from "@workbench/services/image-storage";
import { useImagePreviewUrl } from "@workbench/hooks/use-image-display-source";
import { isAbortError } from "@workbench/lib/canvas/rendering/scheduler";
import { findImageUpstream, lutErrorMessage } from "@workbench/lib/canvas/lut/apply";
import { renderOpsPreview } from "@workbench/lib/canvas/image-ops/apply";
import { OPS_PREVIEW_MAX_EDGE, opLutKey } from "@workbench/lib/canvas/image-ops/worker-jobs";
import { LUT_PRESETS } from "@workbench/lib/canvas/lut/presets";
import { importLutFile, listImportedLuts, lutReferenceKey, resolveLutReference, type LutLibraryEntry } from "@workbench/lib/canvas/lut/storage";

const PREVIEW_DEBOUNCE_MS = 60;
const NO_OPS: readonly ImageOp[] = [];

const ADJUST_PANEL_ORDER: readonly ImageAdjustKind[] = ["brightness", "contrast", "saturation", "temperature", "tint", "grayscale", "sepia", "vignette"];
const ADJUST_LABELS: Readonly<Record<ImageAdjustKind, string>> = {
    brightness: "Brightness",
    contrast: "Contrast",
    saturation: "Saturation",
    temperature: "Temperature",
    tint: "Tint",
    grayscale: "Grayscale",
    sepia: "Sepia",
    vignette: "Vignette",
};

type AdjustLook = { readonly id: string; readonly label: string; readonly values: Partial<ImageAdjustParams> };
const ADJUST_LOOKS: readonly AdjustLook[] = [
    { id: "vivid", label: "Vivid", values: { contrast: 0.12, saturation: 0.2 } },
    { id: "soft", label: "Soft", values: { brightness: 0.05, contrast: -0.12, saturation: -0.08 } },
    { id: "warm", label: "Warm", values: { temperature: 0.25, tint: 0.03, brightness: 0.03 } },
    { id: "cool", label: "Cool", values: { temperature: -0.25, tint: -0.03, saturation: 0.04 } },
    { id: "bw", label: "B&W", values: { grayscale: 1, contrast: 0.08 } },
    { id: "fade", label: "Fade", values: { brightness: 0.06, contrast: -0.18, saturation: -0.15 } },
];

/** Selector snapshot: only changes when the content actually renders something new (not on pan/zoom/selection). */
function useProcessingContentSnapshot(ctx: CanvasNodeContext) {
    const read = useCallback(() => {
        const node = ctx.getNode(ctx.node.id) ?? ctx.node;
        const resource = readNodeResource(node, "render", ctx.scope);
        const upstream = findImageUpstream(ctx.getSnapshot(), node.id, ctx.scope);
        return JSON.stringify([
            node.title ?? "",
            node.metadata?.status ?? "",
            node.metadata?.errorDetails ?? "",
            JSON.stringify(normalizeProcessingOps(node.metadata)),
            node.metadata?.processingSignature ?? "",
            resource?.kind ?? "",
            resource && resource.kind === "image" ? resource.storageKey ?? "" : "",
            resource && resource.kind === "image" ? resource.url ?? "" : "",
            upstream?.node.id ?? "",
            upstream?.resource.storageKey ?? "",
            upstream?.resource.url ?? "",
            JSON.stringify(normalizeImageTransform(upstream?.node.metadata?.imageTransform)),
        ]);
    }, [ctx]);
    return useSyncExternalStore(ctx.subscribe, read, read);
}

function sameProcessingContext(prev: CanvasNodeContext, next: CanvasNodeContext) {
    // Pan/zoom changes ctx.scale/isSelected (and rebuilds ctx), but the content and panel only consume the
    // session store (via the string selectors), theme, scope and commands. Skip those parent re-renders.
    return prev.node.id === next.node.id && prev.theme === next.theme && prev.scope === next.scope && prev.commands === next.commands;
}

function ProcessingContentImpl({ ctx }: CanvasNodeContentProps) {
    const { theme: ctxTheme } = ctx;
    const theme = ctxTheme as WorkbenchCanvasTheme;
    useProcessingContentSnapshot(ctx);
    const node = ctx.getNode(ctx.node.id) ?? ctx.node;
    const resource = readNodeResource(node, "render", ctx.scope);
    const hasImage = resource?.kind === "image";
    const previewUrl = useImagePreviewUrl(hasImage ? resource.storageKey : undefined, hasImage);
    const source = hasImage ? previewUrl ?? resource.url : undefined;
    const hasSource = Boolean(findImageUpstream(ctx.getSnapshot(), node.id, ctx.scope));
    const status = node.metadata?.status;

    if (status === "loading") return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3" style={{ color: theme.node.activeStroke }}>
            <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span className="fd-micro">Processing</span>
        </div>
    );
    if (status === "error") return (
        <div className="flex h-full w-full items-center justify-center px-5 text-center">
            <div className="max-w-[320px] text-xs leading-5" style={{ color: theme.status.error }}>{node.metadata?.errorDetails || "Image processing failed"}</div>
        </div>
    );
    if (!hasImage) return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3" style={{ color: theme.node.placeholder }}>
            <div className="flex size-14 items-center justify-center rounded-none border" style={{ background: theme.toolbar.activeBg, borderColor: theme.toolbar.border }}><SlidersHorizontal className="size-6 opacity-30" /></div>
            <span className="fd-micro">Empty processing node</span>
            <span className="text-[10px]">{hasSource ? "Adjust or choose a LUT in the panel" : "Connect an image node"}</span>
        </div>
    );
    return (
        <div className="relative h-full w-full overflow-hidden rounded-none">
            {source ? (
                <img src={source} alt={node.title} draggable={false} onDragStart={(event) => event.preventDefault()} className="pointer-events-none block h-full w-full select-none object-contain" />
            ) : (
                <div className="grid size-full place-items-center" style={{ color: theme.node.placeholder }}><SlidersHorizontal className="size-6 opacity-40" /></div>
            )}
        </div>
    );
}

export const ProcessingContent = memo(ProcessingContentImpl, (prev, next) => sameProcessingContext(prev.ctx, next.ctx));

/** Create a connected Image node from the current processing output. Shared by the panel button and node toolbar. */
export async function createProcessingImageNode(ctx: CanvasNodeContext) {
    const current = ctx.getNode(ctx.node.id);
    if (!current || current.type !== CanvasNodeType.Processing) throw new PluginError("PLUGIN_NOT_FOUND");
    const metadata = current.metadata;
    if (!metadata?.storageKey && !metadata?.content) throw new PluginError("PLUGIN_NOT_FOUND");
    const naturalWidth = metadata.naturalWidth && metadata.naturalHeight ? metadata.naturalWidth : current.width;
    const naturalHeight = metadata.naturalWidth && metadata.naturalHeight ? metadata.naturalHeight : current.height;
    const size = fitNodeSize(naturalWidth, naturalHeight, 640, 640);
    const id = nanoid();
    const node: CanvasNodeData = {
        id,
        type: CanvasNodeType.Image,
        title: metadata.lut?.name ? `${metadata.lut.name} image` : "Processed image",
        position: { x: current.position.x + current.width + 96, y: current.position.y + (current.height - size.height) / 2 },
        width: size.width,
        height: size.height,
        metadata: {
            ...imageMetadata({ storageKey: metadata.storageKey, url: metadata.content, width: naturalWidth, height: naturalHeight, bytes: metadata.bytes ?? 0, mimeType: metadata.mimeType || "image/png" }),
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

/** Draws a worker-rendered preview bitmap (already scaled, oriented, and ops-applied) without main-thread processing. */
function AppliedPreview({ bitmap, bitmapKey }: { bitmap: ImageBitmap; bitmapKey: string }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d");
        if (!context) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0);
    }, [bitmap, bitmapKey]);
    return <canvas key={bitmapKey} ref={canvasRef} aria-label="Processing preview" data-processing-preview="" className="block max-h-[320px] max-w-full rounded-none" />;
}

function useProcessingPanelSnapshot(ctx: CanvasNodeContext) {
    const read = useCallback(() => {
        const snapshot = ctx.getSnapshot();
        const node = ctx.getNode(ctx.node.id) ?? ctx.node;
        const metadata = node.metadata;
        const source = findImageUpstream(snapshot, node.id, ctx.scope);
        return JSON.stringify([
            node.title ?? "",
            metadata?.status ?? "",
            metadata?.errorDetails ?? "",
            JSON.stringify(normalizeProcessingOps(metadata)),
            metadata?.processingSignature ?? "",
            metadata?.naturalWidth ?? "",
            metadata?.naturalHeight ?? "",
            metadata?.bytes ?? "",
            metadata?.storageKey ?? "",
            metadata?.content ?? "",
            source?.node.id ?? "",
            source?.node.title ?? "",
            source?.resource.storageKey ?? "",
            source?.resource.url ?? "",
            JSON.stringify(normalizeImageTransform(source?.node.metadata?.imageTransform)),
        ]);
    }, [ctx]);
    return useSyncExternalStore(ctx.subscribe, read, read);
}

type SourceBlobState = { key: string; blob: Blob; naturalWidth?: number; naturalHeight?: number };
type PreviewState = { key: string; variant: string; bitmap: ImageBitmap };

function adjustParamsFromOps(ops: readonly ImageOp[]): ImageAdjustParams {
    const params: ImageAdjustParams = { ...IMAGE_ADJUST_DEFAULTS };
    for (const op of ops) if (op.kind !== "lut") params[op.kind] = op.value;
    return params;
}

function lutOpFromOps(ops: readonly ImageOp[]): { ref: CanvasLutReference; mix: number } | null {
    for (const op of ops) if (op.kind === "lut") return { ref: op.lut, mix: op.mix };
    return null;
}

function clampPanelAdjust(kind: ImageAdjustKind, value: number): number {
    if (!Number.isFinite(value)) return IMAGE_ADJUST_DEFAULTS[kind];
    return normalizeAdjustValue(kind, Math.round(value * 100) / 100);
}

function adjustParamsForLook(look: AdjustLook): ImageAdjustParams {
    const params: ImageAdjustParams = { ...IMAGE_ADJUST_DEFAULTS };
    for (const kind of ADJUST_PANEL_ORDER) params[kind] = clampPanelAdjust(kind, look.values[kind] ?? IMAGE_ADJUST_DEFAULTS[kind]);
    return params;
}

export type AdjustInputDrafts = Partial<Record<ImageAdjustKind, string>>;

/** Parse an in-progress number-input draft; empty or incomplete text (e.g. "-", ".", "1e") returns null. */
export function parseAdjustInputDraft(draft: string): number | null {
    const trimmed = draft.trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) return null;
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : null;
}

/** Commit a draft to the allowed range; invalid drafts keep the last committed value. */
export function commitAdjustInputDraft(kind: ImageAdjustKind, draft: string, current: number): number {
    const parsed = parseAdjustInputDraft(draft);
    return parsed === null ? current : clampPanelAdjust(kind, parsed);
}

/** Number input shows the active draft while editing and the committed value otherwise. */
export function displayAdjustInput(value: number, draft: string | undefined): string {
    return draft ?? String(value);
}

/** Drop one kind's draft (slider/reset) or every draft (panel reset/external sync) to show committed values. */
export function clearAdjustInputDrafts(drafts: AdjustInputDrafts, kind?: ImageAdjustKind): AdjustInputDrafts {
    if (kind === undefined) return Object.keys(drafts).length ? {} : drafts;
    if (!(kind in drafts)) return drafts;
    const next = { ...drafts };
    delete next[kind];
    return next;
}

function ProcessingPanelImpl({ ctx }: CanvasNodePanelProps) {
    const { theme: ctxTheme } = ctx;
    const theme = ctxTheme as WorkbenchCanvasTheme;
    useProcessingPanelSnapshot(ctx);
    const node = ctx.getNode(ctx.node.id) ?? ctx.node;
    const source = findImageUpstream(ctx.getSnapshot(), node.id, ctx.scope);
    const sourceStorageKey = source?.resource.storageKey;
    const sourceUrl = source?.resource.url;
    const sourceKey = source ? `${source.node.id}|${sourceStorageKey ?? ""}|${sourceUrl ?? ""}` : "";
    const sourcePreviewUrl = useImagePreviewUrl(sourceStorageKey, Boolean(sourceStorageKey));
    const sourceThumbUrl = source ? sourcePreviewUrl ?? sourceUrl : undefined;
    const sourceTransform = source?.node.metadata?.imageTransform;
    const sourceTransformKey = JSON.stringify(normalizeImageTransform(sourceTransform));

    const appliedOps = useMemo(() => normalizeProcessingOps(node.metadata), [node.metadata]);
    const appliedOpsKey = useMemo(() => JSON.stringify(appliedOps), [appliedOps]);
    const appliedLutOp = useMemo(() => lutOpFromOps(appliedOps), [appliedOps]);
    const appliedLutRef = appliedLutOp?.ref;
    const appliedLutKey = lutReferenceKey(appliedLutRef);
    const appliedMixPercent = Math.round((appliedLutOp?.mix ?? 1) * 100);

    const [sourceBlob, setSourceBlob] = useState<SourceBlobState | null>(null);
    const [previewState, setPreviewState] = useState<PreviewState | null>(null);
    const [previewError, setPreviewError] = useState<{ key: string; message: string } | null>(null);
    useEffect(() => () => { previewState?.bitmap.close(); }, [previewState]);

    // Read the source blob once per source identity; ops/transform/compare changes reuse it.
    useEffect(() => {
        setSourceBlob(null);
        setPreviewState(null);
        setPreviewError(null);
        if (!source || !sourceKey) return;
        let active = true;
        const controller = new AbortController();
        const signal = AbortSignal.any([ctx.scope.signal, controller.signal]);
        const naturalWidth = source.node.metadata?.naturalWidth;
        const naturalHeight = source.node.metadata?.naturalHeight;
        readImageBlob(source.resource.storageKey, source.resource.url, { signal }).then((blob) => {
            if (!active || signal.aborted) return;
            setSourceBlob({ key: sourceKey, blob, naturalWidth, naturalHeight });
        }).catch((error) => {
            if (!active || signal.aborted) return;
            setPreviewError({ key: sourceKey, message: lutErrorMessage(error) });
        });
        return () => { active = false; controller.abort(); };
    }, [sourceKey, ctx.scope.signal]);
    const sourceBlobReady = sourceBlob?.key === sourceKey ? sourceBlob : null;

    const [library, setLibrary] = useState<LutLibraryEntry[]>([]);
    useEffect(() => {
        let active = true;
        void listImportedLuts().then((entries) => { if (active) setLibrary(entries); }).catch(() => {});
        return () => { active = false; };
    }, []);

    const [selection, setSelection] = useState(appliedLutKey);
    const [mixPercent, setMixPercent] = useState(appliedMixPercent);
    const [adjustValues, setAdjustValues] = useState<ImageAdjustParams>(() => adjustParamsFromOps(appliedOps));
    const [adjustDrafts, setAdjustDrafts] = useState<AdjustInputDrafts>({});
    useEffect(() => {
        const applied = normalizeProcessingOps(node.metadata);
        const lutOp = lutOpFromOps(applied);
        setSelection(lutReferenceKey(lutOp?.ref));
        setMixPercent(Math.round((lutOp?.mix ?? 1) * 100));
        setAdjustValues(adjustParamsFromOps(applied));
        setAdjustDrafts({});
    }, [node.id, appliedOpsKey]);

    const draftLutRef = useMemo<CanvasLutReference | undefined>(() => {
        if (selection === "none") return undefined;
        if (selection.startsWith("preset:")) {
            const preset = LUT_PRESETS.find((item) => `preset:${item.id}` === selection);
            return preset ? { kind: "preset", preset: preset.id, name: preset.name, size: preset.size } : undefined;
        }
        if (selection.startsWith("file:")) {
            const key = selection.slice("file:".length);
            const entry = library.find((item) => item.key === key);
            if (entry) return { kind: "file", key, name: entry.name, size: entry.size };
            if (appliedLutRef?.kind === "file" && appliedLutRef.key === key) return appliedLutRef;
            return { kind: "file", key, name: "Imported LUT" };
        }
        return undefined;
    }, [selection, library, appliedLutRef]);
    const draftLutKey = draftLutRef ? lutReferenceKey(draftLutRef) : "none";

    const [resolvedLut, setResolvedLut] = useState<{ key: string; lut: Lut3D } | null>(null);
    const [lutLoading, setLutLoading] = useState(false);
    const [lutError, setLutError] = useState<string>();
    useEffect(() => {
        if (!draftLutRef) {
            setResolvedLut(null);
            setLutLoading(false);
            setLutError(undefined);
            return;
        }
        let active = true;
        const controller = new AbortController();
        const signal = AbortSignal.any([ctx.scope.signal, controller.signal]);
        setLutLoading(true);
        setLutError(undefined);
        resolveLutReference(draftLutRef, signal).then((lut) => {
            if (!active || signal.aborted) return;
            setResolvedLut({ key: draftLutKey, lut });
        }).catch((error) => {
            if (!active || signal.aborted) return;
            setResolvedLut(null);
            setLutError(lutErrorMessage(error));
        }).finally(() => { if (active && !signal.aborted) setLutLoading(false); });
        return () => { active = false; controller.abort(); };
    }, [draftLutKey, ctx.scope.signal]);
    const activeLut = resolvedLut?.key === draftLutKey ? resolvedLut.lut : undefined;

    const fileInputRef = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string>();
    const [compareOriginal, setCompareOriginal] = useState(false);

    const draftAdjustOps = useMemo(() => imageAdjustOpsFromParams(adjustValues), [adjustValues]);
    const draftOps = useMemo<ImageOp[]>(() => {
        const ops: ImageOp[] = [...draftAdjustOps];
        if (draftLutRef) ops.push({ kind: "lut", lut: draftLutRef, mix: Math.min(1, Math.max(0, mixPercent / 100)) });
        return normalizeImageOps(ops);
    }, [draftAdjustOps, draftLutRef, mixPercent]);

    const lutPending = Boolean(draftLutRef) && (lutLoading || (!lutError && resolvedLut?.key !== draftLutKey));
    const lutReady = !draftLutRef || Boolean(activeLut && resolvedLut?.key === draftLutKey);
    // Compare shows the oriented source without ops; a pending/error LUT falls back to the adjust-only draft.
    const previewOps: readonly ImageOp[] = compareOriginal ? NO_OPS : lutReady ? draftOps : draftAdjustOps;
    const previewOpsKey = JSON.stringify(previewOps);
    const workerVariant = `${sourceTransformKey}:${previewOpsKey}`;

    // Preview in the image worker (768px, affinity-pinned so the decoded source is reused across slider/compare
    // changes; debounced, last-wins). Main-thread CPU rendering is only used when workers are unavailable.
    useEffect(() => {
        if (!sourceKey || !sourceBlobReady || (lutPending && !compareOriginal)) return;
        let active = true;
        const controller = new AbortController();
        const signal = AbortSignal.any([ctx.scope.signal, controller.signal]);
        const blob = sourceBlobReady.blob;
        const naturalWidth = sourceBlobReady.naturalWidth;
        const naturalHeight = sourceBlobReady.naturalHeight;
        const ops = previewOps;
        const transform = sourceTransform ?? null;
        const resolvedLuts = !compareOriginal && lutReady && draftLutRef && activeLut
            ? { [opLutKey(draftLutRef)]: activeLut }
            : undefined;
        const variant = workerVariant;
        const run = async () => {
            try {
                const bitmap = await renderOpsPreview({
                    sourceKey,
                    blob,
                    naturalWidth,
                    naturalHeight,
                    ops,
                    sourceTransform: transform,
                    resolvedLuts,
                    maxEdge: OPS_PREVIEW_MAX_EDGE,
                }, {
                    signal,
                    priority: "interactive",
                    key: `processing-ops-preview:${ctx.node.id}`,
                    affinityKey: `lut-source:${sourceKey}`,
                });
                if (!active || signal.aborted) {
                    bitmap.close();
                    return;
                }
                setPreviewState({ key: sourceKey, variant, bitmap });
                setPreviewError(null);
            } catch (error) {
                if (!active || signal.aborted || isAbortError(error)) return;
                setPreviewError({ key: sourceKey, message: lutErrorMessage(error) });
            }
        };
        const timer = window.setTimeout(() => { void run(); }, PREVIEW_DEBOUNCE_MS);
        return () => {
            active = false;
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [sourceKey, sourceBlobReady, lutPending, lutReady, previewOpsKey, sourceTransformKey, compareOriginal, activeLut, draftLutKey, ctx.scope.signal, ctx.node.id]);

    const report = (error: unknown) => {
        if (ctx.scope.signal.aborted) return;
        void toast.error(lutErrorMessage(error), workbenchMessageOptions.error);
    };
    const onUpload = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        setUploading(true);
        setUploadError(undefined);
        try {
            const result = await importLutFile(file, ctx.scope.signal);
            if (ctx.scope.signal.aborted) return;
            setLibrary(result.entries);
            setSelection(`file:${result.lut.key}`);
            setCompareOriginal(false);
        } catch (error) {
            if (ctx.scope.signal.aborted) return;
            const message = lutErrorMessage(error);
            setUploadError(message);
            void toast.error(message, workbenchMessageOptions.error);
        } finally {
            if (!ctx.scope.signal.aborted) setUploading(false);
        }
    };

    const updateAdjust = (kind: ImageAdjustKind, value: number) => {
        setAdjustValues((current) => ({ ...current, [kind]: clampPanelAdjust(kind, value) }));
        setAdjustDrafts((current) => clearAdjustInputDrafts(current, kind));
        setCompareOriginal(false);
    };

    const applyAdjustLook = (look: AdjustLook) => {
        setAdjustValues(adjustParamsForLook(look));
        setAdjustDrafts({});
        setCompareOriginal(false);
    };

    const onAdjustDraftChange = (kind: ImageAdjustKind, draft: string) => {
        setAdjustDrafts((current) => ({ ...current, [kind]: draft }));
        const parsed = parseAdjustInputDraft(draft);
        if (parsed === null) return;
        setAdjustValues((current) => ({ ...current, [kind]: clampPanelAdjust(kind, parsed) }));
        setCompareOriginal(false);
    };

    const onAdjustDraftCommit = (kind: ImageAdjustKind) => {
        const draft = adjustDrafts[kind];
        if (draft !== undefined) {
            setAdjustValues((current) => {
                const next = commitAdjustInputDraft(kind, draft, current[kind]);
                return next === current[kind] ? current : { ...current, [kind]: next };
            });
        }
        setAdjustDrafts((current) => clearAdjustInputDrafts(current, kind));
    };

    const status = node.metadata?.status;
    const hasOutput = Boolean(node.metadata?.storageKey || node.metadata?.content);
    const canApply = Boolean(source && draftOps.length > 0 && !lutPending && !lutError && (!draftLutRef || activeLut));
    const onApply = () => {
        if (!draftOps.length) return;
        setCompareOriginal(false);
        const mirror = processingMetadataFromOps(draftOps);
        void ctx.commands.execute(canvasApply, {
            ops: [{
                type: "update_node", id: node.id, metadata: {
                    imageOps: mirror.imageOps,
                    lut: mirror.lut,
                    lutMix: mirror.lutMix,
                    status: "loading",
                    errorDetails: undefined,
                    processingSignature: undefined,
                },
            }],
        }, { scope: ctx.scope }).catch(report);
    };
    const onReset = () => {
        setUploadError(undefined);
        setCompareOriginal(false);
        setSelection("none");
        setMixPercent(100);
        setAdjustValues({ ...IMAGE_ADJUST_DEFAULTS });
        setAdjustDrafts({});
        const mirror = processingMetadataFromOps([]);
        void ctx.commands.execute(canvasApply, {
            ops: [{
                type: "update_node", id: node.id, metadata: {
                    imageOps: mirror.imageOps,
                    lut: undefined, lutMix: undefined, processingSignature: undefined,
                    content: "", storageKey: undefined, naturalWidth: undefined, naturalHeight: undefined, bytes: undefined, mimeType: undefined,
                    status: "idle", errorDetails: undefined,
                },
            }],
        }, { scope: ctx.scope }).catch(report);
    };
    const onCreateImageNode = () => { void createProcessingImageNode(ctx).catch(report); };

    const currentPreview = previewState?.key === sourceKey ? previewState : null;
    const hasPreview = Boolean(currentPreview);
    let previewContent: ReactNode;
    if (!source) {
        previewContent = (
            <div className="flex flex-col items-center gap-2 px-4 text-center text-xs" style={{ color: theme.node.muted }}>
                <ImageIcon className="size-6 opacity-50" />
                Connect an image node
            </div>
        );
    } else if (currentPreview) {
        previewContent = <AppliedPreview bitmap={currentPreview.bitmap} bitmapKey={`${sourceKey}:${currentPreview.variant}`} />;
    } else if (previewError?.key === sourceKey) {
        previewContent = <div className="px-4 text-center text-xs leading-5" style={{ color: theme.status.error }}>{previewError.message}</div>;
    } else {
        previewContent = (
            <div className="flex flex-col items-center gap-2 text-xs" style={{ color: theme.node.muted }}>
                <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Loading preview
            </div>
        );
    }

    const inlineError = uploadError ?? lutError;
    const appliedFileMissing = selection.startsWith("file:") && !library.some((entry) => `file:${entry.key}` === selection);

    return (
        <div
            data-canvas-no-zoom
            className="rounded-none border p-3"
            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
            data-processing-panel=""
        >
            <div className="grid grid-cols-[minmax(0,1fr)_280px] gap-3">
                <div className="min-w-0 space-y-2">
                    <div className="flex min-w-0 items-center gap-2.5 rounded-none border p-2" style={{ borderColor: theme.toolbar.border, background: theme.node.panel }}>
                        {source ? (
                            <>
                                <div className="size-11 shrink-0 overflow-hidden rounded-none" style={{ background: theme.toolbar.activeBg }}>
                                    {sourceThumbUrl ? <img src={sourceThumbUrl} alt="" draggable={false} className="size-full object-cover" /> : <div className="grid size-full place-items-center"><ImageIcon className="size-5 opacity-40" /></div>}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="fd-micro" style={{ color: theme.node.muted }}>Source</div>
                                    <div className="truncate text-xs font-medium" title={source.node.title}>{source.node.title || "Image"}</div>
                                </div>
                            </>
                        ) : (
                            <div className="flex items-center gap-2 p-1 text-xs" style={{ color: theme.node.muted }}><ImageIcon className="size-4" />Connect an image node</div>
                        )}
                    </div>
                    <div className="flex min-h-[220px] max-h-[320px] items-center justify-center overflow-hidden rounded-none border" style={{ borderColor: theme.toolbar.border, background: theme.node.panel }}>
                        {previewContent}
                    </div>
                </div>
                <div className="flex min-w-0 flex-col gap-2.5">
                    <div className="space-y-1.5">
                        <span className="fd-micro" style={{ color: theme.node.muted }}>Adjust</span>
                        <div role="group" aria-label="Adjust looks" className="flex flex-wrap gap-1">
                            {ADJUST_LOOKS.map((look) => {
                                const expected = adjustParamsForLook(look);
                                const active = ADJUST_PANEL_ORDER.every((kind) => adjustValues[kind] === expected[kind]);
                                return (
                                    <button
                                        key={look.id}
                                        type="button"
                                        aria-pressed={active}
                                        className="fd-focus-visible fd-micro inline-flex h-5 cursor-pointer items-center justify-center rounded-none border px-2 leading-none transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 motion-reduce:transition-none"
                                        style={active
                                            ? { background: theme.toolbar.activeBg, borderColor: theme.toolbar.border, color: theme.toolbar.activeText }
                                            : { background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                                        onClick={() => applyAdjustLook(look)}
                                    >
                                        {look.label}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="grid grid-cols-2 gap-x-2.5 gap-y-2">
                            {ADJUST_PANEL_ORDER.map((kind) => {
                                const label = ADJUST_LABELS[kind];
                                const range = IMAGE_ADJUST_RANGES[kind];
                                const value = adjustValues[kind];
                                const draft = adjustDrafts[kind];
                                const inputId = `processing-adjust-${node.id}-${kind}`;
                                return (
                                    <div key={kind} className="min-w-0 space-y-1">
                                        <div className="flex items-center justify-between gap-1">
                                            <label htmlFor={inputId} className="fd-micro min-w-0 truncate" style={{ color: theme.node.muted }}>{label}</label>
                                            <div className="flex shrink-0 items-center gap-0.5">
                                                <input
                                                    type="text"
                                                    inputMode="decimal"
                                                    autoComplete="off"
                                                    spellCheck={false}
                                                    aria-label={`${label} value`}
                                                    value={displayAdjustInput(value, draft)}
                                                    className="fd-nums h-5 w-14 rounded-none border px-1 text-right text-[10px]"
                                                    style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                                                    onChange={(event) => onAdjustDraftChange(kind, event.currentTarget.value)}
                                                    onBlur={() => onAdjustDraftCommit(kind)}
                                                    onKeyDown={(event) => {
                                                        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                                                            event.preventDefault();
                                                            onAdjustDraftCommit(kind);
                                                            event.currentTarget.blur();
                                                        }
                                                    }}
                                                />
                                                <button
                                                    type="button"
                                                    aria-label={`Reset ${label}`}
                                                    title={`Reset ${label}`}
                                                    disabled={value === 0}
                                                    className="fd-focus-visible inline-flex size-5 shrink-0 items-center justify-center rounded-none border transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) disabled:pointer-events-none disabled:opacity-30 motion-reduce:transition-none"
                                                    style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                                                    onClick={() => updateAdjust(kind, 0)}
                                                >
                                                    <RotateCcw className="size-2.5" />
                                                </button>
                                            </div>
                                        </div>
                                        <input
                                            id={inputId}
                                            type="range"
                                            aria-label={label}
                                            min={range.min}
                                            max={range.max}
                                            step={0.01}
                                            value={value}
                                            className="w-full cursor-pointer"
                                            style={{ accentColor: theme.toolbar.activeText }}
                                            onChange={(event) => updateAdjust(kind, Number(event.currentTarget.value))}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                    <div className="space-y-1">
                        <label className="fd-micro block" style={{ color: theme.node.muted }} htmlFor={`processing-lut-${node.id}`}>LUT</label>
                        <Select value={selection} onValueChange={(value) => { setSelection(value); setUploadError(undefined); setCompareOriginal(false); }}>
                            <SelectTrigger id={`processing-lut-${node.id}`} size="sm" aria-label="LUT" className="h-8 w-full border text-xs" style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
                                <SelectValue placeholder="Select LUT" />
                            </SelectTrigger>
                            <SelectContent position="popper" className="z-[1200]" style={{ background: theme.toolbar.panel, color: theme.node.text, borderColor: theme.toolbar.border }}>
                                <SelectItem value="none">None</SelectItem>
                                {LUT_PRESETS.map((preset) => <SelectItem key={preset.id} value={`preset:${preset.id}`}>{preset.name}</SelectItem>)}
                                {library.map((entry) => <SelectItem key={entry.key} value={`file:${entry.key}`}>{entry.name}</SelectItem>)}
                                {appliedFileMissing && selection ? <SelectItem value={selection}>{appliedLutRef?.name || "Imported LUT"}</SelectItem> : null}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-1">
                        <input ref={fileInputRef} type="file" accept=".cube" className="sr-only" aria-label="Upload .cube LUT file" onChange={(event) => { void onUpload(event); }} />
                        <button
                            type="button"
                            disabled={uploading}
                            className="fd-focus-visible inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none"
                            style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                            onClick={() => fileInputRef.current?.click()}
                        >
                            {uploading ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Upload className="size-3.5" />}
                            {uploading ? "Importing…" : "Upload .cube"}
                        </button>
                        {inlineError ? <div className="text-[11px] leading-4" style={{ color: theme.status.error }}>{inlineError}</div> : null}
                    </div>
                    <div className="space-y-1">
                        <div className="fd-micro flex items-center justify-between" style={{ color: theme.node.muted }}>
                            <label htmlFor={`processing-mix-${node.id}`}>Mix</label>
                            <span className="fd-nums">{mixPercent}%</span>
                        </div>
                        <input
                            id={`processing-mix-${node.id}`}
                            type="range"
                            aria-label="Mix"
                            min={0}
                            max={100}
                            step={1}
                            value={mixPercent}
                            className="w-full cursor-pointer"
                            style={{ accentColor: theme.toolbar.activeText }}
                            onChange={(event) => { setMixPercent(Number(event.currentTarget.value)); setCompareOriginal(false); }}
                        />
                    </div>
                    <button
                        type="button"
                        className="fd-focus-visible inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none"
                        style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                        aria-pressed={compareOriginal}
                        disabled={!source || !hasPreview}
                        onClick={() => setCompareOriginal((value) => !value)}
                    >
                        {compareOriginal ? "Show result" : "Compare original"}
                    </button>
                    <div className="flex flex-wrap gap-1.5">
                        <button
                            type="button"
                            aria-label="Apply"
                            disabled={!canApply}
                            className="fd-focus-visible inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none"
                            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.activeText }}
                            onClick={onApply}
                        >
                            {status === "loading" ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" /> : null}
                            Apply
                        </button>
                        <button
                            type="button"
                            aria-label="Reset"
                            className="fd-focus-visible inline-flex h-8 items-center justify-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 motion-reduce:transition-none"
                            style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                            onClick={onReset}
                        >
                            <RotateCcw className="size-3.5" />Reset
                        </button>
                    </div>
                    {hasOutput ? (
                        <button
                            type="button"
                            className="fd-focus-visible inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 motion-reduce:transition-none"
                            style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                            onClick={onCreateImageNode}
                        >
                            <ImagePlus className="size-3.5" />Create image node
                        </button>
                    ) : null}
                    <div className="min-h-[18px] text-[11px] leading-4">
                        {status === "loading" ? (
                            <span className="inline-flex items-center gap-1.5" style={{ color: theme.node.muted }}><LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />Processing…</span>
                        ) : status === "error" ? (
                            <span className="inline-flex items-start gap-1.5" style={{ color: theme.status.error }}><RefreshCw className="mt-0.5 size-3 shrink-0" />{node.metadata?.errorDetails || "Image processing failed"}</span>
                        ) : status === "success" && hasOutput ? (
                            <span className="fd-nums" style={{ color: theme.node.muted }}>
                                Applied{node.metadata?.naturalWidth && node.metadata?.naturalHeight ? ` · ${node.metadata.naturalWidth} × ${node.metadata.naturalHeight}` : ""}{node.metadata?.bytes ? ` · ${formatBytes(node.metadata.bytes)}` : ""}
                            </span>
                        ) : (
                            <span style={{ color: theme.node.muted }}>Adjust or choose a LUT, then apply</span>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export const ProcessingPanel = memo(ProcessingPanelImpl, (prev, next) => sameProcessingContext(prev.ctx, next.ctx));
