import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from "react";
import { Slider } from "radix-ui";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

import { type CanvasTheme } from "@workbench/lib/canvas-theme";
import { normalizeGenerationOptions, visibleOptions } from "@workbench/lib/generation-options";
import { clampVideoSeconds, computeVideoSize, inferVideoRatio, parseAspectRatio, parseVideoResolution, readVideoDimensions, VIDEO_SECONDS_MAX, VIDEO_SECONDS_MIN, videoRatioOptions } from "@workbench/lib/media-size";
import { ArrowLeftRight } from "lucide-react";
import { type AiConfig } from "@workbench/stores/use-config-store";

const videoModeOptions = [
    { value: "frames", label: "Start/end frame mode" },
    { value: "reference", label: "Omni-reference mode" },
];
const resolutionOptions = [
    { value: "480", label: "480p" },
    { value: "720", label: "720p" },
    { value: "1080", label: "1080p" },
];

export const videoResolutionOptions = resolutionOptions.map((item) => ({ value: item.value, label: item.label }));
export const videoSizeOptions = videoRatioOptions.map((item) => ({ value: item.value, label: item.value === "auto" ? "Auto" : item.value }));
export const videoSecondsRange = { min: VIDEO_SECONDS_MIN, max: VIDEO_SECONDS_MAX };

type VideoSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: "vquality" | "videoSize" | "videoSeconds" | "videoGenerateAudio" | "videoWatermark" | "videoMode", value: string) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
};

export function VideoSettingsPanel({ config, onConfigChange, theme, showTitle = true, className = "w-[320px] space-y-4 px-1 py-0.5" }: VideoSettingsPanelProps) {
    const seconds = Number(clampVideoSeconds(config.videoSeconds || "6"));
    const videoMode = normalizeVideoModeValue(config.videoMode);
    const resolution = parseVideoResolution(config.vquality);
    const selectedRatio = inferVideoRatio(config.videoSize || "auto");
    const dimensions = readVideoDimensions(config.videoSize || "auto", resolution, selectedRatio);
    const options = normalizeGenerationOptions(config.generationOptions);
    const resolutionList = visibleOptions(options.videoResolution.filter((option) => option.enabled), resolution);
    const ratioEntries = options.videoRatio.map((option) => ({ ...option, ...(parseAspectRatio(option.value) ?? { width: 0, height: 0 }) }));
    const ratioList = visibleOptions(ratioEntries.filter((option) => option.enabled), selectedRatio)
        .map((option) => ({ ...option, ...(parseAspectRatio(option.value) ?? { width: 0, height: 0 }) }));
    const applySize = (nextResolution: string, ratio: string) => {
        onConfigChange("vquality", nextResolution);
        onConfigChange("videoSize", computeVideoSize(nextResolution, ratio));
    };
    const selectResolution = (nextResolution: string) => {
        if (selectedRatio === "auto") onConfigChange("vquality", nextResolution);
        else applySize(nextResolution, selectedRatio);
    };

    return (
        <div className={className} style={{ color: theme.node.text }} onMouseDown={(event) => event.stopPropagation()}>
            {showTitle ? <div className="fd-display text-lg">Video settings</div> : null}
            <SettingGroup title="Resolution">
                <div className="grid grid-cols-4 gap-2.5">
                    {resolutionList.map((item) => (
                        <OptionPill key={item.value} selected={resolution === item.value} onClick={() => selectResolution(item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                    <ResolutionInput value={resolution} onChange={selectResolution} />
                </div>
            </SettingGroup>
            <SettingGroup title="Dimensions">
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                    <DimensionInput prefix="W" value={dimensions.width} disabled={selectedRatio === "auto"} onChange={(value) => updateDimension("width", value, dimensions, onConfigChange)} />
                    <ArrowLeftRight className="size-4 text-faint" aria-hidden="true" />
                    <DimensionInput prefix="H" value={dimensions.height} disabled={selectedRatio === "auto"} onChange={(value) => updateDimension("height", value, dimensions, onConfigChange)} />
                </div>
            </SettingGroup>
            <SettingGroup title="Aspect ratio">
                <div className="grid grid-cols-4 gap-2.5">
                    {ratioList.map((item) => (
                        <button
                            key={item.value}
                            type="button"
                            className={cn(
                                "flex h-[72px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-none border bg-transparent text-sm transition-colors duration-200 ease-[var(--ease-default)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                                selectedRatio === item.value ? "border-foreground bg-surface-2 text-foreground" : "border-border text-foreground hover:border-border-strong hover:bg-(--fd-hover)",
                            )}
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={() => applySize(resolution, item.value)}
                        >
                            <SizePreview width={item.width} height={item.height} />
                            <span>{item.value === "auto" ? "Auto" : item.value}</span>
                        </button>
                    ))}
                </div>
            </SettingGroup>
            <SettingGroup title="Duration">
                <div className="flex items-center gap-3" onMouseDown={(event) => event.stopPropagation()}>
                    <DurationSlider seconds={seconds} onChange={(value) => onConfigChange("videoSeconds", String(value))} />
                    <SecondsInput value={seconds} onCommit={(value) => onConfigChange("videoSeconds", String(value))} />
                    <span className="shrink-0 text-sm text-muted-foreground">s</span>
                </div>
            </SettingGroup>
            <SettingGroup title="Mode">
                <div className="grid grid-cols-2 gap-2.5">
                    {videoModeOptions.map((item) => (
                        <OptionPill key={item.value} selected={videoMode === item.value} onClick={() => onConfigChange("videoMode", item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </div>
            </SettingGroup>
        </div>
    );
}

export function videoResolutionLabel(value: string) {
    return `${parseVideoResolution(value)}p`;
}

export function videoSizeLabel(value: string) {
    const ratio = inferVideoRatio(value);
    return ratio === "auto" ? "Adaptive" : ratio;
}

export function videoSecondsLabel(value: string) {
    if (String(value).trim() === "-1") return "Smart";
    return `${value || "6"}s`;
}

export function videoModeLabel(value: string) {
    return ({ "frames": "Start/end frame mode", "reference": "Omni-reference mode" } as Record<string, string>)[normalizeVideoModeValue(value)];
}

export function normalizeVideoModeValue(value: string | undefined) {
    return value === "reference" ? "reference" : "frames";
}

export function normalizeVideoSizeValue(value: string, resolution = "720") {
    if (value === "auto") return "auto";
    if (/^\d+x\d+$/.test(value || "")) return value;
    const ratio = inferVideoRatio(value);
    return ratio === "auto" ? "auto" : computeVideoSize(resolution, ratio);
}

export function normalizeVideoResolutionValue(value: string) {
    return parseVideoResolution(value);
}

function updateDimension(key: "width" | "height", value: number | null, dimensions: { width: number; height: number }, onConfigChange: VideoSettingsPanelProps["onConfigChange"]) {
    const next = Math.max(1, Math.floor(value || dimensions[key] || 720));
    onConfigChange("videoSize", `${key === "width" ? next : dimensions.width}x${key === "height" ? next : dimensions.height}`);
}

function OptionPill({ selected, disabled = false, onClick, children }: { selected: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button type="button" disabled={disabled} className={cn(
            "h-9 cursor-pointer whitespace-nowrap rounded-none border px-2 text-sm transition-[background-color,border-color,color] duration-200 ease-[var(--ease-default)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-40",
            selected ? "border-foreground bg-surface-2 text-foreground" : "border-border bg-transparent text-foreground hover:border-border-strong hover:bg-(--fd-hover)",
        )} onMouseDown={(event) => event.stopPropagation()} onClick={onClick}>
            {children}
        </button>
    );
}

function SettingGroup({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="space-y-2.5">
            <div className="fd-micro text-label">
                {title}
            </div>
            {children}
        </div>
    );
}

function ResolutionInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    return (
        <label className="fd-well flex h-9 overflow-hidden rounded-none border border-border-strong text-sm transition-colors duration-200 ease-[var(--ease-default)] focus-within:border-ring">
            <input type="number" min={1} className="min-w-0 flex-1 bg-transparent px-3 text-center outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" value={value} onChange={(event) => onChange(event.target.value)} onMouseDown={(event) => event.stopPropagation()} />
            <span className="fd-micro grid w-7 place-items-center pr-1 text-label">
                p
            </span>
        </label>
    );
}

function DurationSlider({ seconds, onChange }: { seconds: number; onChange: (value: number) => void }) {
    const [tipOpen, setTipOpen] = useState(false);
    const [tipInteraction, setTipInteraction] = useState<"keyboard" | "drag" | null>(null);
    const drag = useRef<{ pointerId: number; seconds: number; x: number } | null>(null);
    const span = VIDEO_SECONDS_MAX - VIDEO_SECONDS_MIN;
    // MouseEvent uses integer page coordinates while touch uses actual touch point coordinates.
    const pointerX = (event: PointerEvent) => event.pointerType === "mouse" ? Math.floor(event.pageX) : event.pageX;

    function moveThumb(event: PointerEvent<HTMLSpanElement>) {
        const start = drag.current;
        if (!start || event.pointerId !== start.pointerId) return;
        event.preventDefault();
        const delta = (pointerX(event) - start.x) / event.currentTarget.getBoundingClientRect().width * span;
        const value = Math.max(VIDEO_SECONDS_MIN, Math.min(VIDEO_SECONDS_MAX, start.seconds + delta));
        // On ties, keep the original slider's rounding priority: endpoints, pressed value, nearest whole second.
        const next = [VIDEO_SECONDS_MIN, VIDEO_SECONDS_MAX, start.seconds, Math.round(value)].reduce((best, candidate) =>
            Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best);
        if (next !== seconds) onChange(next);
    }

    function handleKey(event: KeyboardEvent<HTMLSpanElement>) {
        let delta: number;
        switch (event.key) {
            case "Home": case "End": setTipInteraction("keyboard"); return;
            case "PageUp": delta = 2; break;
            case "PageDown": delta = -2; break;
            case "ArrowUp": case "ArrowRight": delta = 1; break;
            case "ArrowDown": case "ArrowLeft": delta = -1; break;
            default: return;
        }
        setTipInteraction("keyboard");
        if (event.key.startsWith("Arrow") && !event.shiftKey) return;
        // Page keys move two seconds and Shift+arrow keys one second; plain arrow keys and endpoints are still handled by Radix.
        event.preventDefault();
        const next = Number(clampVideoSeconds(String(seconds + delta)));
        if (next !== seconds) onChange(next);
    }

    return <TooltipProvider>
        <Slider.Root className="group relative mx-[5px] my-[11px] flex h-3 min-w-0 flex-1 touch-none items-center py-1 select-none"
            min={VIDEO_SECONDS_MIN} max={VIDEO_SECONDS_MAX} step={1} value={[seconds]} onValueChange={([value]) => onChange(value)}
            onKeyDown={handleKey} onPointerMove={moveThumb}
            onPointerDown={(event) => { if (event.button === 0) setTipInteraction("drag"); else event.preventDefault(); }}
            onLostPointerCapture={() => { drag.current = null; setTipInteraction(null); }}>
            <Slider.Track className="relative h-1 w-full rounded-none bg-border">
                <Slider.Range className="absolute h-full rounded-none bg-highlight transition-colors duration-200 ease-[var(--ease-default)] group-hover:bg-(--fd-highlight-strong)" />
            </Slider.Track>
            <Tooltip open={tipOpen || tipInteraction !== null} onOpenChange={setTipOpen}>
                <TooltipTrigger asChild>
                    <Slider.Thumb aria-label="Video duration" aria-valuetext={`${seconds} seconds`}
                        style={{ translate: `${(seconds - VIDEO_SECONDS_MIN) / span * 100 - 50}%` }}
                        onPointerDown={(event) => { if (event.button === 0) drag.current = { pointerId: event.pointerId, seconds, x: pointerX(event) }; }}
                        onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setTipInteraction("keyboard"); }} onBlur={() => setTipInteraction(null)}
                        className="relative block size-2.5 cursor-pointer rounded-none border border-foreground bg-surface outline-none before:absolute before:-inset-1 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background" />
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6} onEscapeKeyDown={() => setTipInteraction(null)}
                    className="pointer-events-none z-[1300] px-2 py-1.5 text-sm leading-5">{seconds}</TooltipContent>
            </Tooltip>
        </Slider.Root>
    </TooltipProvider>;
}

function SecondsInput({ value, onCommit }: { value: number; onCommit: (value: number) => void }) {
    const commit = (input: HTMLInputElement) => {
        const next = Number(clampVideoSeconds(input.value));
        input.value = String(next);
        onCommit(next);
    };

    return (
        <label className="fd-well flex h-9 w-[68px] shrink-0 overflow-hidden rounded-none border border-border-strong text-sm transition-colors duration-200 ease-[var(--ease-default)] focus-within:border-ring">
            <input
                type="number"
                min={VIDEO_SECONDS_MIN}
                max={VIDEO_SECONDS_MAX}
                className="min-w-0 flex-1 bg-transparent px-2 text-center outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                defaultValue={value}
                key={value}
                onBlur={(event) => commit(event.currentTarget)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                }}
                onMouseDown={(event) => event.stopPropagation()}
            />
        </label>
    );
}

function DimensionInput({ prefix, value, disabled, onChange }: { prefix: string; value: number; disabled: boolean; onChange: (value: number | null) => void }) {
    return (
        <label className={cn("fd-well flex h-9 overflow-hidden rounded-none border border-border-strong text-sm transition-colors duration-200 ease-[var(--ease-default)] focus-within:border-ring", disabled && "opacity-55")}>
            <span className="fd-micro grid w-9 place-items-center text-label">
                {prefix}
            </span>
            <input type="number" min={1} disabled={disabled} className="min-w-0 flex-1 bg-transparent px-2 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" value={value || ""} onChange={(event) => onChange(Number(event.target.value) || null)} onMouseDown={(event) => event.stopPropagation()} />
        </label>
    );
}

function SizePreview({ width, height }: { width: number; height: number }) {
    if (!width || !height) return null;
    const longSide = Math.max(width, height);
    const previewWidth = Math.max(10, Math.round((width / longSide) * 26));
    const previewHeight = Math.max(10, Math.round((height / longSide) * 26));
    return <span className="border-2 border-current" style={{ width: previewWidth, height: previewHeight }} />;
}
