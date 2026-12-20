import { type ReactNode } from "react";

import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { normalizeAudioFormatValue, normalizeAudioSpeedValue, normalizeAudioVoiceValue } from "@workbench/lib/audio-generation";
import { normalizeGenerationOptions, visibleOptions } from "@workbench/lib/generation-options";
import { type CanvasTheme } from "@workbench/lib/canvas-theme";
import type { AiConfig } from "@workbench/stores/use-config-store";

type AudioSettingKey = "audioVoice" | "audioFormat" | "audioSpeed" | "audioInstructions";

type AudioSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: AudioSettingKey, value: string) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
};

export function AudioSettingsPanel({ config, onConfigChange, theme, showTitle = true, className = "w-[320px] space-y-4 px-1 py-0.5" }: AudioSettingsPanelProps) {
    const voice = normalizeAudioVoiceValue(config.audioVoice);
    const format = normalizeAudioFormatValue(config.audioFormat);
    const speed = normalizeAudioSpeedValue(config.audioSpeed);
    const options = normalizeGenerationOptions(config.generationOptions);
    const voiceList = visibleOptions(options.audioVoice.filter((option) => option.enabled), voice);
    const formatList = visibleOptions(options.audioFormat.filter((option) => option.enabled), format);
    const speedList = visibleOptions(options.audioSpeed.filter((option) => option.enabled), speed);

    return (
        <div className={className} style={{ color: theme.node.text }} onMouseDown={(event) => event.stopPropagation()}>
            {showTitle ? <div className="fd-display text-lg">Audio settings</div> : null}
            <SettingGroup title="Voice">
                <div className="grid grid-cols-3 gap-2.5">
                    {voiceList.map((item) => (
                        <OptionPill key={item.value} selected={voice === item.value} onClick={() => onConfigChange("audioVoice", item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </div>
            </SettingGroup>
            <SettingGroup title="Format">
                <div className="grid grid-cols-3 gap-2.5">
                    {formatList.map((item) => (
                        <OptionPill key={item.value} selected={format === item.value} onClick={() => onConfigChange("audioFormat", item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </div>
            </SettingGroup>
            <SettingGroup title="Speed">
                <div className="grid grid-cols-4 gap-2.5">
                    {speedList.map((item) => (
                        <OptionPill key={item.value} selected={speed === item.value} onClick={() => onConfigChange("audioSpeed", item.value)}>
                            {item.label}
                        </OptionPill>
                    ))}
                </div>
                <input
                    type="number"
                    min={0.25}
                    max={4}
                    step={0.05}
                    className="fd-well h-9 w-full rounded-none border border-border-strong bg-well px-3 text-center text-sm text-foreground outline-none transition-colors duration-200 ease-[var(--ease-default)] [appearance:textfield] focus:border-ring [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    value={config.audioSpeed || "1"}
                    onChange={(event) => onConfigChange("audioSpeed", event.target.value)}
                    onBlur={(event) => onConfigChange("audioSpeed", normalizeAudioSpeedValue(event.target.value))}
                    onMouseDown={(event) => event.stopPropagation()}
                />
            </SettingGroup>
            <SettingGroup title="Voice instructions">
                <textarea
                    value={config.audioInstructions || ""}
                    placeholder="e.g. natural, warm, suitable for narration."
                    className="thin-scrollbar fd-well h-20 w-full resize-none rounded-none border border-border-strong bg-well px-3 py-2 text-sm leading-5 text-foreground outline-none transition-colors duration-200 ease-[var(--ease-default)] placeholder:text-muted-foreground focus:border-ring"
                    onChange={(event) => onConfigChange("audioInstructions", event.target.value)}
                    onMouseDown={(event) => event.stopPropagation()}
                />
            </SettingGroup>
        </div>
    );
}

function OptionPill({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button type="button" className={cn(
            "h-9 cursor-pointer whitespace-nowrap rounded-none border px-2 text-sm transition-[background-color,border-color,color] duration-200 ease-[var(--ease-default)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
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
