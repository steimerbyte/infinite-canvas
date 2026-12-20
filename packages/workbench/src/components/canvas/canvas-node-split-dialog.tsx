import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Grid2x2, ListRestart, LoaderCircle, PanelTop, Redo2, Rows3, Trash2, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";

import type { ImageSplitParams } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { TooltipProvider } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { hostActions } from "@workbench/lib/canvas/host-actions";
import type { ImageNodeEditorProps } from "@workbench/components/canvas/use-image-node-edits";
import { useImageEditorViewport } from "@workbench/components/canvas/use-image-editor-viewport";
import { ImageEditorAction, ImageStageOverlay } from "./image-editor-action";
import { CanvasDialog } from "@workbench/components/canvas/canvas-dialog";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";

const defaultParams: ImageSplitParams = { rows: 2, columns: 2, horizontalLines: [0.5], verticalLines: [0.5] };
const maxGridSize = 12;
type ActiveLine = { axis: "horizontal" | "vertical"; index: number } | null;

export function CanvasNodeSplitDialog({ nodeId, scope, dataUrl, image, loadingPreview, open, onClose, onLoadPreview, stageReady = true, stageError }: ImageNodeEditorProps) {
    const [submitting, setSubmitting] = useState(false);
    const [failedPreview, setFailedPreview] = useState<string>();
    const hasPreview = Boolean(dataUrl && dataUrl !== failedPreview && image);
    const [params, setParams] = useState(defaultParams);
    const [active, setActive] = useState<ActiveLine>(null);
    const historyRef = useRef<ImageSplitParams[]>([]);
    const redoRef = useRef<ImageSplitParams[]>([]);
    const dragAbortRef = useRef<AbortController | null>(null);
    const [historySize, setHistorySize] = useState(0);
    const [redoSize, setRedoSize] = useState(0);
    const viewport = useImageEditorViewport(image, open);
    const previewRef = viewport.stageRef;
    const horizontalLines = params.horizontalLines || [];
    const verticalLines = params.verticalLines || [];
    const rows = horizontalLines.length + 1;
    const columns = verticalLines.length + 1;
    const total = rows * columns;
    const pieceSize = image ? { width: Math.max(1, Math.floor(image.width / columns)), height: Math.max(1, Math.floor(image.height / rows)) } : null;

    useEffect(() => {
        if (!open) return;
        setParams(defaultParams);
        setActive(null);
        historyRef.current = [];
        redoRef.current = [];
        setHistorySize(0);
        setRedoSize(0);
    }, [open]);

    useEffect(() => {
        if (!open) dragAbortRef.current?.abort();
        return () => dragAbortRef.current?.abort();
    }, [open]);

    const update = (key: "rows" | "columns", value: number) => {
        const count = clampGrid(value);
        pushHistory(historyRef, redoRef, params, setHistorySize, setRedoSize);
        setActive(null);
        setParams((current) => ({ ...current, [key]: count, [key === "rows" ? "horizontalLines" : "verticalLines"]: buildGridLines(count) }));
    };
    const addLine = (axis: "horizontal" | "vertical") => {
        pushHistory(historyRef, redoRef, params, setHistorySize, setRedoSize);
        const key = axis === "horizontal" ? "horizontalLines" : "verticalLines";
        const spot = findLineSpot(params[key] || []);
        const lines = [...(params[key] || []), spot].sort((a, b) => a - b);
        setActive({ axis, index: lines.indexOf(spot) });
        setParams({ ...params, [key]: lines, rows: axis === "horizontal" ? lines.length + 1 : params.rows, columns: axis === "vertical" ? lines.length + 1 : params.columns });
    };
    const deleteLine = () => {
        if (!active) return;
        pushHistory(historyRef, redoRef, params, setHistorySize, setRedoSize);
        setParams((current) => {
            const key = active.axis === "horizontal" ? "horizontalLines" : "verticalLines";
            const lines = (current[key] || []).filter((_, index) => index !== active.index);
            return { ...current, [key]: lines, rows: active.axis === "horizontal" ? lines.length + 1 : current.rows, columns: active.axis === "vertical" ? lines.length + 1 : current.columns };
        });
        setActive(null);
    };
    const startDrag = (axis: "horizontal" | "vertical", index: number, event: ReactPointerEvent) => {
        if (!stageReady) return;
        event.preventDefault();
        event.stopPropagation();
        setActive({ axis, index });
        const box = previewRef.current?.getBoundingClientRect();
        if (!box) return;
        pushHistory(historyRef, redoRef, params, setHistorySize, setRedoSize);
        dragAbortRef.current?.abort();
        const controller = new AbortController();
        dragAbortRef.current = controller;
        const move = (moveEvent: PointerEvent) => setLine(axis, index, axis === "horizontal" ? (moveEvent.clientY - box.top) / box.height : (moveEvent.clientX - box.left) / box.width);
        const stop = () => controller.abort();
        window.addEventListener("pointermove", move, { signal: controller.signal });
        window.addEventListener("pointerup", stop, { signal: controller.signal });
        window.addEventListener("pointercancel", stop, { signal: controller.signal });
    };
    const setLine = (axis: "horizontal" | "vertical", index: number, value: number) => {
        setParams((current) => {
            const key = axis === "horizontal" ? "horizontalLines" : "verticalLines";
            const lines = [...(current[key] || [])];
            lines[index] = clampLine(value, lines[index - 1] ?? 0, lines[index + 1] ?? 1);
            return { ...current, [key]: lines };
        });
    };
    const resetLines = () => {
        pushHistory(historyRef, redoRef, params, setHistorySize, setRedoSize);
        setActive(null);
        setParams((current) => ({ ...current, horizontalLines: buildGridLines(current.rows), verticalLines: buildGridLines(current.columns) }));
    };
    const undoSplit = useCallback(() => {
        const previous = historyRef.current.pop();
        if (!previous) return;
        redoRef.current.push(cloneSplitParams(params));
        setParams(previous);
        setActive(null);
        setHistorySize(historyRef.current.length);
        setRedoSize(redoRef.current.length);
    }, [params]);
    const redoSplit = useCallback(() => {
        const next = redoRef.current.pop();
        if (!next) return;
        historyRef.current.push(cloneSplitParams(params));
        setParams(next);
        setActive(null);
        setHistorySize(historyRef.current.length);
        setRedoSize(redoRef.current.length);
    }, [params]);

    useEffect(() => {
        if (!open || !stageReady) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (target?.closest("input,textarea,[contenteditable='true']")) return;
            const key = event.key.toLowerCase();
            const isUndo = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && key === "z";
            const isRedo = (event.metaKey || event.ctrlKey) && !event.altKey && ((event.shiftKey && key === "z") || (!event.shiftKey && key === "y"));
            const isDelete = event.key === "Delete" || event.key === "Backspace";
            if (!isUndo && !isRedo && !isDelete) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (isDelete) deleteLine();
            else if (isRedo) redoSplit();
            else undoSplit();
        };
        window.addEventListener("keydown", handleKeyDown, true);
        return () => window.removeEventListener("keydown", handleKeyDown, true);
    }, [active, open, params, redoSplit, stageReady, undoSplit]);
    const confirmParams = { ...params, horizontalLines, verticalLines, rows, columns };
    const confirm = async () => {
        if (!stageReady || submitting || !hasPreview) return;
        setSubmitting(true);
        try {
            const result = await hostActions.nodeSplitImage({ nodeId, params: confirmParams }, scope.signal);
            if (!scope.signal.aborted) {
                toast.success(`Split into ${result.selection.nodeIds.length} child node${result.selection.nodeIds.length === 1 ? "" : "s"}`, workbenchMessageOptions.success);
                onClose();
            }
        } catch (error) { if (!scope.signal.aborted) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error); }
        finally { if (!scope.signal.aborted) setSubmitting(false); }
    };

    return (
        <CanvasDialog title="Split Image" hideTitle open={open} onClose={onClose} width={780}>
            <div className="space-y-5" data-canvas-no-zoom>
                <div>
                    <h2 className="fd-display text-xl">Split Image</h2>
                    <p className="mt-1 text-sm text-muted-foreground">{`Generate ${total} child image node${total === 1 ? "" : "s"}, arranged by the original grid to the right of the canvas`}</p>
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">Scroll to zoom · Middle-click or Space + left-drag to pan · Delete to remove selected line · Ctrl/Cmd+Z to undo · Ctrl/Cmd+Shift+Z to redo</p>
                </div>
                <div className="grid gap-6 md:grid-cols-[minmax(260px,1fr)_280px]">
                    <div className="rounded-none border border-border p-4">
                        <div
                            ref={viewport.viewportRef}
                            {...viewport.panHandlers}
                            className={`relative isolate h-[340px] min-h-[300px] rounded-none bg-surface-2 ${viewport.scrollClassName} ${viewport.isPanning ? "cursor-grabbing" : viewport.spacePressed ? "cursor-grab" : ""}`}
                        >
                            {hasPreview ? <div className="relative" style={viewport.contentStyle}>
                                <div ref={previewRef} className="absolute isolate overflow-hidden rounded-none bg-well [backface-visibility:hidden] [contain:layout_paint] [transform:translateZ(0)]" style={viewport.stageStyle}>
                                    <div className="absolute left-0 top-0 [backface-visibility:hidden]" style={viewport.mediaStyle}>
                                        <img src={dataUrl} alt="" className="block h-full w-full object-contain" draggable={false} onError={() => setFailedPreview(dataUrl)} />
                                    </div>
                                    <SplitGrid horizontalLines={horizontalLines} verticalLines={verticalLines} active={active} onPointerDown={startDrag} />
                                </div>
                            </div> : <div className="grid h-full min-h-[300px] place-items-center"><Button type="button" variant="outline" disabled={loadingPreview} aria-busy={loadingPreview} onClick={onLoadPreview}>{loadingPreview && <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />}Load image preview</Button></div>}
                            <ImageStageOverlay active={!stageReady} error={stageError} onRetry={onLoadPreview} />
                        </div>
                        <div className="mt-3 flex items-center justify-between text-sm">
                            <TooltipProvider delayDuration={200}><div className="flex items-center gap-1">
                                <ImageEditorAction label="Undo split adjustments" hint="Undo split adjustments (Ctrl/Cmd+Z)" disabled={!stageReady || !historySize} onClick={undoSplit}><Undo2 aria-hidden className="size-4" /></ImageEditorAction>
                                <ImageEditorAction label="Redo split adjustments" hint="Redo split adjustments (Ctrl/Cmd+Shift+Z)" disabled={!stageReady || !redoSize} onClick={redoSplit}><Redo2 aria-hidden className="size-4" /></ImageEditorAction>
                                <ImageEditorAction label="Zoom out" disabled={!stageReady || !viewport.canZoomOut} onClick={viewport.zoomOut}><ZoomOut aria-hidden className="size-4" /></ImageEditorAction>
                                <button type="button" disabled={!stageReady} className="fd-focus-visible fd-nums min-w-14 text-center text-xs font-medium text-label transition-colors duration-200 ease-[var(--ease-terminal)] hover:text-foreground disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none" onClick={viewport.resetZoom}>
                                    {Math.round(viewport.zoom * 100)}%
                                </button>
                                <ImageEditorAction label="Zoom in" disabled={!stageReady || !viewport.canZoomIn} onClick={viewport.zoomIn}><ZoomIn aria-hidden className="size-4" /></ImageEditorAction>
                            </div></TooltipProvider>
                            <span className="fd-nums text-xs font-medium text-muted-foreground">{image ? `${image.width} x ${image.height} px` : "Loading"}</span>
                        </div>
                    </div>
                    <div inert={!stageReady} className={`space-y-5 py-2 ${stageReady ? "" : "pointer-events-none opacity-60"}`}>
                        <NumberField label="Rows" value={rows} onChange={(value) => update("rows", value)} />
                        <NumberField label="Columns" value={columns} onChange={(value) => update("columns", value)} />
                        <div className="grid grid-cols-2 gap-2">
                            <Button type="button" variant="outline" onClick={() => addLine("horizontal")}>
                                <Rows3 aria-hidden className="size-4" />Horizontal lines
                            </Button>
                            <Button type="button" variant="outline" onClick={() => addLine("vertical")}>
                                <PanelTop aria-hidden className="size-4 rotate-90" />Vertical lines
                            </Button>
                            <Button type="button" variant="outline" disabled={!active} onClick={deleteLine}>
                                <Trash2 aria-hidden className="size-4" />Delete line
                            </Button>
                            <Button type="button" variant="outline" onClick={resetLines}>
                                <ListRestart aria-hidden className="size-4" />Reset lines
                            </Button>
                        </div>
                        <div className="rounded-none border border-border px-4 py-3 text-sm">
                            <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Slice count</span>
                                <span className="fd-nums font-medium">{`${total}`}</span>
                            </div>
                            <div className="mt-2 flex items-center justify-between">
                                <span className="text-muted-foreground">Approx. average</span>
                                <span className="fd-nums font-medium">{pieceSize ? `${pieceSize.width} x ${pieceSize.height}` : "Unknown"}</span>
                            </div>
                        </div>
                        <Button type="button" size="lg" className="w-full" aria-busy={submitting} disabled={!hasPreview || submitting || !stageReady} onClick={() => { void confirm(); }}>
                            {submitting ? <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : <Grid2x2 aria-hidden className="size-4" />}Generate Child Nodes
                        </Button>
                    </div>
                </div>
            </div>
        </CanvasDialog>
    );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <label className="block space-y-2">
            <span className="fd-micro block text-label">{label}</span>
            <Input type="number" className="w-full" min={1} max={maxGridSize} step={1} value={draft ?? value} onChange={(event) => {
                setDraft(event.target.value);
                if (event.target.value !== "") onChange(event.target.valueAsNumber);
            }} onBlur={() => setDraft(null)} />
        </label>
    );
}

function SplitGrid({ horizontalLines, verticalLines, active, onPointerDown }: { horizontalLines: number[]; verticalLines: number[]; active: ActiveLine; onPointerDown: (axis: "horizontal" | "vertical", index: number, event: ReactPointerEvent) => void }) {
    return (
        <div className="pointer-events-none absolute inset-0">
            {verticalLines.map((line, index) => (
                <div key={`column-${index}`} className="pointer-events-auto absolute inset-y-0 -ml-2 w-4 cursor-ew-resize" style={{ left: `${line * 100}%` }} onPointerDown={(event) => onPointerDown("vertical", index, event)}>
                    <div className={`absolute left-1/2 top-0 h-full border-l ${active?.axis === "vertical" && active.index === index ? "border-highlight" : "border-foreground"}`} />
                </div>
            ))}
            {horizontalLines.map((line, index) => (
                <div key={`row-${index}`} className="pointer-events-auto absolute inset-x-0 -mt-2 h-4 cursor-ns-resize" style={{ top: `${line * 100}%` }} onPointerDown={(event) => onPointerDown("horizontal", index, event)}>
                    <div className={`absolute left-0 top-1/2 w-full border-t ${active?.axis === "horizontal" && active.index === index ? "border-highlight" : "border-foreground"}`} />
                </div>
            ))}
        </div>
    );
}

function buildGridLines(count: number) {
    return Array.from({ length: Math.max(1, count) - 1 }, (_, index) => (index + 1) / count);
}

function findLineSpot(lines: number[]) {
    const cuts = [0, ...lines, 1].sort((a, b) => a - b);
    let spot = 0.5;
    let max = 0;
    for (let index = 0; index < cuts.length - 1; index += 1) {
        const gap = cuts[index + 1] - cuts[index];
        if (gap > max) {
            max = gap;
            spot = cuts[index] + gap / 2;
        }
    }
    return spot;
}

function clampLine(value: number, min: number, max: number) {
    return Math.min(max - 0.01, Math.max(min + 0.01, value));
}

function clampGrid(value: number) {
    return Math.min(maxGridSize, Math.max(1, Math.round(value)));
}

function cloneSplitParams(params: ImageSplitParams) {
    return {
        ...params,
        horizontalLines: [...(params.horizontalLines || [])],
        verticalLines: [...(params.verticalLines || [])],
    };
}

function pushHistory(historyRef: { current: ImageSplitParams[] }, redoRef: { current: ImageSplitParams[] }, params: ImageSplitParams, setHistorySize: (size: number) => void, setRedoSize: (size: number) => void) {
    historyRef.current.push(cloneSplitParams(params));
    if (historyRef.current.length > 50) historyRef.current.shift();
    redoRef.current = [];
    setHistorySize(historyRef.current.length);
    setRedoSize(0);
}
