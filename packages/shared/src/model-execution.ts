import type { ModelMediaInput } from "./model-http.js";

export type TextAgentProtocol = "responses" | "chat-completions" | "anthropic" | "gemini";

export type ReasoningEffort = "auto" | "low" | "medium" | "high" | "xhigh";
export type AgentModelSettings = {
    /**
     * Context window size of the model.
     */
    contextWindow?: number;
    /**
     * Reasoning effort specified separately for chat.
     */
    reasoningEffort?: ReasoningEffort;
    /**
     * Whether to automatically summarize earlier chat content.
     */
    autoCompact?: boolean;
};

/**
 * Model configuration for a single execution, excluding the channel list, page state, or generation form.
 */
export type ModelExecutionConfig = {
    groupId?: string;
    /**
     * Model name used by the service, without the channel group identifier.
     */
    model: string;
    /**
     * Service address for this call.
     */
    baseUrl: string;
    /**
     * Credentials used for this call; not saved with task results.
     */
    apiKey: string;
    /**
     * Configured system prompt, kept for use by the invocation script.
     */
    systemPrompt: string;
    /**
     * Reasoning effort selected for the current generation flow.
     */
    reasoningEffort: ReasoningEffort;
    /**
     * Chat settings for the selected model; tool execution functions are still provided by the host.
     */
    agentSettings?: AgentModelSettings;
};

export type ModelCall = ModelExecutionConfig & { groupId: string; scriptId: string; script: string };

export type AiTextMessage = {
    role: "system" | "user" | "assistant";
    content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: ModelMediaInput }>;
};

/**
 * text is the full text up to the current point; callers replace the displayed content directly.
 */
export type ModelTextEvent = { type: "text"; text: string };

export type ImageModelRequest = {
    call: ModelCall;
    prompt: string;
    images: ModelMediaInput[];
    options: { size?: string; ratio?: string; resolution?: string; quality?: string; count: number; background?: string };
};

export type TextModelRequest = { call: ModelCall; messages: AiTextMessage[] };

export type AudioModelRequest = {
    call: ModelCall;
    prompt: string;
    options: { voice: string; format: string; speed: string; instructions: string };
};

export type VideoModelRequest = {
    call: ModelCall;
    prompt: string;
    images: ModelMediaInput[];
    videos?: ModelMediaInput[];
    audios?: ModelMediaInput[];
    options: { seconds: string; size: string | null; resolution: string; ratio: string; generateAudio: boolean; watermark: boolean; mode: "frames" | "reference" };
};

export type VideoTaskQuery = { call: ModelCall; taskId: string };

/**
 * model stores the model identifier selected by the user; scriptId and script store the script identity and source at submission time for resumed queries.
 */
export type VideoTaskIdentity = { id: string; model: string; scriptId: string; script: string };

