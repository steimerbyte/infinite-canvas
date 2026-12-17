import { z } from "zod";
import { sha256 } from "./utils/sha256.js";
import type { ModelCapability } from "./models.js";
import { modelCapabilities } from "./models.js";
import type { AgentModelSettings } from "./model-execution.js";

export type ModelListFormat = "openai" | "gemini";

export type ChannelModel = {
    name: string;
    capability: ModelCapability;
    /**
     * When adding a model, the script is preselected by name and purpose; users can choose another one.
     */
    scriptId?: string;
    agentSettings?: AgentModelSettings;
};

export type ModelGroup = {
    /**
     * Stable identifier for the group, used in model selection and generation records.
     */
    id: string;
    /**
     * Group name used to distinguish different keys.
     */
    name: string;
    /**
     * Key used by this group to fetch models and perform generations.
     */
    apiKey: string;
    /**
     * The local service has saved a key; the page does not receive its plaintext.
     */
    hasApiKey?: boolean;
    /**
     * Models available to this group and each model's invocation script.
     */
    models: ChannelModel[];
};

export type ModelChannel = {
    /**
     * Stable identifier for the channel.
     */
    id: string;
    /**
     * Display name of the channel.
     */
    name: string;
    /**
     * Service address shared by all groups in the channel.
     */
    baseUrl: string;
    /**
     * Model groups managed independently by key.
     */
    groups: ModelGroup[];
};

export type ChannelSnapshot = { channels: ModelChannel[] };

/** Each task is salted separately, so persistent records do not need to store channel keys. */
export function modelConnectionFingerprint(token: string, channel: ModelChannel, group: ModelGroup) {
    return sha256(new TextEncoder().encode(JSON.stringify([token, channel.id, channel.baseUrl, group.id, group.apiKey])).buffer);
}

/** Scheme, host, and port of a service address; invalid or relative addresses compare verbatim. */
export function channelBaseUrlOrigin(baseUrl: string) {
    try { return new URL(baseUrl).origin; } catch { return baseUrl; }
}

export const channelsSchema = z.array(z.object({
    id: z.string(), name: z.string(), baseUrl: z.string(),
    groups: z.array(z.object({
        id: z.string(), name: z.string(), apiKey: z.string(), hasApiKey: z.boolean().optional(),
        models: z.array(z.object({
            name: z.string(), capability: z.enum(modelCapabilities), scriptId: z.string().optional(),
            agentSettings: z.object({ contextWindow: z.number().optional(), reasoningEffort: z.enum(["auto", "low", "medium", "high", "xhigh"]).optional(), autoCompact: z.boolean().optional() }).optional(),
        })),
    })),
})).refine((channels) => new Set(channels.map((channel) => channel.id)).size === channels.length, "DUPLICATE_CHANNEL_ID")
    .refine((channels) => {
        const groupIds = channels.flatMap((channel) => channel.groups.map((group) => group.id));
        return new Set(groupIds).size === groupIds.length;
    }, "DUPLICATE_GROUP_ID");
