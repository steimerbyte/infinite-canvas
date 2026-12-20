import { usePluginStore } from "@workbench/stores/use-plugin-store";
import type { ChannelModel, ModelChannel, ModelGroup, ModelListFormat } from "@infinite-canvas/shared/channels";
import { ModelExecutionError, modelErrorMessages } from "@infinite-canvas/shared/model-http";
import { StorageError } from "@infinite-canvas/shared/storage-data";
import { modelCapabilityLabels } from "@workbench/constant/labels";
import { Button as SettingsButton } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input as SettingsInput } from "@infinite-canvas/plugin-sdk/ui/input";
import { ChevronRight, CircleAlert, CircleX, CodeXml, LoaderCircle, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { ModelIcon } from "@workbench/components/model-icon";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { defaultCallScriptId, detectChannelModel } from "@workbench/lib/model-utils";
import { channels } from "@workbench/services/channels/runtime";
import { channelWrites, createModelGroup, useConfigStore } from "@workbench/stores/use-config-store";
import { listCallScripts, useCallScriptStore } from "@workbench/stores/use-call-script-store";
import { modelCapabilities } from "@infinite-canvas/shared/models";
import { ModelCallSelectModal } from "./model-call-select-modal";
import { ModelSelectModal, type FetchedModelList } from "./model-select-modal";
import { ChannelRemoveConfirmation } from "./channel-remove-confirmation";
import { ChannelSegments } from "./channel-segments";
import { SettingsPasswordInput } from "./settings-network-controls";
import styles from "./app-config-modal.module.css";

export function ChannelEditorPanel({ channel, groupId, onChange, newChannel, sponsors }: { channel: ModelChannel; groupId?: string; onChange: (channel: ModelChannel) => void; newChannel?: boolean; sponsors?: ReactNode }) {
    usePluginStore((state) => state.revision);
    const savedScripts = useCallScriptStore((state) => state.scripts);
    const removedBuiltinIds = useCallScriptStore((state) => state.removedBuiltinIds);
    const pluginScripts = useCallScriptStore((state) => state.pluginScripts);
    const scripts = listCallScripts(savedScripts, removedBuiltinIds, pluginScripts);
    const [search, setSearch] = useState("");
    const searchInput = useRef<HTMLInputElement>(null);
    const [selected, setSelected] = useState(() => new Set<string>());
    const [manual, setManual] = useState("");
    const [listFormat, setListFormat] = useState<ModelListFormat>("openai");
    const [loading, setLoading] = useState(false);
    const [fetched, setFetched] = useState<FetchedModelList | null>(null);
    const request = useRef<AbortController | null>(null);
    const [callTarget, setCallTarget] = useState<{ model: ChannelModel; trigger: HTMLButtonElement } | null>(null);
    const group = channel.groups.find((item) => item.id === groupId);
    const keyInputId = useId();
    const [keyDraft, setKeyDraft] = useState<string>();
    const visibleModels = group?.models.filter((model) => model.name.toLowerCase().includes(search.toLowerCase()));
    const selectedCount = visibleModels?.filter((model) => selected.has(model.name)).length;

    useEffect(() => {
        setFetched(null);
        setLoading(false);
        return () => request.current?.abort();
    }, [channel.baseUrl]);

    const fetchButton = useRef<HTMLButtonElement>(null);
    const autoFetch = useConfigStore((state) => state.autoFetchGroupId === groupId);
    useEffect(() => {
        if (!autoFetch || !fetchButton.current) return;
        useConfigStore.setState({ autoFetchGroupId: null });
        void fetchModels(fetchButton.current);
    }, [autoFetch]);

    const patchGroup = (value: Partial<ModelGroup>) => {
        if (value.apiKey !== undefined) {
            request.current?.abort();
            setFetched(null);
            setLoading(false);
        }
        onChange({ ...channel, groups: group ? channel.groups.map((item) => item.id === groupId ? { ...item, ...value } : item) : [createModelGroup({ name: "Default group", ...value })] });
    };
    const updateModel = (model: ChannelModel) => patchGroup({ models: group!.models.map((current) => current.name === model.name ? model : current) });
    const selectModels = (names: string[], checked: boolean) => {
        setSelected((current) => {
            const next = new Set(current);
            names.forEach((name) => checked ? next.add(name) : next.delete(name));
            return next;
        });
    };
    const removeModels = (names: Set<string>) => {
        patchGroup({ models: group!.models.filter((model) => !names.has(model.name)) });
        setSelected((current) => new Set([...current].filter((name) => !names.has(name))));
    };
    const addModels = (names: string[]) => {
        const current = useConfigStore.getState().config.channels.find((item) => item.id === channel.id)!;
        onChange({ ...current, groups: current.groups.map((item) => item.id === groupId ? { ...item, models: [...item.models, ...names.filter((name) => !item.models.some((model) => model.name === name)).map(detectChannelModel)] } : item) });
        setSearch("");
    };
    const addManual = () => {
        if (!manual) return;
        addModels([manual]);
        setManual("");
    };
    const fetchModels = async (trigger: HTMLButtonElement) => {
        if (!channel.baseUrl || (!group?.apiKey && !group?.hasApiKey)) {
            toast.error("Enter the channel server URL and an API key for this group first", workbenchMessageOptions.error);
            return;
        }
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);
        try {
            await channelWrites.flush();
            const models = [...new Set(await channels.listModels(channel, group!, listFormat, controller.signal))];
            if (controller.signal.aborted) return;
            if (!models.length) {
                toast.info("No available models found", workbenchMessageOptions.info);
            } else if (models.length > 5) {
                setFetched({ models, trigger, signal: controller.signal });
            } else {
                addModels(models);
                toast.success(`Fetched ${models.length} models`, workbenchMessageOptions.success);
            }
        } catch (error) {
            if (!controller.signal.aborted) toast.error(error instanceof ModelExecutionError ? modelErrorMessages[error.code] : error instanceof StorageError ? error.message : modelErrorMessages.MODEL_LIST_FAILED, workbenchMessageOptions.error);
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    };

    const keyField = <div className="grid min-w-0 flex-1 gap-1.5">
        <div className="flex h-6 items-center">
            <label htmlFor={keyInputId} className="text-xs font-medium text-label">API Key</label>
        </div>
        <SettingsPasswordInput id={keyInputId} label="API key" value={keyDraft ?? group?.apiKey ?? ""} onChange={(event) => setKeyDraft(event.target.value)} onBlur={() => {
            if (keyDraft !== undefined && keyDraft !== (group?.apiKey ?? "")) patchGroup({ apiKey: keyDraft, hasApiKey: Boolean(keyDraft) });
            setKeyDraft(undefined);
        }} placeholder={group?.hasApiKey ? "Saved; enter a new key to replace it" : "Enter an API key for this group"} />
    </div>;
    const formatControl = <div className="flex shrink-0 items-center gap-2">
        <span className="whitespace-nowrap text-muted-foreground">List format</span>
        <Select value={listFormat} onValueChange={(value) => setListFormat(value as ModelListFormat)} disabled={loading}>
            <SelectTrigger aria-label="List format" className={`${styles.channelSelect} settings-network-field w-40 flex-none!`}><SelectValue /></SelectTrigger>
            <SelectContent>
                <SelectItem value="openai">/v1/models</SelectItem>
                <SelectItem value="gemini">/v1beta/models</SelectItem>
            </SelectContent>
        </Select>
    </div>;
    const fetchControl = <SettingsButton ref={fetchButton} type="button" className="shrink-0" variant="ghost" aria-disabled={loading} aria-busy={loading} onClick={(event) => { if (!loading) void fetchModels(event.currentTarget); }}>
        {loading ? <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : <RefreshCw aria-hidden className="size-4" />}Fetch model list
    </SettingsButton>;

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
                {newChannel ? (
                    <div className="channel-models settings-network flex min-h-0 flex-1 flex-col gap-4 max-lg:flex-none">
                        <div className="flex flex-wrap items-end gap-3">
                            {keyField}
                            {formatControl}
                            {fetchControl}
                        </div>
                        {sponsors}
                    </div>
                ) : group ? (
                    <div className="channel-models settings-network flex min-h-0 flex-1 flex-col gap-4 max-lg:flex-none">
                        <>
                            <div className="channel-connection settings-network grid min-w-0 shrink-0 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                                <label className="grid min-w-0 gap-1.5 text-xs font-medium text-label">
                                    <span className="flex h-6 items-center">Group name</span>
                                    <SettingsInput className="settings-network-field text-sm! font-normal!" value={group.name} onChange={(event) => patchGroup({ name: event.target.value })} placeholder="e.g. personal account, team account" />
                                </label>
                                {keyField}
                            </div>
                            {group.models.length ? <div className="mt-2 flex shrink-0 flex-wrap items-center gap-3">
                                <span className="shrink-0 text-sm font-medium text-foreground">Group models <span className="fd-nums ml-1 text-xs font-normal text-muted-foreground">{group.models.length}</span></span>
                                <label className="flex shrink-0 items-center gap-2 pr-2 has-disabled:text-muted-foreground">
                                    <input type="checkbox" className="workbench-checkbox size-4" checked={Boolean(visibleModels?.length && selectedCount === visibleModels.length)}
                                        ref={(input) => { if (input) input.indeterminate = Boolean(selectedCount && selectedCount !== visibleModels?.length); }}
                                        disabled={!visibleModels?.length} onChange={(event) => selectModels(visibleModels!.map((model) => model.name), event.target.checked)} />Select all in current list
                                </label>
                                <div className="settings-network-field ml-auto flex min-w-32 max-w-56 flex-1 items-center gap-1">
                                    <Search aria-hidden className="size-4 shrink-0 text-faint" />
                                    <SettingsInput ref={searchInput} aria-label="Search group models" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search models" />
                                    <button type="button" className={search ? undefined : "invisible"} aria-label="Clear search" onClick={() => { setSearch(""); searchInput.current?.focus(); }}><CircleX aria-hidden className="size-3" /></button>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                    {selected.size ? <SettingsButton type="button" variant="ghost" size="xs" onClick={() => setSelected(new Set())}>Clear selection</SettingsButton> : null}
                                    <ChannelRemoveConfirmation question={`Remove the ${selected.size} selected models?`} action="remove" fallbackFocus={searchInput} onConfirm={() => removeModels(selected)}>
                                        <SettingsButton type="button" variant="ghost" size="xs" className={styles.channelDelete} disabled={!selected.size}><Trash2 aria-hidden className="size-3.5" />Remove selected{selected.size ? ` (${selected.size})` : ""}</SettingsButton>
                                    </ChannelRemoveConfirmation>
                                </div>
                            </div> : null}
                            <div className="flex shrink-0 flex-wrap items-center gap-3">
                                <SettingsInput className="settings-network-field min-w-0 flex-1" aria-label="Enter model name" value={manual} onChange={(event) => setManual(event.target.value)}
                                    onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) addManual(); }} placeholder="Enter model name" />
                                <SettingsButton type="button" className="shrink-0" variant="ghost" disabled={!manual} onClick={addManual}><Plus aria-hidden className="size-4" />Add model</SettingsButton>
                                {formatControl}
                                {fetchControl}
                            </div>
                            {group.models.length ? <div className="thin-scrollbar grid min-h-0 min-w-0 flex-1 content-start gap-2 overflow-auto overscroll-contain">
                                {visibleModels?.length ? visibleModels.map((model) => {
                                    const script = scripts.find((item) => item.id === (model.scriptId ?? defaultCallScriptId(model.name, model.capability)) && item.capability === model.capability);
                                    return (
                                        <article key={model.name} className="grid min-w-[32rem] grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] items-center gap-3 rounded-none border border-border bg-surface px-3 py-2.5 transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover)">
                                            <span className="flex min-w-0 items-center gap-2.5">
                                                <input type="checkbox" className="workbench-checkbox size-4 shrink-0" aria-label={`Select model ${model.name}`} checked={selected.has(model.name)} onChange={(event) => selectModels([model.name], event.target.checked)} />
                                                <ModelIcon model={model.name} className="size-5" />
                                                <span className="min-w-0 truncate text-sm font-medium text-foreground" title={model.name}>{model.name}</span>
                                            </span>
                                            <SettingsButton type="button" size="xs" variant="ghost" className="min-w-0 justify-start" style={script ? undefined : { color: "var(--fd-warning)" }} aria-haspopup="dialog" aria-label={`Select call method for ${model.name}`} title={script?.name ?? "Select call method"} onClick={(event) => setCallTarget({ model, trigger: event.currentTarget })}>
                                                {script?.logo ? <img src={script.logo} alt="" className={`size-4 shrink-0 object-contain ${script.invertInDark ? "dark:invert" : ""}`} /> : script ? <CodeXml aria-hidden="true" className="size-4 shrink-0" /> : <CircleAlert aria-hidden="true" className="size-4 shrink-0" />}
                                                <span className="min-w-0 flex-1 truncate text-left text-xs">{script?.name ?? "Select call method"}</span>
                                                <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
                                            </SettingsButton>
                                            <ChannelSegments label={`${model.name} purpose`} options={modelCapabilities} labels={modelCapabilityLabels} value={model.capability} onChange={(capability) => updateModel({ ...model, capability, scriptId: defaultCallScriptId(model.name, capability) })} />
                                            <ChannelRemoveConfirmation question={`Remove model "${model.name}"?`} action="remove" fallbackFocus={searchInput} onConfirm={() => removeModels(new Set([model.name]))}>
                                                <SettingsButton type="button" variant="ghost" size="xs" className={styles.channelDelete} aria-label={`Remove model ${model.name}`}><Trash2 aria-hidden className="size-3.5" />Remove</SettingsButton>
                                            </ChannelRemoveConfirmation>
                                        </article>
                                    );
                                }) : <div className="py-8 text-center text-xs text-muted-foreground">No matching models. Try a different search.</div>}
                            </div> : <div className="py-6 text-center text-xs text-muted-foreground">Enter an API key, then click "Fetch model list" to see models here; you can also add models by typing a model name.</div>}
                        </>
                    </div>
                ) : <div className="py-8 text-center text-sm text-muted-foreground">Select or add a key group, enter its key, and manage models.</div>}
            </div>
            {fetched && group ? <ModelSelectModal group={group} {...fetched} onConfirm={addModels} onClose={() => setFetched(null)} /> : null}
            {callTarget ? <ModelCallSelectModal {...callTarget} onSelect={updateModel} onClose={() => setCallTarget(null)} /> : null}
        </div>
    );
}
