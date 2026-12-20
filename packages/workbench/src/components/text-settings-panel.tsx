import { generationLevelLabels } from "@workbench/constant/labels";
import { type ReactNode } from "react";

import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { type CanvasTheme } from "@workbench/lib/canvas-theme";
import type { AiConfig } from "@workbench/stores/use-config-store";
import type { ReasoningEffort } from "@infinite-canvas/shared/model-execution";

const reasoningEffortOptions: ReasoningEffort[] = ["auto", "low", "medium", "high", "xhigh"];

type TextSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: "reasoningEffort", value: ReasoningEffort) => void;
    theme: CanvasTheme;
    className?: string;
};

export function TextSettingsPanel({ config, onConfigChange, theme, className = "space-y-4" }: TextSettingsPanelProps) {
    return (
        <div className={className} style={{ color: theme.node.text }} onMouseDown={(event) => event.stopPropagation()}>
            <div className="fd-display text-lg">Text settings</div>
            <div className="space-y-2.5">
                <div className="fd-micro text-label">
                    Reasoning effort
                </div>
                <div className="grid grid-cols-5 gap-2">
                    {reasoningEffortOptions.map((value) => (
                        <OptionPill key={value} selected={config.reasoningEffort === value} onClick={() => onConfigChange("reasoningEffort", value)}>
                            {generationLevelLabels[value]}
                        </OptionPill>
                    ))}
                </div>
            </div>
        </div>
    );
}

export function reasoningEffortLabel(value: ReasoningEffort) {
    return reasoningEffortOptions.includes(value) ? generationLevelLabels[value] : value;
}

function OptionPill({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            className={cn(
                "h-9 cursor-pointer whitespace-nowrap rounded-none border px-2 text-sm transition-[background-color,border-color,color] duration-200 ease-[var(--ease-default)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                selected ? "border-foreground bg-surface-2 text-foreground" : "border-border bg-transparent text-foreground hover:border-border-strong hover:bg-(--fd-hover)",
            )}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={onClick}
        >
            {children}
        </button>
    );
}
