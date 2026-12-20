import { memo, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { AlignCenter, AlignLeft, AlignRight, ImagePlus, LoaderCircle, Maximize2, Plus, RotateCcw, Trash2, Type } from "lucide-react";
import { toast } from "sonner";
import type { CanvasNodeContentProps, CanvasNodeContext, CanvasNodePanelProps } from "@infinite-canvas/plugin-sdk";
import { canvasApply } from "@infinite-canvas/plugin-sdk/builtin";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { transformDimensions } from "@infinite-canvas/shared/canvas/image-ops/transform";
import { defaultTextLayer, defaultTextLayerShadow, normalizeTextLayer, TEXT_LAYER_FONT_SIZE_MAX, TEXT_LAYER_FONT_SIZE_MIN, TEXT_LAYER_LINE_HEIGHT_MAX, TEXT_LAYER_LINE_HEIGHT_MIN, TEXT_LAYER_SHADOWS_MAX, TEXT_LAYER_SHADOW_BLUR_MAX, TEXT_LAYER_SHADOW_BLUR_MIN, TEXT_LAYER_SHADOW_OFFSET_MAX, TEXT_LAYER_SHADOW_OFFSET_MIN, type TextLayerAlign, type TextLayerMetadata, type TextLayerShadow } from "@infinite-canvas/shared/canvas/text-layer/schema";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { useTextLayerPreviewImage } from "@workbench/hooks/use-text-layer-preview";
import type { CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";
import {
    availableFontWeights,
    ensureOfflineFont,
    fontWeightLabel,
    nearestFontWeight,
    resolveOfflineFont,
    type ResolvedOfflineFont,
} from "@workbench/lib/canvas/fonts/runtime";
import {
    clearTextLayerRenderError,
    computeTextLayerLayout,
    drawTextLayer,
    getTextLayerRenderState,
    renderTextLayer,
    sourceImageTransform,
    subscribeTextLayerRender,
    textLayerErrorMessage,
} from "@workbench/lib/canvas/text-layer";
import { findImageUpstream } from "@workbench/lib/canvas/lut/apply";
import { OrientedImage } from "../oriented-image";
import { TextLayerFontPicker } from "./text-layer-font-picker";

const DEFAULT_TEXT_LAYER = defaultTextLayer();
const ALIGN_OPTIONS: readonly { value: TextLayerAlign; label: string; Icon: typeof AlignLeft }[] = [
    { value: "left", label: "Left", Icon: AlignLeft },
    { value: "center", label: "Center", Icon: AlignCenter },
    { value: "right", label: "Right", Icon: AlignRight },
];

type TextLayerDrag = {
    mode: "move" | "resize";
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    startFontSize: number;
    stageWidth: number;
    stageHeight: number;
    stageScale: number;
    naturalHeight: number;
    base: TextLayerMetadata;
    moved: boolean;
    latest: { x: number; y: number; fontSize: number };
};

/** Selector snapshot: re-render only when the layer, upstream image, or node box changes (not on pan/zoom). */
function useTextLayerContentSnapshot(ctx: CanvasNodeContext) {
    const read = useCallback(() => {
        const node = ctx.getNode(ctx.node.id) ?? ctx.node;
        const source = findImageUpstream(ctx.getSnapshot(), node.id, ctx.scope);
        return JSON.stringify([
            node.title ?? "",
            node.width,
            node.height,
            normalizeTextLayer(node.metadata?.textLayer),
            source?.node.id ?? "",
            source?.node.title ?? "",
            source?.node.metadata?.naturalWidth ?? "",
            source?.node.metadata?.naturalHeight ?? "",
            source?.node.metadata?.content ?? "",
            source?.resource.storageKey ?? "",
            source?.resource.url ?? "",
            sourceImageTransform(source) ?? null,
        ]);
    }, [ctx]);
    return useSyncExternalStore(ctx.subscribe, read, read);
}

function useTextLayerPanelSnapshot(ctx: CanvasNodeContext) {
    const read = useCallback(() => {
        const node = ctx.getNode(ctx.node.id) ?? ctx.node;
        const source = findImageUpstream(ctx.getSnapshot(), node.id, ctx.scope);
        return JSON.stringify([
            node.title ?? "",
            normalizeTextLayer(node.metadata?.textLayer),
            source?.node.id ?? "",
            source?.node.title ?? "",
            source?.node.metadata?.naturalWidth ?? "",
            source?.node.metadata?.naturalHeight ?? "",
            source?.node.metadata?.content ?? "",
            source?.resource.storageKey ?? "",
            source?.resource.url ?? "",
            sourceImageTransform(source) ?? null,
        ]);
    }, [ctx]);
    return useSyncExternalStore(ctx.subscribe, read, read);
}

function sameTextLayerContext(prev: CanvasNodeContext, next: CanvasNodeContext) {
    return prev.node.id === next.node.id && prev.theme === next.theme && prev.scope === next.scope && prev.commands === next.commands && prev.isSelected === next.isSelected;
}

function useTextLayerUpdater(ctx: CanvasNodeContext) {
    return useCallback((patch: Partial<TextLayerMetadata>, coalesceKey?: string) => {
        const current = ctx.getNode(ctx.node.id) ?? ctx.node;
        const textLayer = { ...normalizeTextLayer(current.metadata?.textLayer), ...patch };
        clearTextLayerRenderError(ctx.node.id);
        return ctx.commands.execute(canvasApply, {
            ops: [{ type: "update_node", id: ctx.node.id, metadata: { textLayer } }],
            ...(coalesceKey ? { coalesceKey } : {}),
        }, { scope: ctx.scope }).then(() => undefined, (error) => {
            if (ctx.scope.signal.aborted) return;
            void toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
        });
    }, [ctx]);
}

function TextLayerContentImpl({ ctx }: CanvasNodeContentProps) {
    const theme = ctx.theme as WorkbenchCanvasTheme;
    useTextLayerContentSnapshot(ctx);
    const node = ctx.getNode(ctx.node.id) ?? ctx.node;
    const layer = normalizeTextLayer(node.metadata?.textLayer);
    const source = findImageUpstream(ctx.getSnapshot(), node.id, ctx.scope);
    const update = useTextLayerUpdater(ctx);
    const renderState = useSyncExternalStore(subscribeTextLayerRender, () => getTextLayerRenderState(node.id), () => getTextLayerRenderState(node.id));
    const metadataWidth = source?.node.metadata?.naturalWidth;
    const metadataHeight = source?.node.metadata?.naturalHeight;
    const preview = useTextLayerPreviewImage(source, metadataWidth, metadataHeight);
    const imageSrc = preview.imageSrc;
    const [draft, setDraft] = useState<TextLayerMetadata | null>(null);
    const draftRef = useRef<TextLayerMetadata | null>(null);
    const [hoveringText, setHoveringText] = useState(false);
    const [loadedFont, setLoadedFont] = useState<{ result: ResolvedOfflineFont; fontId: string; fontWeight: number } | null>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const dragRef = useRef<TextLayerDrag | null>(null);
    const liveLayer = draft ?? layer;

    useEffect(() => {
        let active = true;
        const font = resolveOfflineFont(liveLayer.fontId);
        const weight = nearestFontWeight(font, liveLayer.fontWeight);
        void ensureOfflineFont(font.id, weight).then((result) => {
            if (active) setLoadedFont({ result, fontId: font.id, fontWeight: weight });
        }).catch(() => {
            if (active) setLoadedFont(null);
        });
        return () => { active = false; };
    }, [liveLayer.fontId, liveLayer.fontWeight]);

    const expectedFont = resolveOfflineFont(liveLayer.fontId);
    const expectedWeight = nearestFontWeight(expectedFont, liveLayer.fontWeight);
    const fontReady = Boolean(loadedFont && loadedFont.fontId === expectedFont.id && loadedFont.fontWeight === expectedWeight);
    const resolvedFont = fontReady && loadedFont ? loadedFont.result : null;
    const transform = sourceImageTransform(source);
    const rawWidth = preview.measuredDimensions?.width;
    const rawHeight = preview.measuredDimensions?.height;
    const dims = rawWidth && rawHeight ? transformDimensions(rawWidth, rawHeight, transform) : undefined;
    const layout = dims && resolvedFont ? computeTextLayerLayout(liveLayer, dims.width, dims.height, resolvedFont) : null;
    const contentWidth = Math.max(1, node.width - 16);
    const contentHeight = Math.max(1, node.height - 16);
    const stage = dims ? (() => {
        const fit = Math.min(contentWidth / dims.width, contentHeight / dims.height);
        return { width: dims.width * fit, height: dims.height * fit };
    })() : undefined;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        if (!layout || !dims || !stage || stage.width <= 0 || stage.height <= 0) {
            const context = canvas.getContext("2d");
            if (context) context.clearRect(0, 0, canvas.width, canvas.height);
            return;
        }
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const pixelWidth = Math.max(1, Math.round(stage.width * dpr));
        const pixelHeight = Math.max(1, Math.round(stage.height * dpr));
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
        const context = canvas.getContext("2d");
        if (!context) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        drawTextLayer(context, layout, (stage.width / dims.width) * dpr);
    });

    if (!source) return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-4 text-center" style={{ color: theme.node.placeholder }} data-text-layer-empty="">
            <div className="flex size-12 items-center justify-center rounded-none border" style={{ background: theme.toolbar.activeBg, borderColor: theme.toolbar.border }}>
                <Type className="size-5 opacity-40" />
            </div>
            <span className="text-[11px] font-medium opacity-75">Connect an image node</span>
            <span className="text-[10px] opacity-45">Add editable text over the image</span>
        </div>
    );

    const shownSrc = imageSrc;
    const imageKey = `${preview.identity}:${preview.retryNonce}`;
    const reportImageLoad = (src: string | undefined, image: HTMLImageElement) => {
        if (src && image.naturalWidth > 0 && image.naturalHeight > 0) preview.reportLoad(src, image.naturalWidth, image.naturalHeight);
    };
    const retryPreview = (event: ReactMouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        preview.retry();
    };
    const previewRetryButton = (
        <button
            type="button"
            data-text-layer-preview-retry=""
            onClick={retryPreview}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            className="fd-focus-visible fd-micro pointer-events-auto inline-flex h-7 items-center justify-center gap-1 rounded-none border px-2.5"
            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
        >
            <RotateCcw className="size-3" />Retry image
        </button>
    );

    if (!dims || !stage) {
        return (
            <div className="relative flex h-full w-full items-center justify-center" style={{ color: theme.node.placeholder }} data-text-layer-loading="">
                {shownSrc ? (
                    <img
                        key={imageKey}
                        src={shownSrc}
                        alt=""
                        aria-hidden="true"
                        draggable={false}
                        decoding="async"
                        onLoad={(event) => reportImageLoad(shownSrc, event.currentTarget)}
                        onError={() => preview.reportError(shownSrc)}
                        className="pointer-events-none absolute size-px opacity-0"
                    />
                ) : null}
                {preview.failed ? previewRetryButton : <LoaderCircle className="size-5 animate-spin opacity-50 motion-reduce:animate-none" />}
            </div>
        );
    }

    const stageScale = stage.width / dims.width;
    const hitText = (clientX: number, clientY: number) => {
        const element = stageRef.current;
        if (!element || !layout || !layout.hasText) return false;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const x = ((clientX - rect.left) / rect.width) * dims.width;
        const y = ((clientY - rect.top) / rect.height) * dims.height;
        const padding = Math.max(4, layout.lineHeightPx * 0.15);
        return x >= layout.originX - padding && x <= layout.originX + layout.blockWidth + padding && y >= layout.originY - padding && y <= layout.originY + layout.blockHeight + padding;
    };

    const startDrag = (mode: TextLayerDrag["mode"], event: ReactPointerEvent) => {
        if (event.button !== 0 || dragRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        stageRef.current?.setPointerCapture(event.pointerId);
        dragRef.current = {
            mode,
            pointerId: event.pointerId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            startX: liveLayer.x,
            startY: liveLayer.y,
            startFontSize: liveLayer.fontSize,
            stageWidth: stage.width,
            stageHeight: stage.height,
            stageScale,
            naturalHeight: dims.height,
            base: liveLayer,
            moved: false,
            latest: { x: liveLayer.x, y: liveLayer.y, fontSize: liveLayer.fontSize },
        };
    };

    const startMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!layout?.hasText || !hitText(event.clientX, event.clientY)) return;
        startDrag("move", event);
    };

    const handleStageMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
        if (!layout?.hasText || !hitText(event.clientX, event.clientY)) return;
        event.preventDefault();
        event.stopPropagation();
    };

    const startResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
        startDrag("resize", event);
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag) {
            const hit = hitText(event.clientX, event.clientY);
            if (hit !== hoveringText) setHoveringText(hit);
            return;
        }
        if (event.pointerId !== drag.pointerId) return;
        event.stopPropagation();
        const dx = event.clientX - drag.startClientX;
        const dy = event.clientY - drag.startClientY;
        if (!drag.moved && Math.hypot(dx, dy) < 3) return;
        drag.moved = true;
        if (drag.mode === "move") {
            const x = Math.round(Math.min(1, Math.max(0, drag.startX + dx / drag.stageWidth)) * 10000) / 10000;
            const y = Math.round(Math.min(1, Math.max(0, drag.startY + dy / drag.stageHeight)) * 10000) / 10000;
            drag.latest.x = x;
            drag.latest.y = y;
            const next = { ...drag.base, x, y };
            draftRef.current = next;
            setDraft(next);
            return;
        }
        const fontSize = Math.round(Math.min(TEXT_LAYER_FONT_SIZE_MAX, Math.max(TEXT_LAYER_FONT_SIZE_MIN, drag.startFontSize + (dx + dy) / (2 * drag.stageScale * drag.naturalHeight))) * 10000) / 10000;
        drag.latest.fontSize = fontSize;
        const next = { ...drag.base, x: drag.latest.x, y: drag.latest.y, fontSize };
        draftRef.current = next;
        setDraft(next);
    };

    const finishDrag = (event: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
        const drag = dragRef.current;
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.stopPropagation();
        dragRef.current = null;
        try { stageRef.current?.releasePointerCapture(event.pointerId); } catch {}
        const final = draftRef.current;
        if (commit && drag.moved && final) {
            void update({ x: final.x, y: final.y, fontSize: final.fontSize }).finally(() => {
                if (draftRef.current === final) {
                    draftRef.current = null;
                    setDraft(null);
                }
            });
            return;
        }
        draftRef.current = null;
        setDraft(null);
    };

    const block = layout?.hasText ? {
        left: layout.originX * stageScale,
        top: layout.originY * stageScale,
        width: layout.blockWidth * stageScale,
        height: layout.blockHeight * stageScale,
    } : undefined;
    const handle = block ? {
        left: Math.min(Math.max(9, stage.width - 9), Math.max(9, block.left + block.width)),
        top: Math.min(Math.max(9, stage.height - 9), Math.max(9, block.top + block.height)),
    } : undefined;

    return (
        <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-none p-1.5" data-text-layer-node="">
            <div
                ref={stageRef}
                className="relative select-none"
                data-text-layer-stage=""
                style={{ width: stage.width, height: stage.height, cursor: hoveringText ? "move" : undefined, touchAction: "none" }}
                onPointerDown={startMove}
                onMouseDown={handleStageMouseDown}
                onPointerMove={handlePointerMove}
                onPointerUp={(event) => finishDrag(event, true)}
                onPointerCancel={(event) => finishDrag(event, false)}
                onPointerLeave={() => { if (!dragRef.current) setHoveringText(false); }}
                onLostPointerCapture={(event) => {
                    if (dragRef.current?.pointerId !== event.pointerId) return;
                    dragRef.current = null;
                    draftRef.current = null;
                    setDraft(null);
                }}
            >
                <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-none">
                    {shownSrc ? (
                        <OrientedImage
                            key={imageKey}
                            src={shownSrc}
                            alt={node.title}
                            draggable={false}
                            decoding="async"
                            width={rawWidth}
                            height={rawHeight}
                            transform={transform}
                            box={{ width: stage.width, height: stage.height }}
                            onLoad={(event) => reportImageLoad(shownSrc, event.currentTarget)}
                            onError={() => preview.reportError(shownSrc)}
                            onDragStart={(event) => event.preventDefault()}
                            className="pointer-events-none absolute inset-0 block h-full w-full select-none object-contain"
                        />
                    ) : (
                        <div className="grid size-full place-items-center" style={{ color: theme.node.placeholder }}>
                            {preview.failed ? previewRetryButton : <Type className="size-6 opacity-40" />}
                        </div>
                    )}
                    <canvas ref={canvasRef} aria-label="Text layer preview" data-text-layer-preview="" className="pointer-events-none absolute inset-0 h-full w-full" />
                    {ctx.isSelected && block ? (
                        <div
                            className="pointer-events-none absolute border border-dashed"
                            data-text-layer-selection=""
                            style={{ left: block.left, top: block.top, width: block.width, height: block.height, borderColor: theme.node.activeStroke }}
                        />
                    ) : null}
                </div>
                {ctx.isSelected && handle ? (
                    <button
                        type="button"
                        aria-label="Resize text"
                        title="Drag to resize text"
                        data-text-layer-handle=""
                        onPointerDown={startResize}
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={(event) => event.stopPropagation()}
                        className="fd-focus-visible absolute z-10 inline-flex size-[18px] -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize items-center justify-center rounded-none border"
                        style={{ left: handle.left, top: handle.top, background: theme.toolbar.panel, borderColor: theme.node.activeStroke, color: theme.node.text, touchAction: "none" }}
                    >
                        <Maximize2 className="size-2.5" />
                    </button>
                ) : null}
                {liveLayer.text.trim() && !fontReady ? (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <LoaderCircle className="size-5 animate-spin opacity-70 motion-reduce:animate-none" />
                    </div>
                ) : null}
            </div>
            {!liveLayer.text.trim() ? (
                <div
                    className="fd-micro pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-none border px-2.5 py-1"
                    data-text-layer-hint=""
                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                >
                    Add text in the panel
                </div>
            ) : null}
            {renderState.status === "loading" ? (
                <div
                    className="fd-micro pointer-events-none absolute right-2 top-2 z-20 inline-flex items-center gap-1 rounded-none border px-2 py-1"
                    data-text-layer-rendering=""
                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                >
                    <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />Rendering…
                </div>
            ) : null}
        </div>
    );
}

export const TextLayerContent = memo(TextLayerContentImpl, (prev, next) => sameTextLayerContext(prev.ctx, next.ctx));

function formatPercentValue(value: number) {
    return String(Number(value.toFixed(2)));
}

function formatPixelValue(value: number) {
    return String(Number(value.toFixed(2)));
}

function parseNumericDraft(raw: string): number | null {
    const normalized = raw.trim().replace(",", ".");
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
    const value = Number(normalized);
    return Number.isFinite(value) ? value : null;
}

type TextLayerNumberFieldProps = {
    field?: "x" | "y" | "size";
    dataAttributes?: Record<string, string>;
    formatValue?: (value: number) => string;
    id: string;
    label: string;
    ariaLabel: string;
    value: number;
    min: number;
    max: number;
    theme: WorkbenchCanvasTheme;
    onCommit: (value: number) => void;
};

/** Numeric input that keeps incomplete drafts (empty, "-", ".", …) local until they parse, and syncs external updates while unfocused. */
function TextLayerNumberField({ field, dataAttributes, formatValue = formatPercentValue, id, label, ariaLabel, value, min, max, theme, onCommit }: TextLayerNumberFieldProps) {
    const [draft, setDraft] = useState<string | null>(null);
    const [focused, setFocused] = useState(false);
    const draftRef = useRef<string | null>(null);
    const dirtyRef = useRef(false);
    const updateDraft = (next: string | null) => {
        draftRef.current = next;
        setDraft(next);
    };
    const clamp = (next: number) => Math.min(max, Math.max(min, next));
    const commitDraft = () => {
        if (!dirtyRef.current) return;
        const parsed = parseNumericDraft(draftRef.current ?? "");
        if (parsed !== null) onCommit(clamp(parsed));
    };
    const dataAttribute = dataAttributes ?? (field === "x"
        ? { "data-text-layer-x": "" }
        : field === "y"
            ? { "data-text-layer-y": "" }
            : { "data-text-layer-size": "" });
    return (
        <div className="space-y-1">
            <label htmlFor={id} className="fd-micro block" style={{ color: theme.node.muted }}>{label}</label>
            <input
                {...dataAttribute}
                id={id}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-label={ariaLabel}
                value={focused ? draft ?? "" : formatValue(value)}
                className="fd-nums h-8 w-full rounded-none border px-2 text-right text-xs outline-none"
                style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                onFocus={() => {
                    dirtyRef.current = false;
                    setFocused(true);
                    updateDraft(formatValue(value));
                }}
                onChange={(event) => {
                    const raw = event.currentTarget.value;
                    dirtyRef.current = true;
                    updateDraft(raw);
                    const parsed = parseNumericDraft(raw);
                    if (parsed !== null) onCommit(clamp(parsed));
                }}
                onBlur={() => {
                    commitDraft();
                    dirtyRef.current = false;
                    setFocused(false);
                    updateDraft(null);
                }}
                onKeyDown={(event) => {
                    if (event.key === "Enter") {
                        event.preventDefault();
                        event.currentTarget.blur();
                    } else if (event.key === "Escape") {
                        event.preventDefault();
                        dirtyRef.current = false;
                        updateDraft(null);
                        setFocused(false);
                        event.currentTarget.blur();
                    }
                }}
            />
        </div>
    );
}

function TextLayerPanelImpl({ ctx }: CanvasNodePanelProps) {
    const theme = ctx.theme as WorkbenchCanvasTheme;
    useTextLayerPanelSnapshot(ctx);
    const node = ctx.getNode(ctx.node.id) ?? ctx.node;
    const layer = normalizeTextLayer(node.metadata?.textLayer);
    const source = findImageUpstream(ctx.getSnapshot(), node.id, ctx.scope);
    const update = useTextLayerUpdater(ctx);
    const renderState = useSyncExternalStore(subscribeTextLayerRender, () => getTextLayerRenderState(node.id), () => getTextLayerRenderState(node.id));
    const textId = useId();
    const weightId = useId();
    const xId = useId();
    const yId = useId();
    const sizeFieldId = useId();
    const sizeId = useId();
    const lineHeightId = useId();
    const colorId = useId();
    const opacityId = useId();
    const maxWidthId = useId();
    const shadowId = useId();
    const selectedFont = resolveOfflineFont(layer.fontId);
    const weights = availableFontWeights(selectedFont);
    const transform = sourceImageTransform(source);
    const rawWidth = source?.node.metadata?.naturalWidth;
    const rawHeight = source?.node.metadata?.naturalHeight;
    const dims = rawWidth && rawHeight ? transformDimensions(rawWidth, rawHeight, transform) : undefined;
    const snapshot = ctx.getSnapshot();
    const output = layer.outputNodeId ? snapshot.nodes.find((item) => item.id === layer.outputNodeId) : undefined;
    const outputConnected = Boolean(output?.type === CanvasNodeType.Image && snapshot.connections.some((edge) => edge.fromNodeId === node.id && edge.toNodeId === output.id));
    const loading = renderState.status === "loading";
    const canRender = Boolean(source && layer.text.trim() && !loading);
    const renderError = renderState.status === "error" ? renderState.error : undefined;
    const applyLayerChange = (patch: Partial<TextLayerMetadata>, field: string) => {
        void update(patch, `text-layer:${node.id}:${field}`);
    };
    const commitShadows = (updater: (shadows: readonly TextLayerShadow[]) => readonly TextLayerShadow[], field?: string) => {
        const current = normalizeTextLayer((ctx.getNode(node.id) ?? node).metadata?.textLayer);
        const shadows = updater(current.shadows);
        if (shadows.length < 1 || shadows.length > TEXT_LAYER_SHADOWS_MAX) return;
        const patch = { shadows: [...shadows] };
        if (field) void update(patch, `text-layer:${node.id}:${field}`);
        else void update(patch);
    };
    const updateShadow = (index: number, patch: Partial<TextLayerShadow>, field: string) => {
        commitShadows((shadows) => shadows.map((shadow, itemIndex) => itemIndex === index ? { ...shadow, ...patch } : shadow), `shadow-${index}-${field}`);
    };
    const addShadow = () => {
        commitShadows((shadows) => shadows.length >= TEXT_LAYER_SHADOWS_MAX ? shadows : [...shadows, defaultTextLayerShadow()]);
    };
    const removeShadow = (index: number) => {
        commitShadows((shadows) => shadows.length <= 1 ? shadows : shadows.filter((_, itemIndex) => itemIndex !== index));
    };
    const selectFont = (fontId: string) => {
        const font = resolveOfflineFont(fontId);
        applyLayerChange({ fontId: font.id, fontWeight: nearestFontWeight(font, layer.fontWeight) }, "font");
    };
    const onRender = () => {
        if (!canRender) return;
        void renderTextLayer(ctx).catch((error) => {
            if (ctx.scope.signal.aborted) return;
            void toast.error(textLayerErrorMessage(error), workbenchMessageOptions.error);
        });
    };
    const reset = DEFAULT_TEXT_LAYER;
    const statusText = !source
        ? "Connect an image node to preview and render."
        : `Source: ${source.node.title || "Image"}${dims ? ` · ${dims.width} × ${dims.height}` : ""}${outputConnected && output ? ` → ${output.title || "Image"}` : ""}`;

    return (
        <div
            data-canvas-no-zoom
            data-text-layer-panel=""
            className="rounded-none border p-3"
            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            <div className="grid grid-cols-[minmax(0,1fr)_264px] gap-3">
                <div className="min-w-0 space-y-2.5">
                    <div className="space-y-1">
                        <label htmlFor={textId} className="fd-micro block" style={{ color: theme.node.muted }}>Text</label>
                        <Textarea
                            id={textId}
                            value={layer.text}
                            onChange={(event) => applyLayerChange({ text: event.currentTarget.value }, "text")}
                            placeholder="Add text over the image…"
                            rows={3}
                            className="min-h-[68px] max-h-[140px] resize-y border px-2.5 py-2 text-xs"
                            style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                        />
                    </div>
                    <TextLayerFontPicker selectedFontId={selectedFont.id} onSelect={selectFont} theme={theme} />
                </div>
                <div className="min-w-0 space-y-2">
                    <div className="space-y-1">
                        <label htmlFor={weightId} className="fd-micro block" style={{ color: theme.node.muted }}>Weight</label>
                        <Select value={String(nearestFontWeight(selectedFont, layer.fontWeight))} onValueChange={(value) => applyLayerChange({ fontWeight: Number(value) }, "weight")}>
                            <SelectTrigger id={weightId} size="sm" aria-label="Font weight" className="h-8 w-full border text-xs" style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent position="popper" className="z-[1200]" style={{ background: theme.toolbar.panel, color: theme.node.text, borderColor: theme.toolbar.border }}>
                                {weights.map((weight) => <SelectItem key={weight} value={String(weight)}>{fontWeightLabel(weight)} ({weight})</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                        <TextLayerNumberField
                            field="x"
                            id={xId}
                            label="X %"
                            ariaLabel="X position in percent"
                            value={layer.x * 100}
                            min={0}
                            max={100}
                            theme={theme}
                            onCommit={(value) => applyLayerChange({ x: value / 100 }, "x")}
                        />
                        <TextLayerNumberField
                            field="y"
                            id={yId}
                            label="Y %"
                            ariaLabel="Y position in percent"
                            value={layer.y * 100}
                            min={0}
                            max={100}
                            theme={theme}
                            onCommit={(value) => applyLayerChange({ y: value / 100 }, "y")}
                        />
                        <TextLayerNumberField
                            field="size"
                            id={sizeFieldId}
                            label="Size %"
                            ariaLabel="Font size in percent"
                            value={layer.fontSize * 100}
                            min={TEXT_LAYER_FONT_SIZE_MIN * 100}
                            max={TEXT_LAYER_FONT_SIZE_MAX * 100}
                            theme={theme}
                            onCommit={(value) => applyLayerChange({ fontSize: value / 100 }, "size")}
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                            <div className="fd-micro flex items-center justify-between" style={{ color: theme.node.muted }}>
                                <label htmlFor={sizeId}>Size</label>
                                <span className="fd-nums">{Math.round(layer.fontSize * 100)}%</span>
                            </div>
                            <input
                                id={sizeId}
                                type="range"
                                min={TEXT_LAYER_FONT_SIZE_MIN}
                                max={TEXT_LAYER_FONT_SIZE_MAX}
                                step={0.005}
                                value={layer.fontSize}
                                className="w-full cursor-pointer"
                                style={{ accentColor: theme.toolbar.activeText }}
                                onChange={(event) => applyLayerChange({ fontSize: Number(event.currentTarget.value) }, "size")}
                            />
                        </div>
                        <div className="space-y-1">
                            <div className="fd-micro flex items-center justify-between" style={{ color: theme.node.muted }}>
                                <label htmlFor={lineHeightId}>Line height</label>
                                <span className="fd-nums">{layer.lineHeight.toFixed(2)}×</span>
                            </div>
                            <input
                                id={lineHeightId}
                                type="range"
                                min={TEXT_LAYER_LINE_HEIGHT_MIN}
                                max={TEXT_LAYER_LINE_HEIGHT_MAX}
                                step={0.05}
                                value={layer.lineHeight}
                                className="w-full cursor-pointer"
                                style={{ accentColor: theme.toolbar.activeText }}
                                onChange={(event) => applyLayerChange({ lineHeight: Number(event.currentTarget.value) }, "lineHeight")}
                            />
                        </div>
                    </div>
                    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
                        <div className="space-y-1">
                            <label htmlFor={colorId} className="fd-micro block" style={{ color: theme.node.muted }}>Color</label>
                            <div className="flex h-8 items-center gap-2">
                                <input
                                    id={colorId}
                                    type="color"
                                    value={layer.color}
                                    aria-label="Text color"
                                    className="h-7 w-9 cursor-pointer rounded-none border bg-transparent p-0.5"
                                    style={{ borderColor: theme.toolbar.border }}
                                    onChange={(event) => applyLayerChange({ color: event.currentTarget.value }, "color")}
                                />
                                <span className="font-mono text-[10px] uppercase opacity-60">{layer.color}</span>
                            </div>
                        </div>
                        <div className="space-y-1">
                            <div className="fd-micro flex items-center justify-between" style={{ color: theme.node.muted }}>
                                <label htmlFor={opacityId}>Opacity</label>
                                <span className="fd-nums">{Math.round(layer.opacity * 100)}%</span>
                            </div>
                            <input
                                id={opacityId}
                                type="range"
                                min={0}
                                max={1}
                                step={0.01}
                                value={layer.opacity}
                                className="h-8 w-full cursor-pointer"
                                style={{ accentColor: theme.toolbar.activeText }}
                                onChange={(event) => applyLayerChange({ opacity: Number(event.currentTarget.value) }, "opacity")}
                            />
                        </div>
                    </div>
                    <div className="space-y-2 rounded-none border p-2" style={{ borderColor: theme.toolbar.border, background: theme.node.panel }}>
                        <div className="flex items-center justify-between gap-2">
                            <span className="fd-micro" style={{ color: theme.node.muted }}>Shadow</span>
                            <Switch
                                size="sm"
                                checked={layer.shadowEnabled}
                                aria-label="Enable text shadows"
                                data-text-layer-shadow-toggle=""
                                onCheckedChange={(checked) => applyLayerChange({ shadowEnabled: checked }, "shadow-enabled")}
                            />
                        </div>
                        {layer.shadowEnabled ? (
                            <>
                                <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
                                    {layer.shadows.map((shadow, index) => (
                                        <div
                                            key={index}
                                            data-text-layer-shadow-row=""
                                            className="space-y-1.5 rounded-none border p-1.5"
                                            style={{ borderColor: theme.toolbar.border, background: theme.toolbar.panel }}
                                        >
                                            <div className="flex items-center gap-1.5">
                                                <input
                                                    id={`${shadowId}-${index}-color`}
                                                    type="color"
                                                    value={shadow.color}
                                                    aria-label={`Shadow ${index + 1} color`}
                                                    data-text-layer-shadow-color=""
                                                    className="h-6 w-8 cursor-pointer rounded-none border bg-transparent p-0.5"
                                                    style={{ borderColor: theme.toolbar.border }}
                                                    onChange={(event) => updateShadow(index, { color: event.currentTarget.value }, "color")}
                                                />
                                                <span className="min-w-0 flex-1 font-mono text-[10px] uppercase opacity-60">{shadow.color}</span>
                                                <button
                                                    type="button"
                                                    data-text-layer-shadow-remove=""
                                                    aria-label={`Remove shadow ${index + 1}`}
                                                    title={layer.shadows.length <= 1 ? "At least one shadow is required" : "Remove shadow"}
                                                    disabled={layer.shadows.length <= 1}
                                                    className="fd-focus-visible inline-flex size-6 items-center justify-center rounded-none border transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) disabled:pointer-events-none disabled:opacity-35 motion-reduce:transition-none"
                                                    style={{ borderColor: theme.toolbar.border, color: theme.node.text }}
                                                    onClick={() => removeShadow(index)}
                                                >
                                                    <Trash2 className="size-3" />
                                                </button>
                                            </div>
                                            <div className="space-y-1">
                                                <div className="fd-micro flex items-center justify-between" style={{ color: theme.node.muted }}>
                                                    <label htmlFor={`${shadowId}-${index}-alpha`}>Alpha</label>
                                                    <span className="fd-nums">{Math.round(shadow.alpha * 100)}%</span>
                                                </div>
                                                <input
                                                    id={`${shadowId}-${index}-alpha`}
                                                    type="range"
                                                    min={0}
                                                    max={1}
                                                    step={0.01}
                                                    value={shadow.alpha}
                                                    data-text-layer-shadow-alpha=""
                                                    className="w-full cursor-pointer"
                                                    style={{ accentColor: theme.toolbar.activeText }}
                                                    onChange={(event) => updateShadow(index, { alpha: Number(event.currentTarget.value) }, "alpha")}
                                                />
                                            </div>
                                            <div className="grid grid-cols-3 gap-1.5">
                                                <TextLayerNumberField
                                                    id={`${shadowId}-${index}-x`}
                                                    label="X px"
                                                    ariaLabel={`Shadow ${index + 1} X offset in pixels`}
                                                    value={shadow.offsetX}
                                                    min={TEXT_LAYER_SHADOW_OFFSET_MIN}
                                                    max={TEXT_LAYER_SHADOW_OFFSET_MAX}
                                                    formatValue={formatPixelValue}
                                                    dataAttributes={{ "data-text-layer-shadow-x": "" }}
                                                    theme={theme}
                                                    onCommit={(value) => updateShadow(index, { offsetX: value }, "x")}
                                                />
                                                <TextLayerNumberField
                                                    id={`${shadowId}-${index}-y`}
                                                    label="Y px"
                                                    ariaLabel={`Shadow ${index + 1} Y offset in pixels`}
                                                    value={shadow.offsetY}
                                                    min={TEXT_LAYER_SHADOW_OFFSET_MIN}
                                                    max={TEXT_LAYER_SHADOW_OFFSET_MAX}
                                                    formatValue={formatPixelValue}
                                                    dataAttributes={{ "data-text-layer-shadow-y": "" }}
                                                    theme={theme}
                                                    onCommit={(value) => updateShadow(index, { offsetY: value }, "y")}
                                                />
                                                <TextLayerNumberField
                                                    id={`${shadowId}-${index}-blur`}
                                                    label="Blur px"
                                                    ariaLabel={`Shadow ${index + 1} blur radius in pixels`}
                                                    value={shadow.blur}
                                                    min={TEXT_LAYER_SHADOW_BLUR_MIN}
                                                    max={TEXT_LAYER_SHADOW_BLUR_MAX}
                                                    formatValue={formatPixelValue}
                                                    dataAttributes={{ "data-text-layer-shadow-blur": "" }}
                                                    theme={theme}
                                                    onCommit={(value) => updateShadow(index, { blur: value }, "blur")}
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    data-text-layer-shadow-add=""
                                    disabled={layer.shadows.length >= TEXT_LAYER_SHADOWS_MAX}
                                    title={layer.shadows.length >= TEXT_LAYER_SHADOWS_MAX ? `Up to ${TEXT_LAYER_SHADOWS_MAX} shadows` : "Add shadow"}
                                    className="fd-focus-visible inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none"
                                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                                    onClick={addShadow}
                                >
                                    <Plus className="size-3" />Add shadow
                                </button>
                            </>
                        ) : null}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <div className="space-y-1">
                            <span className="fd-micro block" style={{ color: theme.node.muted }}>Align</span>
                            <div className="inline-flex items-center gap-0.5 rounded-none border p-0.5" style={{ borderColor: theme.toolbar.border, background: theme.node.panel }}>
                                {ALIGN_OPTIONS.map(({ value, label, Icon }) => {
                                    const active = layer.align === value;
                                    return (
                                        <button
                                            key={value}
                                            type="button"
                                            aria-label={`Align ${label.toLowerCase()}`}
                                            title={`Align ${label.toLowerCase()}`}
                                            aria-pressed={active}
                                            className="fd-focus-visible inline-flex size-7 items-center justify-center rounded-none transition-colors duration-200 ease-[var(--ease-terminal)] motion-reduce:transition-none"
                                            style={{ background: active ? theme.toolbar.activeBg : undefined, color: active ? theme.toolbar.activeText : theme.node.text }}
                                            onClick={() => applyLayerChange({ align: value }, "align")}
                                        >
                                            <Icon className="size-3.5" />
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        <div className="space-y-1">
                            <span className="fd-micro block" style={{ color: theme.node.muted }}>Wrap</span>
                            <div className="flex h-8 items-center">
                                <Switch
                                    size="sm"
                                    checked={layer.wrap}
                                    aria-label="Wrap text"
                                    onCheckedChange={(checked) => applyLayerChange({ wrap: checked }, "wrap")}
                                />
                            </div>
                        </div>
                    </div>
                    <div className="space-y-1">
                        <div className="fd-micro flex items-center justify-between" style={{ color: theme.node.muted }}>
                            <label htmlFor={maxWidthId}>Max width</label>
                            <span className="fd-nums">{Math.round(layer.maxWidth * 100)}%</span>
                        </div>
                        <input
                            id={maxWidthId}
                            type="range"
                            min={0.05}
                            max={1}
                            step={0.01}
                            value={layer.maxWidth}
                            disabled={!layer.wrap}
                            title="Wrapping width as a share of image width"
                            className="w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                            style={{ accentColor: theme.toolbar.activeText }}
                            onChange={(event) => applyLayerChange({ maxWidth: Number(event.currentTarget.value) }, "maxWidth")}
                        />
                    </div>
                    <button
                        type="button"
                        disabled={layer.x === reset.x && layer.y === reset.y}
                        className="fd-focus-visible inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none"
                        style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                        onClick={() => { void update({ x: reset.x, y: reset.y }); }}
                    >
                        <RotateCcw className="size-3" />Reset position
                    </button>
                    <button
                        type="button"
                        data-text-layer-render=""
                        disabled={!canRender}
                        title={!source ? "Connect an image node first" : !layer.text.trim() ? "Add text first" : undefined}
                        className="fd-focus-visible inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-none border px-3 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:opacity-80 disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none"
                        style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.activeText }}
                        onClick={onRender}
                    >
                        {loading ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" /> : <ImagePlus className="size-3.5" />}
                        {loading ? "Rendering…" : outputConnected ? "Update image node" : "Render to image node"}
                    </button>
                    {renderError ? <div role="alert" className="text-[11px] leading-4" style={{ color: theme.status.error }} data-text-layer-error="">{renderError}</div> : null}
                    <div className="min-h-[16px] truncate text-[10px] leading-4" style={{ color: theme.node.muted }} title={statusText}>{statusText}</div>
                </div>
            </div>
        </div>
    );
}

export const TextLayerPanel = memo(TextLayerPanelImpl, (prev, next) => sameTextLayerContext(prev.ctx, next.ctx));
