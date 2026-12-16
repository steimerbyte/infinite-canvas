import { generationLevelLabels } from "@workbench/constant/labels";
import { type ReactNode, useState } from "react";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";

import { type CanvasTheme } from "@workbench/lib/canvas-theme";
import { declaredScriptOptions, resolveCallScript, resolveScriptOptionValues, scriptOptionValue } from "@workbench/lib/call-script-options";
import { normalizeGenerationOptions, visibleOptions } from "@workbench/lib/generation-options";
import { computeMediaSize, inferMediaRatio, inferMediaScale, mediaRatioOptions, mediaScaleOptions, parseAspectRatio, readMediaDimensions } from "@workbench/lib/media-size";
import { ArrowLeftRight } from "lucide-react";
import { listCallScripts, useCallScriptStore } from "@workbench/stores/use-call-script-store";
import { useConfigStore, type AiConfig } from "@workbench/stores/use-config-store";
import type { CallScriptOption, CallScriptOptionValue } from "@infinite-canvas/shared/models";

export const imageQualityOptions = [
    { value: "auto", label: "Auto" },
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
    { value: "xhigh", label: "Very high" },
    { value: "max", label: "Max" },
];
const DIMENSION_STEP = 16;

export const imageAspectOptions = mediaRatioOptions.map((item) => ({ value: item.value, label: item.value === "auto" ? "Auto" : item.value }));
export const imageScaleOptions = mediaScaleOptions.map((value) => ({ value, label: value === "auto" ? "Auto" : value }));

type ImageSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: "quality" | "size" | "count" | "background", value: string) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
    /** Keep only quality, resolution, and transparent background when the aspect ratio is fixed. */
    fixedRatio?: string;
};

export function ImageSettingsPanel({ config, onConfigChange, theme, showTitle = true, fixedRatio, className = "w-[320px] space-y-4 rounded-2xl px-1 py-0.5" }: ImageSettingsPanelProps) {
    const [snapDimensionToStep, setSnapDimensionToStep] = useState(true);
    const quality = config.quality || "auto";
    const count = Math.max(1, Math.floor(Math.abs(Number(config.count)) || 1));
    const activeSize = config.size || "auto";
    const transparentBackground = config.background === "transparent";
    const selectedScale = inferMediaScale(activeSize);
    const selectedRatio = inferMediaRatio(activeSize);
    const dimensions = readMediaDimensions(activeSize, selectedScale, selectedRatio);
    const options = normalizeGenerationOptions(config.generationOptions);
    const qualityList = visibleOptions(options.quality.filter((option) => option.enabled), quality);
    const scaleList = visibleOptions(options.imageScale.filter((option) => option.enabled), selectedScale);
    const ratioEntries = options.imageRatio.map((option) => ({ ...option, ...(parseAspectRatio(option.value) ?? { width: 0, height: 0 }) }));
    const ratioList = visibleOptions(ratioEntries.filter((option) => option.enabled), selectedRatio)
        .map((option) => ({ ...option, ...(parseAspectRatio(option.value) ?? { width: 0, height: 0 }) }));
    const countList = visibleOptions(options.imageCount.filter((option) => option.enabled), String(count))
        .map((option) => option.label === option.value ? { ...option, label: `${option.value} ${option.value === "1" ? "image" : "images"}` } : option)
        .sort((a, b) => Number(a.value) - Number(b.value));
    const applySize = (scale: string, ratio: string) => onConfigChange("size", computeMediaSize(scale, ratio));
    const selectScale = (scale: string) => applySize(scale, fixedRatio ?? (selectedRatio === "auto" ? "1:1" : selectedRatio));
    const selectRatio = (ratio: string) => applySize(selectedScale, ratio);
    const updateDimension = (key: "width" | "height", value: number | null) => {
        const next = Math.max(1, Math.floor(value || dimensions[key] || 1024));
        const width = key === "width" ? next : dimensions.width;
        const height = key === "height" ? next : dimensions.height;
        onConfigChange("size", `${alignDimension(width, snapDimensionToStep)}x${alignDimension(height, snapDimensionToStep)}`);
    };
    const updateConfig = useConfigStore((state) => state.updateConfig);
    // The script directory loads asynchronously, so read it through the store to re-render once the declarations arrive.
    const scripts = listCallScripts(useCallScriptStore((state) => state.scripts), useCallScriptStore((state) => state.removedBuiltinIds), useCallScriptStore((state) => state.pluginScripts));
    const script = resolveCallScript(config, config.model || config.imageModel, scripts);
    const declaredOptions = declaredScriptOptions(script);
    const scriptValues = resolveScriptOptionValues(declaredOptions, script ? config.scriptOptions?.[script.id] : undefined);
    const setScriptOption = (key: string, value: CallScriptOptionValue) => {
        if (!script) return;
        updateConfig("scriptOptions", { ...config.scriptOptions, [script.id]: { ...scriptValues, [key]: value } });
    };

    return (
        <div
            className={`@container ${className}`}
            style={{ color: theme.node.text }}
            onMouseDown={(event) => {
                event.stopPropagation();
                if (event.target instanceof HTMLInputElement) return;
                if (document.activeElement instanceof HTMLInputElement && event.currentTarget.contains(document.activeElement)) document.activeElement.blur();
            }}
        >
            {showTitle ? <div className="text-lg font-semibold">Image settings</div> : null}
            {declaredOptions.length ? declaredOptions.map((option) => (
                <ScriptOptionField key={option.key} option={option} value={scriptValues[option.key]} theme={theme} onChange={(value) => setScriptOption(option.key, value)} />
            )) : <>
            <div className="space-y-2.5">
                <SettingTitle color={theme.node.muted}>Quality</SettingTitle>
                <div className="grid grid-cols-3 gap-2.5 @min-[22rem]:grid-cols-6">
                    {qualityList.map((item) => (
                        <OptionPill key={item.value} selected={quality === item.value} theme={theme} onClick={() => onConfigChange("quality", item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </div>
            </div>
            {fixedRatio ? null : <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                        <SettingTitle color={theme.node.muted}>Dimensions</SettingTitle>
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-medium" style={{ color: theme.node.muted }}>
                                Align to multiples of 16
                            </span>
                            <span title="Automatically round up to a multiple of 16 after input" onMouseDown={(event) => event.stopPropagation()}>
                                <ParameterSwitch label="Align to multiples of 16" checked={snapDimensionToStep} onChange={setSnapDimensionToStep} />
                            </span>
                        </div>
                    </div>
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                        <DimensionInput prefix="W" value={dimensions.width} disabled={selectedRatio === "auto"} theme={theme} alignToStep={snapDimensionToStep} onChange={(value) => updateDimension("width", value)} />
                        <ArrowLeftRight className="size-4 opacity-45" aria-hidden="true" />
                        <DimensionInput prefix="H" value={dimensions.height} disabled={selectedRatio === "auto"} theme={theme} alignToStep={snapDimensionToStep} onChange={(value) => updateDimension("height", value)} />
                    </div>
                </div>}
            <div className="space-y-2.5">
                <SettingTitle color={theme.node.muted}>Resolution</SettingTitle>
                <div className="grid grid-cols-4 gap-2.5">
                    {scaleList.map((item) => (
                        <OptionPill key={item.value} selected={selectedScale === item.value} theme={theme} onClick={() => selectScale(item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </div>
            </div>
            {fixedRatio ? null : <div className="space-y-2.5">
                    <SettingTitle color={theme.node.muted}>Aspect ratio</SettingTitle>
                    <div className="grid grid-cols-4 gap-2.5 @min-[22rem]:grid-cols-5">
                        {ratioList.map((item) => (
                            <button
                                key={item.value}
                                type="button"
                                className="flex h-[72px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border bg-transparent text-sm transition hover:opacity-80"
                                style={{ borderColor: selectedRatio === item.value ? theme.node.text : theme.node.stroke, background: "transparent", color: theme.node.text }}
                                onMouseDown={(event) => event.stopPropagation()}
                                onClick={() => selectRatio(item.value)}
                            >
                                <AspectIcon width={item.width} height={item.height} color={theme.node.text} />
                                <span>{item.value === "auto" ? "Auto" : item.value}</span>
                            </button>
                        ))}
                    </div>
                </div>}
            <div className="flex items-center gap-3">
                <div className="shrink-0"><SettingTitle color={theme.node.muted}>Transparent background</SettingTitle></div>
                <span className="min-w-0 flex-1 text-xs @min-[22rem]:truncate" style={{ color: theme.node.muted, opacity: 0.75 }}>
                    Generates images with a transparent background (only available on some models)
                </span>
                <span className="shrink-0" onMouseDown={(event) => event.stopPropagation()}>
                    <ParameterSwitch label="Transparent background" checked={transparentBackground} onChange={(checked) => onConfigChange("background", checked ? "transparent" : "")} />
                </span>
            </div>
            </>}
            {fixedRatio ? null : <div className="space-y-2.5">
                    <SettingTitle color={theme.node.muted}>Image count</SettingTitle>
                    <div className="grid grid-cols-4 gap-2.5 @min-[22rem]:grid-cols-6">
                        {countList.map((item) => (
                            <OptionPill key={item.value} selected={count === Number(item.value)} theme={theme} onClick={() => onConfigChange("count", item.value)}>
                                {item.label}
                            </OptionPill>
                        ))}
                    </div>
                </div>}
        </div>
    );
}

function ParameterSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
    return <Switch size="sm" className="image-parameter-switch" aria-label={label} checked={checked} onCheckedChange={onChange}
        onKeyDown={(event) => {
            if (event.key === "ArrowLeft" && checked) onChange(false);
            if (event.key === "ArrowRight" && !checked) onChange(true);
        }} />;
}

export function imageQualityLabel(value: string) {
    return imageQualityOptions.some((item) => item.value === value) ? generationLevelLabels[value] : value;
}

export function imageSizeLabel(size: string) {
    const scale = inferMediaScale(size);
    const ratio = inferMediaRatio(size);
    if (ratio === "auto" || size === "auto") return "Auto";
    if (scale === "auto") return ratio;
    return `${scale} · ${ratio}`;
}

function OptionPill({ selected, theme, onClick, children }: { selected: boolean; theme: CanvasTheme; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            className="h-9 cursor-pointer whitespace-nowrap rounded-full border px-2 text-sm transition hover:opacity-80"
            style={{ background: "transparent", borderColor: selected ? theme.node.text : theme.node.stroke, color: theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={onClick}
        >
            {children}
        </button>
    );
}

function DimensionInput({ prefix, value, disabled, theme, alignToStep, onChange }: { prefix: string; value: number; disabled: boolean; theme: CanvasTheme; alignToStep: boolean; onChange: (value: number | null) => void }) {
    const commit = (input: HTMLInputElement) => {
        const next = alignDimension(Math.max(1, Math.floor(Number(input.value) || value || 1024)), alignToStep);
        input.value = String(next);
        onChange(next);
    };

    return (
        <label className="flex h-9 overflow-hidden rounded-xl text-sm" style={{ background: theme.node.fill, color: theme.node.text, opacity: disabled ? 0.55 : 1 }}>
            <span className="grid w-9 place-items-center" style={{ color: theme.node.muted }}>
                {prefix}
            </span>
            <input
                type="number"
                min={1}
                disabled={disabled}
                className="min-w-0 flex-1 bg-transparent px-2 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                defaultValue={value || ""}
                key={`${prefix}-${value}`}
                onBlur={(event) => commit(event.currentTarget)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                }}
                onMouseDown={(event) => event.stopPropagation()}
            />
        </label>
    );
}

function AspectIcon({ width, height, color }: { width: number; height: number; color: string }) {
    if (!width || !height) return null;
    const ratio = width / height;
    const boxWidth = ratio >= 1 ? 24 : Math.max(10, 24 * ratio);
    const boxHeight = ratio >= 1 ? Math.max(10, 24 / ratio) : 24;
    return (
        <span className="grid h-7 w-9 place-items-center">
            <span className="border-2" style={{ width: boxWidth, height: boxHeight, borderColor: color }} />
        </span>
    );
}

function SettingTitle({ children, color }: { children: string; color: string }) {
    return (
        <div className="text-xs font-medium" style={{ color }}>
            {children}
        </div>
    );
}

function alignDimension(value: number, enabled: boolean) {
    return enabled ? Math.ceil(value / DIMENSION_STEP) * DIMENSION_STEP : value;
}

/** One control for a parameter the selected model's call script declares. */
function ScriptOptionField({ option, value, theme, onChange }: { option: CallScriptOption; value: CallScriptOptionValue; theme: CanvasTheme; onChange: (value: CallScriptOptionValue) => void }) {
    if (option.type === "toggle") {
        return (
            <div className="flex items-center gap-3">
                <div className="shrink-0"><SettingTitle color={theme.node.muted}>{option.label}</SettingTitle></div>
                <span className="min-w-0 flex-1 text-xs @min-[22rem]:truncate" style={{ color: theme.node.muted, opacity: 0.75 }}>{option.help}</span>
                <span className="shrink-0" onMouseDown={(event) => event.stopPropagation()}>
                    <ParameterSwitch label={option.label} checked={value === true} onChange={onChange} />
                </span>
            </div>
        );
    }
    return (
        <div className="space-y-2.5">
            <SettingTitle color={theme.node.muted}>{option.label}</SettingTitle>
            {option.type === "select" ? (
                <div className="grid grid-cols-3 gap-2.5 @min-[22rem]:grid-cols-4">
                    {option.values.filter((item) => item && typeof item.value === "string").map((item) => (
                        <OptionPill key={item.value} selected={value === item.value} theme={theme} onClick={() => onChange(item.value)}>
                            {item.label || item.value}
                        </OptionPill>
                    ))}
                </div>
            ) : option.type === "number" ? (
                <ScriptNumberInput option={option} value={Number(value)} theme={theme} onChange={onChange} />
            ) : (
                <label className="flex h-9 overflow-hidden rounded-xl text-sm" style={{ background: theme.node.fill, color: theme.node.text }}>
                    <input
                        type="text"
                        className="min-w-0 flex-1 bg-transparent px-3 outline-none"
                        placeholder={option.placeholder}
                        value={String(value)}
                        onChange={(event) => onChange(event.target.value)}
                        onMouseDown={(event) => event.stopPropagation()}
                    />
                </label>
            )}
            {option.help ? <p className="text-xs leading-4" style={{ color: theme.node.muted, opacity: 0.75 }}>{option.help}</p> : null}
        </div>
    );
}

/** Numeric option; committed on blur so out-of-range input falls back to the declared default instead of fighting typing. */
function ScriptNumberInput({ option, value, theme, onChange }: { option: Extract<CallScriptOption, { type: "number" }>; value: number; theme: CanvasTheme; onChange: (value: number) => void }) {
    const commit = (input: HTMLInputElement) => {
        const next = Number(scriptOptionValue(option, input.value.trim() === "" ? undefined : Number(input.value)));
        input.value = String(next);
        onChange(next);
    };

    return (
        <label className="flex h-9 overflow-hidden rounded-xl text-sm" style={{ background: theme.node.fill, color: theme.node.text }}>
            <input
                type="number"
                min={option.min}
                max={option.max}
                step={option.step}
                className="min-w-0 flex-1 bg-transparent px-3 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                defaultValue={value}
                key={`${option.key}-${value}`}
                onBlur={(event) => commit(event.currentTarget)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                }}
                onMouseDown={(event) => event.stopPropagation()}
            />
        </label>
    );
}
