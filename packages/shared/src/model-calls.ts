/**
 * A single model operation; video submission and each query emit separate events (subscribers can merge them by task ID), while chat records one entry per round of model requests.
 */
export type ModelCallKind = "image" | "text" | "audio" | "video" | "video-query" | "chat" | "summary";

/**
 * Call summary available for plugin subscriptions: requests and responses contain only troubleshooting-friendly text and counts; see ModelCallUpstream for actual requests.
 */
export type ModelCallRequest = {
    prompt?: string;
    messages?: { role: string; content: string }[];
    options?: Record<string, unknown>;
    images?: number;
    videos?: number;
    audios?: number;
    tools?: string[];
    taskId?: string;
};

export type ModelCallResponse = {
    text?: string;
    images?: number;
    audio?: boolean;
    video?: { taskId?: string; completed?: boolean };
    taskStatus?: string;
};

/**
 * An actual request sent by the invocation script to the model service; keys are masked, and encoded data such as images retains only type and size.
 */
export type ModelCallUpstream = {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
    status?: number;
    response?: unknown;
    error?: string;
};

export type ModelCallStarted = {
    id: string;
    kind: ModelCallKind;
    model: string;
    channelId?: string;
    channelName?: string;
    groupId?: string;
    groupName?: string;
    startedAt: number;
    request?: ModelCallRequest;
};

export type ModelCallUsage = {
    inputTokens?: number;
    outputTokens?: number;
};

export type ModelCallFinished = ModelCallStarted & {
    status: "success" | "failed" | "cancelled";
    finishedAt: number;
    durationMs: number;
    /**
     * Produced only by the host's fixed message mapping; raw errors are not passed through.
     */
    errorMessage?: string;
    /** Host error code for distinguishing configuration, task, or network failures. */
    errorCode?: string;
    usage?: ModelCallUsage;
    response?: ModelCallResponse;
    /** Requests actually sent to the model service by image, audio, and video calls; an empty array means no request was sent; text and chat are not recorded. */
    upstream?: ModelCallUpstream[];
};
