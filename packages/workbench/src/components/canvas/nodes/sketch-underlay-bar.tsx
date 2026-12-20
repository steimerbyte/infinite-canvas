import type { CSSProperties, ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Eye, Lock, LockOpen, Maximize2, Minus, Plus } from "lucide-react";
import type { SketchUnderlay } from "@infinite-canvas/shared/canvas/sketch/schema";
import { sketchUnderlayScalePercent, type SketchNudgeDirection, type SketchScaleDirection } from "@infinite-canvas/shared/canvas/sketch/underlay";
import type { CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";

const buttonClass = "fd-focus-visible inline-flex size-6 shrink-0 items-center justify-center rounded-none bg-transparent p-0 transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-(--sketch-node-text) disabled:pointer-events-none disabled:opacity-[0.32] motion-reduce:transition-none";

const stopPropagation = (event: { stopPropagation(): void }) => event.stopPropagation();

export type SketchUnderlayBarProps = {
    theme: WorkbenchCanvasTheme;
    underlay: SketchUnderlay;
    opacityPercent: number;
    onVisibility: () => void;
    onOpacityChange: (percent: number) => void;
    onOpacityCommit: (percent: number) => void;
    onNudge: (direction: SketchNudgeDirection) => void;
    onScale: (direction: SketchScaleDirection) => void;
    onFit: () => void;
    onLock: () => void;
};

function BarButton({ theme, label, title, pressed, disabled, onClick, children }: {
    theme: WorkbenchCanvasTheme;
    label: string;
    title?: string;
    pressed?: boolean;
    disabled?: boolean;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={title ?? label}
            aria-pressed={pressed}
            disabled={disabled}
            className={buttonClass}
            style={pressed ? { color: theme.node.text } : undefined}
            onClick={onClick}
        >
            {children}
        </button>
    );
}

function BarSeparator({ theme }: { theme: WorkbenchCanvasTheme }) {
    return <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0" style={{ background: theme.node.stroke }} />;
}

export function SketchUnderlayBar({
    theme, underlay, opacityPercent, onVisibility, onOpacityChange, onOpacityCommit, onNudge, onScale, onFit, onLock,
}: SketchUnderlayBarProps) {
    const percent = Math.round(Math.min(100, Math.max(0, opacityPercent)));
    const locked = underlay.locked;
    const visibilityLabel = underlay.visible ? "Hide reference image" : "Show reference image";
    const lockLabel = locked ? "Unlock reference position and scale" : "Lock reference position and scale";
    const rootStyle = {
        background: theme.node.panel,
        border: `1px solid ${theme.node.stroke}`,
        color: theme.node.muted,
        "--sketch-node-text": theme.node.text,
    } as CSSProperties;
    const rangeStyle = {
        "--ub-fill": `${percent}%`,
        "--ub-muted": theme.node.muted,
        "--ub-stroke": theme.node.stroke,
        "--ub-panel": theme.node.panel,
        "--ub-text": theme.node.text,
        accentColor: "var(--fd-highlight)",
    } as CSSProperties;
    const commitOpacity = (event: { currentTarget: HTMLInputElement }) => onOpacityCommit(Number(event.currentTarget.value));
    return (
        <div
            data-canvas-no-zoom
            role="group"
            aria-label="Reference image controls"
            className="absolute bottom-[10px] left-[10px] right-[10px] z-[3] flex h-[38px] items-center gap-[2px] overflow-x-auto rounded-none px-[6px] text-[11px] font-medium whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={rootStyle}
            onMouseDown={stopPropagation}
            onPointerDown={stopPropagation}
            onWheel={stopPropagation}
        >
            <BarButton theme={theme} label={visibilityLabel} pressed={underlay.visible} onClick={onVisibility}><Eye size={13} /></BarButton>
            <span className="fd-micro ml-0.5 mr-1" style={{ color: theme.node.text }}>Reference</span>
            <BarSeparator theme={theme} />
            <label className="inline-flex shrink-0 items-center gap-[5px]">
                <span>Opacity</span>
                <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={percent}
                    aria-label="Reference image opacity"
                    aria-valuetext={`${percent}%`}
                    className="h-4 w-[68px] cursor-pointer appearance-none bg-transparent [&::-moz-range-progress]:h-[3px] [&::-moz-range-progress]:rounded-none [&::-moz-range-progress]:bg-(--ub-muted) [&::-moz-range-thumb]:h-[11px] [&::-moz-range-thumb]:w-[11px] [&::-moz-range-thumb]:rounded-none [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-(--ub-panel) [&::-moz-range-thumb]:bg-(--ub-text) [&::-moz-range-track]:h-[3px] [&::-moz-range-track]:rounded-none [&::-moz-range-track]:bg-(--ub-stroke) [&::-webkit-slider-runnable-track]:h-[3px] [&::-webkit-slider-runnable-track]:rounded-none [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--ub-muted)_0_var(--ub-fill),var(--ub-stroke)_var(--ub-fill)_100%)] [&::-webkit-slider-thumb]:mt-[-4px] [&::-webkit-slider-thumb]:h-[11px] [&::-webkit-slider-thumb]:w-[11px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-none [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-(--ub-panel) [&::-webkit-slider-thumb]:bg-(--ub-text)"
                    style={rangeStyle}
                    onChange={(event) => onOpacityChange(Number(event.currentTarget.value))}
                    onPointerUp={commitOpacity}
                    onKeyUp={commitOpacity}
                    onBlur={commitOpacity}
                />
                <span className="fd-nums min-w-7 text-right" style={{ color: theme.node.text }}>{percent}%</span>
            </label>
            <BarSeparator theme={theme} />
            <div role="group" aria-label="Nudge reference position" className="inline-flex shrink-0 items-center gap-px">
                <BarButton theme={theme} label="Nudge reference left" disabled={locked} onClick={() => onNudge("left")}><ArrowLeft size={13} /></BarButton>
                <BarButton theme={theme} label="Nudge reference right" disabled={locked} onClick={() => onNudge("right")}><ArrowRight size={13} /></BarButton>
                <BarButton theme={theme} label="Nudge reference up" disabled={locked} onClick={() => onNudge("up")}><ArrowUp size={13} /></BarButton>
                <BarButton theme={theme} label="Nudge reference down" disabled={locked} onClick={() => onNudge("down")}><ArrowDown size={13} /></BarButton>
            </div>
            <BarSeparator theme={theme} />
            <div role="group" aria-label="Scale and fit reference" className="inline-flex shrink-0 items-center gap-px">
                <BarButton theme={theme} label="Scale reference down" disabled={locked} onClick={() => onScale("down")}><Minus size={13} /></BarButton>
                <span className="fd-nums min-w-7 text-right" style={{ color: theme.node.text }}>{sketchUnderlayScalePercent(underlay)}%</span>
                <BarButton theme={theme} label="Scale reference up" disabled={locked} onClick={() => onScale("up")}><Plus size={13} /></BarButton>
                <BarButton theme={theme} label="Fit reference to view" disabled={locked} onClick={onFit}><Maximize2 size={13} /></BarButton>
            </div>
            <span aria-hidden="true" className="flex-1" />
            <BarButton theme={theme} label={lockLabel} pressed={locked} onClick={onLock}>
                {locked ? <Lock size={13} /> : <LockOpen size={13} />}
            </BarButton>
        </div>
    );
}
