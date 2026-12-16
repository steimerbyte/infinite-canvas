import { useState } from "react";
import { Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@infinite-canvas/plugin-sdk/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import type { AgentModelSettings, ReasoningEffort } from "@infinite-canvas/shared/model-execution";
import { reasoningEffortLabel } from "@workbench/components/text-settings-panel";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { findGroupModel, updateChannels, useConfigStore } from "@workbench/stores/use-config-store";

/** Context limit and auto-compaction settings for Agent mode, stored on the selected text model. */
export function CreateAgentSettings() {
    const config = useConfigStore((state) => state.config);
    const target = findGroupModel(config, config.textModel);
    const settings = target?.model?.agentSettings;
    const [draft, setDraft] = useState<string | null>(null);
    const update = (patch: Partial<AgentModelSettings>) => {
        const current = useConfigStore.getState().config;
        if (!target?.model || current.textModel !== config.textModel) return;
        const name = target.model.name;
        void updateChannels(current.channels.map((channel) => channel.id !== target.channel.id ? channel : {
            ...channel, groups: channel.groups.map((group) => group.id !== target.group.id ? group : {
                ...group, models: group.models.map((model) => model.name !== name ? model : { ...model, agentSettings: { ...model.agentSettings, ...patch } }),
            }),
        })).catch(() => toast.error("Model settings have not been saved. Check your connection and try again.", { ...workbenchMessageOptions.error, id: "create-agent-model-save" }));
    };
    const efforts: ReasoningEffort[] = target?.model?.scriptId === "gemini-text" ? ["auto", "low", "medium", "high"] : ["auto", "low", "medium", "high", "xhigh"];
    const commit = (input: HTMLInputElement) => {
        if (Number.isFinite(input.valueAsNumber)) {
            const next = Math.max(1, Math.round(input.valueAsNumber));
            if (next !== settings?.contextWindow) update({ contextWindow: next });
        }
        setDraft(null);
    };
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Agent settings" title="Context, reasoning effort, and auto-compaction" disabled={!target?.model}><Settings2 className="size-4" /></Button>
            </PopoverTrigger>
            <PopoverContent side="top" align="start" sideOffset={6} className="w-72 space-y-3 p-3">
                <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <label htmlFor="create-agent-context-window" className="text-sm">Context limit</label>
                        <div className="flex gap-1">
                            <Button type="button" variant="ghost" size="xs" onClick={() => update({ contextWindow: 200000 })}>200k</Button>
                            <Button type="button" variant="ghost" size="xs" onClick={() => update({ contextWindow: 1000000 })}>1m</Button>
                        </div>
                    </div>
                    <Input
                        id="create-agent-context-window"
                        type="number"
                        min={1}
                        step={1}
                        value={draft ?? settings?.contextWindow ?? ""}
                        placeholder="Not set; no auto-compaction"
                        onChange={(event) => {
                            const input = event.currentTarget;
                            setDraft(input.value);
                            if (!input.value && !input.validity.badInput) update({ contextWindow: undefined });
                            else if (input.valueAsNumber >= 1) update({ contextWindow: input.valueAsNumber });
                        }}
                        onBlur={(event) => commit(event.currentTarget)}
                        onKeyDown={(event) => { if (event.key === "Enter") commit(event.currentTarget); }}
                    />
                    <p className="text-[11px] leading-5 text-muted-foreground">When 80% of the limit is reached, earlier conversation is compacted automatically and the last two turns are kept verbatim; tokens from the compaction request are also recorded in the session.</p>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                    <label htmlFor="create-agent-reasoning-effort">Reasoning effort</label>
                    <Select value={settings?.reasoningEffort ?? config.reasoningEffort} onValueChange={(value) => update({ reasoningEffort: value as ReasoningEffort })}>
                        <SelectTrigger id="create-agent-reasoning-effort" className="h-8 w-28"><SelectValue /></SelectTrigger>
                        <SelectContent position="popper" align="end" side="top">
                            {efforts.map((value) => <SelectItem key={value} value={value}>{reasoningEffortLabel(value)}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>
                <p className="text-[11px] leading-5 text-muted-foreground">Choosing a specific level requests the model's reasoning summary; "Auto" does not force sending reasoning, staying compatible with gateways that do not support the parameter.</p>
                <label className="flex items-center justify-between gap-3 text-sm">
                    Auto-compact
                    <Switch
                        size="sm"
                        aria-label="Auto-compact"
                        checked={Boolean(settings?.contextWindow) && settings?.autoCompact !== false}
                        disabled={!settings?.contextWindow}
                        onCheckedChange={(autoCompact) => update({ autoCompact })}
                    />
                </label>
            </PopoverContent>
        </Popover>
    );
}
