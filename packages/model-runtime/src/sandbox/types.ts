import type { ModelCapability } from "@infinite-canvas/shared/models";
import type { ModelExecutionConfig } from "@infinite-canvas/shared/model-execution";
import type { ModelCallUpstream } from "@infinite-canvas/shared/model-calls";

export type RequestOptions = { signal?: AbortSignal; onUpstream?: (entry: ModelCallUpstream) => void };

export type PluginHttpOptions = {
    headers?: Record<string, string>;
    params?: Record<string, unknown>;
    responseType?: "json" | "blob" | "text" | "arraybuffer";
    /** Milliseconds before a stalled request fails; defaults to DEFAULT_PLUGIN_TIMEOUT_MS. */
    timeout?: number;
};

/**
 * Upper bound for a single script request. Image services such as MiniMax wait up to 600 s server-side, so the
 * default stays above that; without a cap a stalled response keeps the generation task and its node loading forever.
 */
export const DEFAULT_PLUGIN_TIMEOUT_MS = 660_000;

export type PluginHttp = {
    url: (path: string) => string;
    post: (path: string, body?: unknown, options?: PluginHttpOptions) => Promise<unknown>;
    get: (path: string, options?: PluginHttpOptions) => Promise<unknown>;
};

export type PluginPollOptions = { intervalMs?: number; timeoutMs?: number };

export type ScriptArgs = {
    capability: ModelCapability;
    script: string;
    config: ModelExecutionConfig;
    prompt?: string;
    images?: string[];
    videos?: string[];
    audios?: string[];
    messages?: unknown[];
    tools?: unknown;
    options?: Record<string, unknown>;
    signal?: AbortSignal;
    onDelta?: (text: string) => void;
    /** Records the requests actually sent by the script to the model service and their responses. */
    onUpstream?: (entry: ModelCallUpstream) => void;
    taskId?: string;
};

export type ScriptHost = {
    mapUrl: (url: string) => string;
    toBlob: (source: string | Blob) => Promise<Blob>;
    toDataUrl: (source: string | Blob) => Promise<string>;
    toPublicUrl: (source: string | Blob) => Promise<string>;
    runTextAgent?: (protocol: string, settings?: Record<string, unknown>) => Promise<unknown>;
    /** Whether the request URL goes through the local proxy, used to hint that the proxy cannot connect. */
    proxied?: (url: string) => boolean;
};

/** Options accepted by the SSE reader used by `utils.stream`. */
export type ScriptStreamOptions = { url: string; headers?: Record<string, string>; data: unknown };
