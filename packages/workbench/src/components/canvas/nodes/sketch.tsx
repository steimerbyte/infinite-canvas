import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { nanoid } from "nanoid";
import { Hand, LoaderCircle, PencilLine } from "lucide-react";
import { toast } from "sonner";
import type { CanvasNodeContentProps } from "@infinite-canvas/plugin-sdk";
import { canvasApply } from "@infinite-canvas/plugin-sdk/builtin";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { eraseSketchAt } from "@infinite-canvas/shared/canvas/sketch/geometry";
import { SKETCH_COLOR_HEX, SKETCH_TEXT_SIZE, parseSketch, type SketchColor, type SketchElement, type SketchMetadata, type SketchPoint, type SketchSize, type SketchTool, type SketchUnderlay } from "@infinite-canvas/shared/canvas/sketch/schema";
import { createSketchUnderlay, fitSketchUnderlay, nudgeSketchUnderlay, scaleSketchUnderlay, setSketchUnderlayOpacity, toggleSketchUnderlayLock, toggleSketchUnderlayVisibility, type SketchNudgeDirection, type SketchScaleDirection } from "@infinite-canvas/shared/canvas/sketch/underlay";
import type { CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";
import { SKETCH_DEFAULT_COLOR, SKETCH_DEFAULT_SIZE, SKETCH_DEFAULT_TOOL, sketchUnderlayErrorMessage } from "@workbench/lib/canvas/sketch";
import { downloadSketchExport, sketchExportErrorMessage, type SketchExportFormat } from "@workbench/lib/canvas/sketch-export";
import { createSketchPointerGate, type SketchPointerGate } from "@workbench/lib/canvas/sketch-input";
import { uploadSketchUnderlay } from "@workbench/lib/canvas/sketch-upload";
import { getImagePreviewRevision, loadImagePreview, previewUrlFor, subscribeImagePreviews } from "@workbench/services/image-storage";
import { CanvasDialog } from "@workbench/components/canvas/canvas-dialog";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { SKETCH_FONT_FAMILY, SketchArtwork } from "./sketch-svg";
import { SketchToolbar } from "./sketch-toolbar";
import { SketchUnderlayBar } from "./sketch-underlay-bar";

type PenElement = Extract<SketchElement, { kind: "pen" }>;
type ShapeElement = Extract<SketchElement, { kind: "rect" | "ellipse" | "line" | "arrow" }>;
type ShapeTool = "rect" | "ellipse" | "arrow";

type Interaction =
    | { kind: "pen"; pointerId: number; element: PenElement }
    | { kind: "shape"; pointerId: number; tool: ShapeTool; element: ShapeElement }
    | { kind: "erase"; pointerId: number; baseSketch: SketchMetadata; elements: SketchElement[]; changed: boolean };

type DraftView = { elements: readonly SketchElement[]; replace: boolean };
type SketchHistory = { past: SketchMetadata[]; current: SketchMetadata; future: SketchMetadata[] };
type TextOverlay = { seq: number; x: number; y: number; color: SketchColor; size: SketchSize; value: string };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const stopPropagation = (event: { stopPropagation(): void }) => event.stopPropagation();
const sketchKey = (sketch: SketchMetadata) => JSON.stringify(parseSketch(sketch));
const pointerPressure = (pointerType: string, pressure: number) => pointerType === "pen" ? (pressure > 0 ? pressure : 0.5) : 0.5;

export function SketchContent({ ctx }: CanvasNodeContentProps) {
    const theme = ctx.theme as WorkbenchCanvasTheme;
    const liveRaw = useSyncExternalStore(
        ctx.subscribe,
        () => ctx.getNode(ctx.node.id)?.metadata?.sketch,
        () => ctx.node.metadata?.sketch,
    );
    const historyRef = useRef<SketchHistory | null>(null);
    if (historyRef.current === null) historyRef.current = { past: [], current: parseSketch(liveRaw), future: [] };
    const pendingKeyRef = useRef<string | null>(null);
    const [, setRenderVersion] = useState(0);
    const bump = useCallback(() => setRenderVersion((version) => version + 1), []);
    const ctxRef = useRef(ctx);
    ctxRef.current = ctx;

    const executeUpdate = useCallback((next: SketchMetadata, key: string) => {
        const activeCtx = ctxRef.current;
        const nodeId = activeCtx.node.id;
        void activeCtx.commands.execute(canvasApply, { ops: [{ type: "update_node", id: nodeId, metadata: { sketch: next } }] }, { scope: activeCtx.scope }).catch((error) => {
            if (activeCtx.scope.signal.aborted || pendingKeyRef.current !== key) return;
            pendingKeyRef.current = null;
            const live = parseSketch(activeCtx.getNode(nodeId)?.metadata?.sketch ?? activeCtx.node.metadata?.sketch);
            historyRef.current = { past: [], current: live, future: [] };
            bump();
            toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
        });
    }, [bump]);

    const persist = useCallback((next: SketchMetadata) => {
        const key = sketchKey(next);
        pendingKeyRef.current = key;
        bump();
        executeUpdate(next, key);
    }, [bump, executeUpdate]);

    const commit = useCallback((next: SketchMetadata) => {
        const history = historyRef.current!;
        history.past = [...history.past, history.current].slice(-50);
        history.future = [];
        history.current = next;
        persist(next);
    }, [persist]);

    const undo = useCallback(() => {
        const history = historyRef.current!;
        if (history.past.length === 0) return;
        const previous = history.past[history.past.length - 1];
        history.past = history.past.slice(0, -1);
        history.future = [history.current, ...history.future].slice(0, 50);
        history.current = previous;
        persist(previous);
    }, [persist]);

    const redo = useCallback(() => {
        const history = historyRef.current!;
        if (history.future.length === 0) return;
        const next = history.future[0];
        history.future = history.future.slice(1);
        history.past = [...history.past, history.current].slice(-50);
        history.current = next;
        persist(next);
    }, [persist]);

    useEffect(() => {
        const history = historyRef.current!;
        const live = parseSketch(liveRaw);
        const liveKey = JSON.stringify(live);
        if (pendingKeyRef.current !== null) {
            if (liveKey === pendingKeyRef.current) pendingKeyRef.current = null;
            return;
        }
        if (liveKey === sketchKey(history.current)) return;
        historyRef.current = { past: [], current: live, future: [] };
        bump();
    }, [liveRaw, bump]);

    const [tool, setTool] = useState<SketchTool>(SKETCH_DEFAULT_TOOL);
    const [color, setColor] = useState<SketchColor>(SKETCH_DEFAULT_COLOR);
    const [size, setSize] = useState<SketchSize>(SKETCH_DEFAULT_SIZE);
    const [draftView, setDraftView] = useState<DraftView | null>(null);
    const [textOverlay, setTextOverlay] = useState<TextOverlay | null>(null);
    const [opacityDraft, setOpacityDraft] = useState<number | null>(null);
    const [exportOpen, setExportOpen] = useState(false);
    const [exporting, setExporting] = useState<SketchExportFormat | null>(null);

    const paperRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const textInputRef = useRef<HTMLInputElement>(null);
    const textOverlayRef = useRef<TextOverlay | null>(null);
    const textSeqRef = useRef(0);
    const textPointerRef = useRef<number | null>(null);
    const interactionRef = useRef<Interaction | null>(null);
    const rafRef = useRef<number | null>(null);
    const gateRef = useRef<SketchPointerGate | null>(null);
    if (gateRef.current === null) gateRef.current = createSketchPointerGate();
    const uploadAbortRef = useRef<AbortController | null>(null);
    const exportAbortRef = useRef<AbortController | null>(null);

    const history = historyRef.current!;
    const sketch = history.current;
    const underlay = sketch.underlay;
    const storageKey = underlay?.storageKey;

    useEffect(() => {
        if (storageKey) void loadImagePreview(storageKey).catch(() => {});
    }, [storageKey]);
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const underlayHref = storageKey ? previewUrlFor(storageKey) : undefined;

    const displaySketch = useMemo(() => {
        if (opacityDraft === null || !sketch.underlay) return sketch;
        return { ...sketch, underlay: { ...sketch.underlay, opacity: clamp(opacityDraft / 100, 0, 1) } };
    }, [sketch, opacityDraft]);

    const artworkElements = useMemo(() => {
        if (!draftView) return sketch.elements;
        if (draftView.replace) return draftView.elements;
        return [...sketch.elements, ...draftView.elements];
    }, [sketch, draftView]);

    useEffect(() => {
        if (textOverlay) textInputRef.current?.focus();
    }, [textOverlay?.seq]);

    const cancelDraft = useCallback(() => {
        interactionRef.current = null;
        textPointerRef.current = null;
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        setDraftView(null);
    }, []);

    const scheduleDraft = useCallback(() => {
        if (rafRef.current !== null) return;
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            const interaction = interactionRef.current;
            if (!interaction) return;
            if (interaction.kind === "erase") setDraftView({ elements: interaction.elements, replace: true });
            else setDraftView({ elements: [interaction.element], replace: false });
        });
    }, []);

    const submitText = useCallback(() => {
        const overlay = textOverlayRef.current;
        if (!overlay) return;
        textOverlayRef.current = null;
        setTextOverlay(null);
        const text = overlay.value.trim();
        if (!text) return;
        const current = historyRef.current!.current;
        const element: SketchElement = { id: nanoid(), kind: "text", color: overlay.color, size: overlay.size, x: overlay.x, y: overlay.y, text };
        commit({ ...current, elements: [...current.elements, element] });
    }, [commit]);

    const cancelText = useCallback(() => {
        textOverlayRef.current = null;
        setTextOverlay(null);
    }, []);

    const updateTextValue = useCallback((value: string) => {
        const overlay = textOverlayRef.current;
        if (!overlay) return;
        const next = { ...overlay, value };
        textOverlayRef.current = next;
        setTextOverlay(next);
    }, []);

    useEffect(() => {
        const signal = ctx.scope.signal;
        const abort = () => {
            interactionRef.current = null;
            textPointerRef.current = null;
            if (rafRef.current !== null) {
                cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
            gateRef.current?.reset();
            uploadAbortRef.current?.abort();
            uploadAbortRef.current = null;
            exportAbortRef.current?.abort();
            exportAbortRef.current = null;
        };
        signal.addEventListener("abort", abort);
        return () => {
            signal.removeEventListener("abort", abort);
            abort();
        };
    }, [ctx.scope.signal]);

    const toPaperPoint = (clientX: number, clientY: number, paper: { width: number; height: number }): [number, number] => {
        const rect = paperRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return [0, 0];
        return [
            clamp(((clientX - rect.left) / rect.width) * paper.width, 0, paper.width),
            clamp(((clientY - rect.top) / rect.height) * paper.height, 0, paper.height),
        ];
    };

    const openTextOverlay = (x: number, y: number, paper: { width: number; height: number }) => {
        const fontSize = SKETCH_TEXT_SIZE[size];
        const overlay: TextOverlay = {
            seq: ++textSeqRef.current,
            x: Math.min(x, Math.max(0, paper.width - 56)),
            y: clamp(y, fontSize, paper.height),
            color,
            size,
            value: "",
        };
        textOverlayRef.current = overlay;
        setTextOverlay(overlay);
    };

    const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        const gate = gateRef.current!;
        const result = gate.down(event.pointerId, event.pointerType);
        if (!result.accept) return;
        if (result.cancelPointerId !== undefined) cancelDraft();
        if (textOverlayRef.current) {
            textInputRef.current?.blur();
            submitText();
        }
        if (event.pointerType !== "mouse") event.preventDefault();
        event.stopPropagation();
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            // Capture is best-effort when the pointer is already released.
        }
        const current = historyRef.current!.current;
        const [x, y] = toPaperPoint(event.clientX, event.clientY, current.paper);
        if (tool === "text") {
            textPointerRef.current = event.pointerId;
            return;
        }
        if (tool === "pen") {
            const element: PenElement = { id: nanoid(), kind: "pen", color, size, points: [[x, y, pointerPressure(event.pointerType, event.pressure)]] };
            interactionRef.current = { kind: "pen", pointerId: event.pointerId, element };
            scheduleDraft();
            return;
        }
        if (tool === "eraser") {
            const next = eraseSketchAt(current, x, y);
            const interaction: Interaction = { kind: "erase", pointerId: event.pointerId, baseSketch: current, elements: next ? next.elements : current.elements, changed: next !== null };
            interactionRef.current = interaction;
            if (next) scheduleDraft();
            return;
        }
        const shapeTool: ShapeTool = tool === "rect" || tool === "ellipse" ? tool : "arrow";
        const element: ShapeElement = {
            id: nanoid(),
            kind: shapeTool === "rect" ? "rect" : shapeTool === "ellipse" ? "ellipse" : event.shiftKey ? "line" : "arrow",
            color,
            size,
            x1: x,
            y1: y,
            x2: x,
            y2: y,
        };
        interactionRef.current = { kind: "shape", pointerId: event.pointerId, tool: shapeTool, element };
        scheduleDraft();
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const gate = gateRef.current!;
        if (!gate.move(event.pointerId)) return;
        const interaction = interactionRef.current;
        if (!interaction || interaction.pointerId !== event.pointerId) return;
        const native = event.nativeEvent;
        const coalesced = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [];
        const samples = coalesced.length > 0 ? coalesced : [native];
        const paper = historyRef.current!.current.paper;
        if (interaction.kind === "pen") {
            const points = interaction.element.points;
            let appended = false;
            for (const sample of samples) {
                const [x, y] = toPaperPoint(sample.clientX, sample.clientY, paper);
                const last = points[points.length - 1];
                if (last && Math.hypot(x - last[0], y - last[1]) < 0.8) continue;
                points.push([x, y, pointerPressure(sample.pointerType, sample.pressure)]);
                appended = true;
            }
            if (appended) scheduleDraft();
            return;
        }
        if (interaction.kind === "shape") {
            const sample = samples[samples.length - 1];
            const [x, y] = toPaperPoint(sample.clientX, sample.clientY, paper);
            const element = interaction.element;
            const activeTool = interaction.tool;
            if (activeTool === "arrow") {
                interaction.element = { id: element.id, kind: sample.shiftKey ? "line" : "arrow", color: element.color, size: element.size, x1: element.x1, y1: element.y1, x2: x, y2: y };
            } else {
                interaction.element = { id: element.id, kind: activeTool, color: element.color, size: element.size, x1: element.x1, y1: element.y1, x2: x, y2: y };
            }
            scheduleDraft();
            return;
        }
        let changed = false;
        for (const sample of samples) {
            const [x, y] = toPaperPoint(sample.clientX, sample.clientY, paper);
            const next = eraseSketchAt({ ...interaction.baseSketch, elements: interaction.elements }, x, y);
            if (!next) continue;
            interaction.elements = next.elements;
            changed = true;
        }
        if (changed) {
            interaction.changed = true;
            scheduleDraft();
        }
    };

    const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
        const gate = gateRef.current!;
        if (!gate.up(event.pointerId)) return;
        try {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
            // Capture may already be released by the browser.
        }
        if (textPointerRef.current === event.pointerId) {
            textPointerRef.current = null;
            if (!textOverlayRef.current) {
                const paper = historyRef.current!.current.paper;
                const [x, y] = toPaperPoint(event.clientX, event.clientY, paper);
                openTextOverlay(x, y, paper);
            }
            return;
        }
        const interaction = interactionRef.current;
        if (!interaction || interaction.pointerId !== event.pointerId) return;
        interactionRef.current = null;
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        setDraftView(null);
        const current = historyRef.current!.current;
        if (interaction.kind === "pen") {
            const points = interaction.element.points.map((point): SketchPoint => [point[0], point[1], point[2]]);
            commit({ ...current, elements: [...current.elements, { ...interaction.element, points }] });
            return;
        }
        if (interaction.kind === "erase") {
            if (interaction.changed) commit({ ...current, elements: interaction.elements });
            return;
        }
        const element = interaction.element;
        if (interaction.tool === "rect" || interaction.tool === "ellipse") {
            if (Math.abs(element.x2 - element.x1) < 2 || Math.abs(element.y2 - element.y1) < 2) return;
            commit({ ...current, elements: [...current.elements, element] });
            return;
        }
        if (Math.hypot(element.x2 - element.x1, element.y2 - element.y1) < 2) return;
        const kind = element.kind === "line" || event.shiftKey ? "line" : "arrow";
        const line: SketchElement = { id: element.id, kind, color: element.color, size: element.size, x1: element.x1, y1: element.y1, x2: element.x2, y2: element.y2 };
        commit({ ...current, elements: [...current.elements, line] });
    };

    const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!gateRef.current!.cancel(event.pointerId)) return;
        cancelDraft();
    };

    const applyUnderlay = (next: SketchUnderlay | undefined) => {
        const current = historyRef.current!.current;
        if (!current.underlay || !next) return;
        if (JSON.stringify(next) === JSON.stringify(current.underlay)) return;
        commit({ ...current, underlay: next });
    };

    const handleVisibility = () => {
        const current = historyRef.current!.current;
        if (current.underlay) applyUnderlay(toggleSketchUnderlayVisibility(current.underlay));
    };

    const handleOpacityChange = (percent: number) => {
        setOpacityDraft(Math.round(clamp(percent, 0, 100)));
    };

    const handleOpacityCommit = (percent: number) => {
        setOpacityDraft(null);
        const current = historyRef.current!.current;
        if (!current.underlay) return;
        const rounded = Math.round(clamp(percent, 0, 100));
        if (Math.round(current.underlay.opacity * 100) === rounded) return;
        applyUnderlay(setSketchUnderlayOpacity(current.underlay, rounded));
    };

    const handleNudge = (direction: SketchNudgeDirection) => {
        const current = historyRef.current!.current;
        if (!current.underlay || current.underlay.locked) return;
        applyUnderlay(nudgeSketchUnderlay(current.underlay, direction, current.paper));
    };

    const handleScale = (direction: SketchScaleDirection) => {
        const current = historyRef.current!.current;
        if (!current.underlay || current.underlay.locked) return;
        applyUnderlay(scaleSketchUnderlay(current.underlay, direction, current.paper));
    };

    const handleFit = () => {
        const current = historyRef.current!.current;
        if (!current.underlay || current.underlay.locked) return;
        applyUnderlay(fitSketchUnderlay(current.underlay, current.paper));
    };

    const handleLock = () => {
        const current = historyRef.current!.current;
        if (current.underlay) applyUnderlay(toggleSketchUnderlayLock(current.underlay));
    };

    const handleClear = () => {
        const current = historyRef.current!.current;
        if (current.elements.length === 0) return;
        commit({ ...current, elements: [] });
    };

    const uploadUnderlayFile = async (file: File) => {
        uploadAbortRef.current?.abort();
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        const signal = AbortSignal.any([ctxRef.current.scope.signal, controller.signal]);
        try {
            const result = await uploadSketchUnderlay(file, signal);
            if (signal.aborted) return;
            const current = historyRef.current!.current;
            commit({ ...current, underlay: createSketchUnderlay({ ...result }) });
        } catch (error) {
            if (!signal.aborted) toast.error(sketchUnderlayErrorMessage(error), workbenchMessageOptions.error);
        } finally {
            if (uploadAbortRef.current === controller) uploadAbortRef.current = null;
        }
    };

    const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
        const input = event.currentTarget;
        const file = input.files?.[0];
        input.value = "";
        if (file) void uploadUnderlayFile(file);
    };

    const openReferencePicker = () => {
        const input = fileInputRef.current;
        if (!input) return;
        input.value = "";
        input.click();
    };

    const closeExportDialog = () => {
        exportAbortRef.current?.abort();
        exportAbortRef.current = null;
        setExporting(null);
        setExportOpen(false);
    };

    const runExport = async (format: SketchExportFormat) => {
        if (exportAbortRef.current || exporting !== null) return;
        const controller = new AbortController();
        exportAbortRef.current = controller;
        const activeCtx = ctxRef.current;
        const signal = AbortSignal.any([activeCtx.scope.signal, controller.signal]);
        setExporting(format);
        const notice = toast.loading(format === "png" ? "Exporting PNG…" : "Exporting SVG…", { className: "workbench-message", duration: Infinity });
        try {
            const current = historyRef.current!.current;
            const liveNode = activeCtx.getNode(activeCtx.node.id);
            await downloadSketchExport(current, liveNode?.title || activeCtx.node.title, format, signal);
            if (signal.aborted) return;
            toast.success("Sketch exported", workbenchMessageOptions.success);
            setExportOpen(false);
        } catch (error) {
            if (!signal.aborted) toast.error(sketchExportErrorMessage(error), workbenchMessageOptions.error);
        } finally {
            toast.dismiss(notice);
            if (exportAbortRef.current === controller) {
                exportAbortRef.current = null;
                setExporting(null);
            }
        }
    };

    const showEmpty = sketch.elements.length === 0 && !sketch.underlay && !draftView && !textOverlay;
    const opacityPercent = opacityDraft ?? (underlay ? Math.round(underlay.opacity * 100) : 0);
    const paperStyle = {
        backgroundColor: "#fbfaf7",
        backgroundImage: "radial-gradient(circle, rgba(68,64,60,.14) 1px, transparent 1.15px)",
        backgroundSize: "16px 16px",
        backgroundPosition: "8px 8px",
    } as CSSProperties;
    const textFontSize = textOverlay ? SKETCH_TEXT_SIZE[textOverlay.size] : 0;

    return (
        <div data-sketch-node="" className="relative flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden">
            <SketchToolbar
                theme={theme}
                tool={tool}
                color={color}
                size={size}
                hasUnderlay={Boolean(underlay)}
                canUndo={history.past.length > 0}
                canRedo={history.future.length > 0}
                canClear={sketch.elements.length > 0}
                canExport={sketch.elements.length > 0}
                exporting={exporting !== null}
                onTool={setTool}
                onColor={setColor}
                onSize={setSize}
                onUndo={undo}
                onRedo={redo}
                onClear={handleClear}
                onReference={openReferencePicker}
                onExport={() => setExportOpen(true)}
            />
            <div
                ref={paperRef}
                className="@container relative min-h-0 min-w-0 flex-1 touch-none select-none overflow-hidden"
                style={paperStyle}
                onMouseDown={stopPropagation}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onLostPointerCapture={handlePointerCancel}
            >
                <SketchArtwork
                    sketch={displaySketch}
                    elements={artworkElements}
                    underlayHref={underlayHref}
                    className="absolute inset-0 z-[2] h-full w-full"
                />
                {textOverlay ? (
                    <svg viewBox="0 0 556 312" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 z-[4] h-full w-full overflow-visible">
                        <foreignObject
                            x={textOverlay.x}
                            y={Math.max(0, textOverlay.y - textFontSize)}
                            width={Math.min(220, Math.max(48, sketch.paper.width - textOverlay.x))}
                            height={textFontSize + 10}
                            style={{ overflow: "visible", pointerEvents: "auto" }}
                        >
                            <input
                                key={textOverlay.seq}
                                ref={textInputRef}
                                value={textOverlay.value}
                                autoFocus
                                data-canvas-shortcuts-ignore
                                className="pointer-events-auto block h-full w-full select-text border border-dashed bg-transparent px-0.5 font-semibold outline-none"
                                style={{
                                    fontFamily: SKETCH_FONT_FAMILY,
                                    fontSize: textFontSize,
                                    lineHeight: `${textFontSize}px`,
                                    color: SKETCH_COLOR_HEX[textOverlay.color],
                                    borderColor: SKETCH_COLOR_HEX.accent,
                                    background: "transparent",
                                }}
                                aria-label="Sketch text label"
                                onChange={(event) => updateTextValue(event.currentTarget.value)}
                                onBlur={submitText}
                                onKeyDown={(event) => {
                                    event.stopPropagation();
                                    if (event.nativeEvent.isComposing) return;
                                    if (event.key === "Enter") {
                                        event.preventDefault();
                                        submitText();
                                    } else if (event.key === "Escape") {
                                        event.preventDefault();
                                        cancelText();
                                    }
                                }}
                                onMouseDown={stopPropagation}
                                onPointerDown={stopPropagation}
                                onWheel={stopPropagation}
                            />
                        </foreignObject>
                    </svg>
                ) : null}
                {showEmpty ? (
                    <>
                        <div className="pointer-events-none absolute inset-0 z-[1] flex flex-col items-center justify-center gap-[5px] px-6 pb-5 text-center">
                            <PencilLine aria-hidden="true" size={26} strokeWidth={1.6} style={{ color: "#8a8479", marginBottom: 5 }} />
                            <p className="text-[13px] font-semibold" style={{ color: "#57534e" }}>Start sketching</p>
                            <p className="text-[11.5px] leading-[1.5]" style={{ color: "#78716c" }}>Pick a tool above, or draw with a pen, touch, or mouse.</p>
                        </div>
                        <p className="pointer-events-none absolute bottom-3 left-3.5 z-[1] m-0 inline-flex items-center gap-[5px] text-[10.5px] leading-[1.4] whitespace-nowrap" style={{ color: "#8a8479" }}>
                            <Hand aria-hidden="true" size={13} strokeWidth={1.9} />
                            Pen takes priority · palm touches ignored while pen is active
                        </p>
                        <p className="pointer-events-none absolute bottom-3 right-3.5 z-[1] m-0 hidden text-[10.5px] leading-[1.4] whitespace-nowrap @min-[480px]:block" style={{ color: "#8a8479" }}>
                            Space + drag pans · Ctrl + scroll zooms
                        </p>
                    </>
                ) : null}
                {underlay ? (
                    <SketchUnderlayBar
                        theme={theme}
                        underlay={underlay}
                        opacityPercent={opacityPercent}
                        onVisibility={handleVisibility}
                        onOpacityChange={handleOpacityChange}
                        onOpacityCommit={handleOpacityCommit}
                        onNudge={handleNudge}
                        onScale={handleScale}
                        onFit={handleFit}
                        onLock={handleLock}
                    />
                ) : null}
            </div>
            <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
                onClick={stopPropagation}
                onChange={handleFileChange}
            />
            <CanvasDialog
                title="Export sketch"
                open={exportOpen}
                onClose={closeExportDialog}
                description="PNG exports at 2× with the paper background and visible reference image. SVG stays vector."
            >
                <div className="mt-5 flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" className="h-8" data-cancel onClick={closeExportDialog}>Cancel</Button>
                    <Button type="button" className="h-8" disabled={exporting !== null} aria-busy={exporting === "png"} onClick={() => { void runExport("png"); }}>
                        {exporting === "png" ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : null}
                        Export PNG
                    </Button>
                    <Button type="button" className="h-8" disabled={exporting !== null} aria-busy={exporting === "svg"} onClick={() => { void runExport("svg"); }}>
                        {exporting === "svg" ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : null}
                        Export SVG
                    </Button>
                </div>
            </CanvasDialog>
        </div>
    );
}
