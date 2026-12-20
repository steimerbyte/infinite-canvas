import type { CSSProperties, ReactNode } from "react";
import { ArrowUpRight, Circle, Download, Eraser, Image as ImageIcon, LoaderCircle, Pen, Redo2, Square, Trash2, Type, Undo2 } from "lucide-react";
import { SKETCH_COLOR_HEX, type SketchColor, type SketchSize, type SketchTool } from "@infinite-canvas/shared/canvas/sketch/schema";
import type { CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";

const buttonClass = "fd-focus-visible inline-flex h-7 shrink-0 items-center justify-center rounded-none bg-transparent p-0 transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-(--sketch-node-text) disabled:pointer-events-none disabled:opacity-30 motion-reduce:transition-none";

const stopPropagation = (event: { stopPropagation(): void }) => event.stopPropagation();

const STROKE_OPTIONS: readonly { size: SketchSize; label: string; dab: number }[] = [
    { size: "thin", label: "Thin stroke", dab: 4 },
    { size: "medium", label: "Medium stroke", dab: 7 },
    { size: "thick", label: "Thick stroke", dab: 10 },
];

const COLOR_OPTIONS: readonly { color: SketchColor; label: string }[] = [
    { color: "ink", label: "Black ink" },
    { color: "gray", label: "Gray ink" },
    { color: "white", label: "White ink" },
    { color: "accent", label: "Accent ink" },
];

export type SketchToolbarProps = {
    theme: WorkbenchCanvasTheme;
    tool: SketchTool;
    color: SketchColor;
    size: SketchSize;
    hasUnderlay: boolean;
    canUndo: boolean;
    canRedo: boolean;
    canClear: boolean;
    canExport: boolean;
    exporting?: boolean;
    onTool: (tool: SketchTool) => void;
    onColor: (color: SketchColor) => void;
    onSize: (size: SketchSize) => void;
    onUndo: () => void;
    onRedo: () => void;
    onClear: () => void;
    onReference: () => void;
    onExport: () => void;
};

function ToolbarButton({ theme, label, title, pressed, disabled, widthClass = "w-7", onClick, children }: {
    theme: WorkbenchCanvasTheme;
    label: string;
    title?: string;
    pressed?: boolean;
    disabled?: boolean;
    widthClass?: string;
    onClick: () => void;
    children: ReactNode;
}) {
    const active = pressed === true;
    return (
        <button
            type="button"
            aria-label={label}
            title={title ?? label}
            aria-pressed={pressed}
            disabled={disabled}
            className={`${buttonClass} ${widthClass}`}
            style={active ? { background: theme.toolbar.activeBg, color: theme.toolbar.activeText } : { color: theme.toolbar.item }}
            onClick={(event) => { event.stopPropagation(); onClick(); }}
        >
            {children}
        </button>
    );
}

function SwatchButton({ theme, color, label, pressed, onClick }: {
    theme: WorkbenchCanvasTheme;
    color: SketchColor;
    label: string;
    pressed: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={pressed}
            className={`${buttonClass} relative w-[22px]`}
            style={{ color: theme.toolbar.item }}
            onClick={(event) => { event.stopPropagation(); onClick(); }}
        >
            <span
                className="block size-[13px] rounded-none"
                style={{ background: SKETCH_COLOR_HEX[color], boxShadow: color === "white" ? "inset 0 0 0 1px var(--fd-border-strong)" : undefined }}
            />
            {pressed ? <span aria-hidden="true" className="pointer-events-none absolute inset-[3px] rounded-none" style={{ boxShadow: `inset 0 0 0 1px ${theme.node.text}` }} /> : null}
        </button>
    );
}

function ToolbarSeparator({ theme }: { theme: WorkbenchCanvasTheme }) {
    return <span aria-hidden="true" className="mx-1 h-[18px] w-px shrink-0" style={{ background: theme.node.stroke }} />;
}

function ToolGroup({ label, children }: { label: string; children: ReactNode }) {
    return <div role="group" aria-label={label} className="inline-flex shrink-0 items-center gap-0.5">{children}</div>;
}

export function SketchToolbar({
    theme, tool, color, size, hasUnderlay, canUndo, canRedo, canClear, canExport, exporting = false,
    onTool, onColor, onSize, onUndo, onRedo, onClear, onReference, onExport,
}: SketchToolbarProps) {
    const rootStyle = { background: theme.node.panel, borderBottom: `1px solid ${theme.node.stroke}`, "--sketch-node-text": theme.node.text } as CSSProperties;
    const arrowActive = tool === "arrow" || tool === "line";
    return (
        <div
            role="toolbar"
            aria-label="Sketch tools"
            data-canvas-no-zoom
            className="flex h-11 shrink-0 items-center overflow-x-auto px-[7px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={rootStyle}
            onMouseDown={stopPropagation}
            onPointerDown={stopPropagation}
            onWheel={stopPropagation}
        >
            <ToolGroup label="Draw">
                <ToolbarButton theme={theme} label="Pen" pressed={tool === "pen"} onClick={() => onTool("pen")}><Pen size={15} /></ToolbarButton>
                <ToolbarButton theme={theme} label="Eraser" pressed={tool === "eraser"} onClick={() => onTool("eraser")}><Eraser size={15} /></ToolbarButton>
            </ToolGroup>
            <ToolbarSeparator theme={theme} />
            <ToolGroup label="Shapes and text">
                <ToolbarButton theme={theme} label="Rectangle" pressed={tool === "rect"} onClick={() => onTool("rect")}><Square size={15} /></ToolbarButton>
                <ToolbarButton theme={theme} label="Ellipse" pressed={tool === "ellipse"} onClick={() => onTool("ellipse")}><Circle size={15} /></ToolbarButton>
                <ToolbarButton theme={theme} label="Line or arrow" title="Line / arrow · Shift: line" pressed={arrowActive} onClick={() => onTool("arrow")}><ArrowUpRight size={15} /></ToolbarButton>
                <ToolbarButton theme={theme} label="Text label" pressed={tool === "text"} onClick={() => onTool("text")}><Type size={15} /></ToolbarButton>
            </ToolGroup>
            <ToolbarSeparator theme={theme} />
            <ToolGroup label="Stroke width">
                {STROKE_OPTIONS.map((option) => (
                    <ToolbarButton key={option.size} theme={theme} label={option.label} pressed={size === option.size} widthClass="w-6" onClick={() => onSize(option.size)}>
                        <span className="block rounded-none bg-current" style={{ width: option.dab, height: option.dab }} />
                    </ToolbarButton>
                ))}
            </ToolGroup>
            <ToolbarSeparator theme={theme} />
            <ToolGroup label="Ink color">
                {COLOR_OPTIONS.map((option) => (
                    <SwatchButton key={option.color} theme={theme} color={option.color} label={option.label} pressed={color === option.color} onClick={() => onColor(option.color)} />
                ))}
            </ToolGroup>
            <ToolbarSeparator theme={theme} />
            <ToolGroup label="History">
                <ToolbarButton theme={theme} label="Undo" disabled={!canUndo} onClick={onUndo}><Undo2 size={15} /></ToolbarButton>
                <ToolbarButton theme={theme} label="Redo" disabled={!canRedo} onClick={onRedo}><Redo2 size={15} /></ToolbarButton>
                <ToolbarButton theme={theme} label="Clear drawing" disabled={!canClear} onClick={onClear}><Trash2 size={15} /></ToolbarButton>
            </ToolGroup>
            <ToolbarSeparator theme={theme} />
            <ToolGroup label="Reference and export">
                <ToolbarButton theme={theme} label="Reference image" pressed={hasUnderlay} onClick={onReference}><ImageIcon size={15} /></ToolbarButton>
                <ToolbarButton theme={theme} label="Export PNG or SVG" disabled={!canExport || exporting} onClick={onExport}>
                    {exporting ? <LoaderCircle className="animate-spin motion-reduce:animate-none" size={15} /> : <Download size={15} />}
                </ToolbarButton>
            </ToolGroup>
        </div>
    );
}
