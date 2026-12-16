import { StorageError } from "@infinite-canvas/shared/storage-data";
import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { nanoid } from "nanoid";
import { toast } from "sonner";

import { createSettingsWriter } from "@workbench/utils/settings-writer";
import { channels } from "@workbench/services/channels/runtime";
import { defaultCallScriptId } from "@workbench/lib/model-utils";
import { defaultGenerationOptions, GENERATION_OPTIONS_VERSION, normalizeGenerationOptions, type GenerationOptions } from "@workbench/lib/generation-options";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { listCallScripts } from "./use-call-script-store";
import type { ModelChannel, ModelGroup, ChannelModel } from "@infinite-canvas/shared/channels";
import type { CallScript, CallScriptOptionValue, ModelCapability } from "@infinite-canvas/shared/models";
import type { AgentModelSettings, ModelCall, ReasoningEffort } from "@infinite-canvas/shared/model-execution";

export type AiConfig = {
    agentSettings?: AgentModelSettings;
    channelMode: "remote" | "local";
    baseUrl: string;
    apiKey: string;
    channels: ModelChannel[];
    model: string;
    imageModel: string;
    videoModel: string;
    textModel: string;
    audioModel: string;
    audioVoice: string;
    audioFormat: string;
    audioSpeed: string;
    audioInstructions: string;
    videoSize: string;
    videoSeconds: string;
    vquality: string;
    videoGenerateAudio: string;
    videoWatermark: string;
    videoMode: string;
    systemPrompt: string;
    reasoningEffort: ReasoningEffort;
    models: string[];
    quality: string;
    size: string;
    background: string;
    count: string;
    canvasImageCount: string;
    proxyEnabled: boolean;
    proxyUrl: string;
    autoFocusOnSelect: boolean;
    generationOptions: GenerationOptions;
    /** Version of the saved generation option labels; older versions are reset to the catalog labels once. */
    generationOptionsVersion?: number;
    /** Values of the options a call script declares, keyed by script id and then by option key. */
    scriptOptions?: Record<string, Record<string, CallScriptOptionValue>>;
};

export const CONFIG_STORE_KEY = "infinite-canvas-v1:ai_config_store";
const GROUP_MODEL_SEPARATOR = "::";
const OPENAI_BASE_URL = "https://api.openai.com";
export const LOCAL_PROXY_PACKAGE = "@basketikun/canvas-proxy";
export const DEFAULT_LOCAL_PROXY_URL = "http://127.0.0.1:23210";

export const defaultConfig: AiConfig = {
    channelMode: "local",
    baseUrl: OPENAI_BASE_URL,
    apiKey: "",
    channels: [{ id: "default", name: "Default channel", baseUrl: "", groups: [] }],
    model: "",
    imageModel: "",
    videoModel: "",
    textModel: "",
    audioModel: "",
    audioVoice: "alloy",
    audioFormat: "mp3",
    audioSpeed: "1",
    audioInstructions: "",
    videoSize: "1280x720",
    videoSeconds: "6",
    vquality: "720",
    videoGenerateAudio: "true",
    videoWatermark: "false",
    videoMode: "frames",
    systemPrompt: "",
    reasoningEffort: "auto",
    models: [],
    quality: "auto",
    size: "1:1",
    background: "",
    count: "1",
    canvasImageCount: "3",
    proxyEnabled: false,
    proxyUrl: DEFAULT_LOCAL_PROXY_URL,
    autoFocusOnSelect: false,
    generationOptions: defaultGenerationOptions,
    generationOptionsVersion: GENERATION_OPTIONS_VERSION,
};

type ConfigStore = {
    config: AiConfig;
    isConfigOpen: boolean;
    configSelection: { tab: string; channelId?: string; groupId?: string };
    configModel: string | null;
    autoFetchGroupId: string | null;
    shouldPromptContinue: boolean;
    updateConfig: <K extends Exclude<keyof AiConfig, "channels">>(key: K, value: AiConfig[K]) => void;
    isAiConfigReady: (config: AiConfig, model: string) => boolean;
    openConfigDialog: (shouldPromptContinue?: boolean, tab?: string, model?: string) => void;
    setConfigDialogOpen: (isOpen: boolean) => void;
    clearPromptContinue: () => void;
};

export function boolConfig(value: string, fallback: boolean) {
    return value ? value === "true" : fallback;
}

export function findModelGroup(channels: ModelChannel[], groupId: string) {
    for (const channel of channels) {
        const group = channel.groups.find((item) => item.id === groupId);
        if (group) return { channel, group };
    }
}

export function findGroupModel(config: AiConfig, value: string) {
    const decoded = decodeGroupModel(value);
    if (decoded) {
        const target = findModelGroup(config.channels, decoded.groupId);
        return target && { ...target, model: target.group.models.find((item) => item.name === decoded.model) };
    }
    const matches = config.channels.flatMap((channel) => channel.groups.flatMap((group) => group.models.filter((model) => model.name === value).map((model) => ({ channel, group, model }))));
    return matches.length === 1 ? matches[0] : undefined;
}

export function modelCapabilityOf(config: AiConfig, value: string): ModelCapability | undefined {
    return findGroupModel(config, value)?.model?.capability;
}

export function resolveModelForCapability(config: AiConfig, currentModel: string | undefined, capability: ModelCapability) {
    const defaultModel = capability === "image" ? config.imageModel : capability === "video" ? config.videoModel : capability === "audio" ? config.audioModel : config.textModel;
    for (const model of [currentModel, defaultModel]) {
        if (!model) continue;
        const configuredCapability = modelCapabilityOf(config, model);
        // Keep unavailable selections visible so the readiness check blocks the
        // request. Only a known capability switch may choose another model.
        if (!configuredCapability || configuredCapability === capability) return model;
    }
    return "";
}

export function selectableModelsByCapability(config: AiConfig, capability?: ModelCapability) {
    if (!capability) return config.models;
    return config.channels.flatMap((channel) => channel.groups.flatMap((group) => group.models.filter((model) => model.capability === capability).map((model) => encodeGroupModel(group.id, model.name))));
}

export function getModelConfigIssue(config: AiConfig, value: string, scripts: CallScript[] = listCallScripts(), requestedScriptId?: string) {
    const decoded = decodeGroupModel(value);
    const name = modelOptionName(value);
    const { channel, group, model } = findGroupModel(config, value) || {};
    const scriptId = requestedScriptId ?? (model && (model.scriptId ?? defaultCallScriptId(model.name, model.capability)));
    const script = scripts.find((item) => item.id === scriptId);
    let reason: string;
    if (!value) reason = "modelRequired";
    else if (decoded && !group) reason = "groupUnavailable";
    else if (!channel || !group || !model) reason = "modelUnavailable";
    else if (!channel.baseUrl) reason = "baseUrlRequired";
    else if (!group.apiKey && !group.hasApiKey) reason = "apiKeyRequired";
    else if (!scriptId) reason = "scriptRequired";
    else if (!script) reason = "scriptUnavailable";
    else if (script.capability !== model.capability) reason = "scriptCapabilityMismatch";
    else if (!script.source) reason = "scriptEmpty";
    else return null;
    return { message: ({ "modelRequired": "No model selected. Close Settings, choose a model in the generation panel, and send again.", "groupUnavailable": `Model "${name}" is no longer in its original channel or group. Please reselect it in the generation panel.`, "modelUnavailable": `The current group cannot resolve model "${name}". Add this model or reselect a model from the corresponding group in the generation panel.`, "baseUrlRequired": `Channel "${channel?.name}" has no service URL. Edit the channel and enter a service URL.`, "apiKeyRequired": `Group "${group?.name}" has no key. Edit the group and enter an API key.`, "scriptRequired": `Model "${name}" has no invocation method selected. Please select one in Channel Settings.`, "scriptUnavailable": `The invocation method selected for model "${name}" was deleted or is unavailable. Please reselect it in Channel Settings.`, "scriptCapabilityMismatch": `The invocation method selected for model "${name}" does not match the model's purpose. Please reselect it in Channel Settings.`, "scriptEmpty": `The invocation method selected for model "${name}" has no content. Please reselect or complete the call script.` } as Record<string, string>)[reason], channelId: channel?.id, groupId: group?.id };
}

export const useConfigStore = create<ConfigStore>()(persist(
    (set) => ({
        config: defaultConfig,
        isConfigOpen: false,
        configSelection: { tab: "builtin:channels" },
        configModel: null,
        autoFetchGroupId: null,
        shouldPromptContinue: false,
        updateConfig: (key, value) => set((state) => ({ config: { ...state.config, [key]: value } })),
        isAiConfigReady: (config, model) => !getModelConfigIssue(config, model),
        openConfigDialog: (shouldPromptContinue = false, tab = "builtin:channels", configModel: string | null = null) => set({ isConfigOpen: true, shouldPromptContinue, configSelection: { tab }, configModel }),
        setConfigDialogOpen: (isConfigOpen) => set({ isConfigOpen, configModel: null }),
        clearPromptContinue: () => set({ shouldPromptContinue: false }),
    }),
    {
        name: CONFIG_STORE_KEY,
        storage: createJSONStorage(() => localStorage),
        version: 3,
        partialize: (state) => ({ config: { ...state.config, channels: [], models: [], apiKey: "", baseUrl: "" } }),
        merge: (persisted, current) => {
            const saved = (persisted as Pick<ConfigStore, "config"> | undefined)?.config;
            return {
                ...current,
                config: {
                    ...defaultConfig,
                    ...saved,
                    channels: [],
                    models: [],
                    // Saved labels from an older version are reset to the catalog labels once; enabled flags and custom values stay.
                    generationOptions: normalizeGenerationOptions(saved?.generationOptions, saved?.generationOptionsVersion ?? 0),
                    generationOptionsVersion: GENERATION_OPTIONS_VERSION,
                },
            };
        },
    },
));

export function useEffectiveConfig() {
    const config = useConfigStore((state) => state.config);
    return useMemo(() => ({ ...config, channelMode: "local" as const }), [config]);
}

/**
 * Deduplicate by model name; models without an invocation method get a preselected script based on name and purpose.
 */
export function normalizeChannelModels(models: ChannelModel[]): ChannelModel[] {
    const seen = new Set<string>();
    return models.filter((model) => {
        if (seen.has(model.name)) return false;
        seen.add(model.name);
        return true;
    }).map((model) => ({ ...model, scriptId: model.scriptId ?? defaultCallScriptId(model.name, model.capability) }));
}

export function createModelGroup({ id = nanoid(), name = "New group", apiKey = "", hasApiKey = false, models = [] }: Partial<ModelGroup> = {}): ModelGroup {
    return { id, name, apiKey, hasApiKey, models: normalizeChannelModels(models) };
}

export function createModelChannel({ id = nanoid(), name = "New channel", baseUrl = "", groups = [] }: Partial<ModelChannel> = {}): ModelChannel {
    return { id, name, baseUrl, groups: groups.map(createModelGroup) };
}

export function encodeGroupModel(groupId: string, model: string) {
    return `${groupId}${GROUP_MODEL_SEPARATOR}${model}`;
}

export function decodeGroupModel(value: string) {
    const index = value.indexOf(GROUP_MODEL_SEPARATOR);
    if (index < 0) return null;
    return { groupId: value.slice(0, index), model: value.slice(index + GROUP_MODEL_SEPARATOR.length) };
}

export function modelOptionName(value: string) {
    return decodeGroupModel(value)?.model || value;
}

export function modelOptionLabel(config: AiConfig, value: string) {
    const decoded = decodeGroupModel(value);
    if (!decoded) return value;
    const target = findModelGroup(config.channels, decoded.groupId);
    return target ? `${decoded.model}（${target.channel.name} / ${target.group.name}）` : decoded.model;
}

export function modelOptionsFromChannels(channels: ModelChannel[]) {
    return channels.flatMap((channel) => channel.groups.flatMap((group) => group.models.map((model) => encodeGroupModel(group.id, model.name))));
}

export function normalizeModelOptionValue(value: string | undefined, channels: ModelChannel[]) {
    if (!value) return "";
    if (decodeGroupModel(value)) return value;
    const matches = channels.flatMap((channel) => channel.groups.filter((group) => group.models.some((model) => model.name === value)));
    return matches.length === 1 ? encodeGroupModel(matches[0].id, value) : value;
}

export function resolveModelRequestConfig(config: AiConfig, value: string, requestedScriptId?: string): ModelCall {
    const issue = getModelConfigIssue(config, value, undefined, requestedScriptId);
    if (issue) throw new Error(issue.message);
    const { channel, group, model } = findGroupModel(config, value)!;
    const scriptId = requestedScriptId ?? model!.scriptId ?? defaultCallScriptId(model!.name, model!.capability);
    const callScript = listCallScripts().find((item) => item.id === scriptId)!;
    return {
        groupId: group.id,
        model: model!.name,
        baseUrl: channel.baseUrl,
        apiKey: group.apiKey,
        systemPrompt: config.systemPrompt,
        reasoningEffort: config.reasoningEffort,
        scriptId,
        script: callScript.source,
        agentSettings: model!.agentSettings,
    };
}

export function normalizeLocalProxyUrl(value: string) {
    const trimmed = value.trim().replace(/\/+$/, "");
    if (!trimmed) return "";
    return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

export const channelWrites = createSettingsWriter(async (value: ModelChannel[]) => {
    try {
        const saved = await channels.save(value);
        if (useConfigStore.getState().config.channels === value) {
            useConfigStore.setState((state) => ({ config: withChannels(state.config, saved) }));
        }
    } catch (error) {
        throw error instanceof StorageError ? error : new StorageError("STORAGE_UNAVAILABLE");
    }
});

export async function loadChannelConfig() {
    const saved = await channels.load();
    const initial = saved === null ? await channels.save(defaultConfig.channels) : saved;
    useConfigStore.setState((state) => ({ config: withChannels(state.config, initial.map(createModelChannel)) }));
    void importChannelFromUrl();
}

/** Fill in channel and group when the address bar has baseUrl and apiKey, removing them immediately after reading; the channel settings panel fetches models automatically. */
async function importChannelFromUrl() {
    const params = new URLSearchParams(location.search);
    const baseUrl = (params.get("baseUrl") ?? params.get("baseurl"))?.replace(/\/+$/, "");
    const apiKey = params.get("apiKey") ?? params.get("apikey");
    if (!baseUrl) return;
    ["baseUrl", "baseurl", "apiKey", "apikey"].forEach((key) => params.delete(key));
    history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`);
    if (apiKey) toast.warning("Warning: Your API key appeared in the web address. Rotate the key after use to avoid leakage.", { ...workbenchMessageOptions.warning, duration: 15000 });
    const current = useConfigStore.getState().config.channels;
    const existing = current.find((item) => item.baseUrl.replace(/\/+$/, "") === baseUrl);
    const sameKey = existing?.groups.find((item) => item.apiKey === apiKey);
    if (existing && (!apiKey || sameKey)) {
        useConfigStore.setState({ isConfigOpen: true, configSelection: { tab: "builtin:channels", channelId: existing.id, groupId: sameKey?.id ?? existing.groups[0]?.id } });
        return;
    }
    let host: string[];
    try {
        host = new URL(baseUrl).hostname.split(".");
    } catch {
        toast.error("The service URL in the link is invalid. It must start with http:// or https://.", workbenchMessageOptions.error);
        return;
    }
    const channel = existing ?? createModelChannel({ name: host.at(-2) ?? host[0], baseUrl });
    const group = createModelGroup({ name: `Group ${channel.groups.length + 1}`, apiKey: apiKey ?? "", hasApiKey: Boolean(apiKey) });
    const next = { ...channel, groups: [...channel.groups, group] };
    void updateChannels(existing ? current.map((item) => item === existing ? next : item) : [...current, next]);
    useConfigStore.setState({ isConfigOpen: true, configSelection: { tab: "builtin:channels", channelId: channel.id, groupId: group.id }, autoFetchGroupId: apiKey ? group.id : null });
}

export function updateChannels(value: ModelChannel[]) {
    value = value.map(createModelChannel);
    useConfigStore.setState((state) => ({ config: withChannels(state.config, value) }));
    return channelWrites.save(value);
}

function withChannels(config: AiConfig, channels: ModelChannel[]): AiConfig {
    const next: AiConfig = {
        ...config,
        channels,
        models: modelOptionsFromChannels(channels),
    };
    return {
        ...next,
        generationOptions: normalizeGenerationOptions(config.generationOptions, config.generationOptionsVersion),
        imageModel: pickDefaultModel(next, "image", config.imageModel),
        videoModel: pickDefaultModel(next, "video", config.videoModel),
        textModel: pickDefaultModel(next, "text", config.textModel),
        audioModel: pickDefaultModel(next, "audio", config.audioModel),
    };
}

function pickDefaultModel(config: AiConfig, capability: ModelCapability, current: string) {
    const options = selectableModelsByCapability(config, capability);
    const normalized = normalizeModelOptionValue(current, config.channels);
    return current ? normalized : options[0] || "";
}

