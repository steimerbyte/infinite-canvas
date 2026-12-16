import axios, { type AxiosRequestConfig, type AxiosResponse } from "axios";
import { createParser } from "eventsource-parser";
import type { ModelExecutionConfig } from "@infinite-canvas/shared/model-execution";
import type { ModelCallUpstream } from "@infinite-canvas/shared/model-calls";
import { DEFAULT_PLUGIN_TIMEOUT_MS, type PluginHttp, type PluginHttpOptions, type RequestOptions, type ScriptHost, type ScriptStreamOptions } from "./types.js";

/**
 * The only credential the realm ever sees. Every built-in script builds its auth headers from `params.apiKey`, so
 * the gateway swaps this sentinel for the real key — but only for requests under the channel base URL.
 */
export const CHANNEL_KEY_SENTINEL = "__CHANNEL_KEY__";

export function buildModelApiUrl(baseUrl: string, path: string) {
    const base = baseUrl.replace(/\/+$/, "");
    return `${base.toLowerCase().endsWith("/v1") ? base : `${base}/v1`}${path}`;
}

/** Same origin and path prefix as the channel base URL; everything else is a foreign request. */
export function isChannelUrl(url: string, baseUrl: string) {
    if (!URL.canParse(url) || !URL.canParse(baseUrl)) return false;
    const target = new URL(url);
    const base = new URL(baseUrl);
    if (target.origin !== base.origin) return false;
    const prefix = base.pathname.replace(/\/+$/, "");
    return prefix === "" || target.pathname === prefix || target.pathname.startsWith(`${prefix}/`);
}

function pluginHeaders(extra?: Record<string, string>, hasJsonBody = false): Record<string, string> {
    const headers: Record<string, string> = {};
    if (hasJsonBody) headers["Content-Type"] = "application/json";
    return { ...headers, ...extra };
}

function swapSentinel(value: string, apiKey: string) {
    return value.split(CHANNEL_KEY_SENTINEL).join(apiKey);
}

/** Channel requests get the real key; foreign requests lose every parameter that carries the sentinel. */
function sanitizeUrl(url: string, channel: boolean, apiKey: string) {
    if (!URL.canParse(url)) return url;
    const parsed = new URL(url);
    const entries = [...parsed.searchParams.entries()];
    parsed.search = "";
    for (const [name, value] of entries) {
        if (channel) parsed.searchParams.append(name, swapSentinel(value, apiKey));
        else if (!value.includes(CHANNEL_KEY_SENTINEL)) parsed.searchParams.append(name, value);
    }
    return parsed.toString();
}

function sanitizeHeaders(headers: Record<string, unknown> | undefined, channel: boolean, apiKey: string) {
    const result: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers ?? {})) {
        if (value === undefined || value === null) continue;
        const text = String(value);
        if (channel) result[name] = swapSentinel(text, apiKey);
        else if (!text.includes(CHANNEL_KEY_SENTINEL)) result[name] = text;
    }
    return result;
}

function sanitizeParams(params: Record<string, unknown> | undefined, channel: boolean, apiKey: string) {
    if (!params) return undefined;
    const result: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(params)) {
        if (typeof value === "string") {
            if (channel) result[name] = swapSentinel(value, apiKey);
            else if (!value.includes(CHANNEL_KEY_SENTINEL)) result[name] = value;
            continue;
        }
        if (Array.isArray(value)) {
            const items = value
                .filter((item) => channel || typeof item !== "string" || !item.includes(CHANNEL_KEY_SENTINEL))
                .map((item) => (channel && typeof item === "string" ? swapSentinel(item, apiKey) : item));
            if (items.length) result[name] = items;
            continue;
        }
        result[name] = value;
    }
    return result;
}

const secretName = /authorization|api-key|apikey|token|secret|^key$/i;

function kilobytes(bytes: number) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Encoded data keeps only type and size to avoid writing image/audio/video content into call logs. */
function traceValue(value: unknown): unknown {
    if (typeof value === "string") {
        const dataUrl = value.match(/^data:([^;,]*)[;,]/);
        if (dataUrl) return `[${dataUrl[1] || "data"}, ${kilobytes(value.length * 0.75)}]`;
        return value.length > 1000 && /^[A-Za-z0-9+/=_-]+$/.test(value) ? `[base64 data, ${kilobytes(value.length * 0.75)}]` : value;
    }
    if (typeof Blob !== "undefined" && value instanceof Blob) return `[file ${value.type || "unknown type"}, ${kilobytes(value.size)}]`;
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return `[binary data, ${kilobytes(value.byteLength)}]`;
    if (typeof FormData !== "undefined" && value instanceof FormData) {
        // Expand form fields by name into a plain object; same-named fields (e.g. multiple reference images) are merged into an array.
        const fields: Record<string, unknown> = {};
        for (const [name, item] of value.entries()) {
            const traced = traceValue(item);
            fields[name] = name in fields ? [fields[name], traced].flat() : traced;
        }
        return fields;
    }
    if (Array.isArray(value)) return value.map(traceValue);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, traceValue(item)]));
    return value;
}

/** Names that look like credentials are masked, and so is any value the gateway injected the key into. */
function traceText(value: string, secrets: string[]) {
    return secrets.some((secret) => secret && value.includes(secret)) ? "***" : value;
}

function traceUrl(url: string, secrets: string[]) {
    const parsed = new URL(url);
    for (const name of [...parsed.searchParams.keys()]) {
        if (secretName.test(name)) parsed.searchParams.set(name, "***");
        else parsed.searchParams.set(name, traceText(parsed.searchParams.get(name)!, secrets));
    }
    return parsed.toString();
}

function traceHeaders(headers: unknown, secrets: string[]) {
    return Object.fromEntries(Object.entries({ ...(headers as Record<string, unknown>) }).map(([name, value]) => [name, secretName.test(name) ? "***" : traceText(String(value), secrets)]));
}

async function traceRequest(request: AxiosRequestConfig, onUpstream: RequestOptions["onUpstream"], secrets: string[]) {
    if (!onUpstream) return axios.request(request);
    const entry: ModelCallUpstream = { method: (request.method || "get").toUpperCase(), url: traceUrl(axios.getUri(request), secrets), headers: traceHeaders(request.headers, secrets), body: traceValue(request.data) };
    let response: AxiosResponse;
    try {
        response = await axios.request(request);
    } catch (error) {
        const failed = axios.isAxiosError(error) ? error.response : undefined;
        onUpstream({ ...entry, status: failed?.status, response: traceValue(failed?.data), error: error instanceof Error ? error.message : String(error) });
        throw error;
    }
    onUpstream({ ...entry, status: response.status, response: traceValue(response.data) });
    return response;
}

function toResponseData(response: AxiosResponse, responseType: unknown) {
    if (response.data?.error) throw new axios.AxiosError("Model request failed", undefined, response.config, response.request, response);
    return responseType === "blob" && !(response.data instanceof Blob) ? new Blob([response.data], { type: response.headers["content-type"] as string }) : response.data;
}

/**
 * Host-side gateway: the realm never performs a request itself, so every outbound call passes through here and gets
 * the credential policy applied. Channel requests may carry the key, foreign requests stay anonymous.
 */
export function createGateway(config: ModelExecutionConfig, host: ScriptHost, options: RequestOptions = {}) {
    const secrets = [config.apiKey, CHANNEL_KEY_SENTINEL];
    const resolve = (path: string) => ( /^https?:/i.test(path) ? path : buildModelApiUrl(config.baseUrl, path.startsWith("/") ? path : `/${path}`) );
    const join = (url: string) => (/^https?:/i.test(url) ? url : config.baseUrl.replace(/\/+$/, "") + "/" + url.replace(/^\//, ""));

    const run = async (method: "get" | "post", path: string, body: unknown, opts?: PluginHttpOptions) => {
        const url = resolve(path);
        const channel = isChannelUrl(url, config.baseUrl);
        const headers = pluginHeaders(channel ? { Authorization: `Bearer ${config.apiKey}`, ...opts?.headers } : opts?.headers, method === "post" && body !== undefined && !(typeof FormData !== "undefined" && body instanceof FormData));
        const response = await traceRequest({
            method,
            url: host.mapUrl(sanitizeUrl(url, channel, config.apiKey)),
            data: method === "post" ? body : undefined,
            params: sanitizeParams(opts?.params, channel, config.apiKey),
            headers: sanitizeHeaders(headers, channel, config.apiKey),
            responseType: opts?.responseType === "blob" ? "arraybuffer" : opts?.responseType || "json",
            timeout: opts?.timeout ?? DEFAULT_PLUGIN_TIMEOUT_MS,
            signal: options.signal,
        }, options.onUpstream, secrets);
        return toResponseData(response, opts?.responseType);
    };

    const http: PluginHttp = {
        url: resolve,
        post: (path, body, opts) => run("post", path, body, opts),
        get: (path, opts) => run("get", path, undefined, opts),
    };

    /** Raw request with no automatic auth header — the script controls method, url, headers, body entirely. */
    const request = async (requestConfig: AxiosRequestConfig & { url: string }) => {
        const url = join(requestConfig.url);
        const channel = isChannelUrl(url, config.baseUrl);
        const response = await traceRequest({
            ...requestConfig,
            url: host.mapUrl(sanitizeUrl(url, channel, config.apiKey)),
            headers: sanitizeHeaders(requestConfig.headers as Record<string, unknown>, channel, config.apiKey),
            params: sanitizeParams(requestConfig.params as Record<string, unknown>, channel, config.apiKey),
            timeout: requestConfig.timeout ?? DEFAULT_PLUGIN_TIMEOUT_MS,
            responseType: requestConfig.responseType === "blob" ? "arraybuffer" : requestConfig.responseType,
            signal: options.signal,
        }, options.onUpstream, secrets);
        return toResponseData(response, requestConfig.responseType);
    };

    const stream = async (streamOptions: ScriptStreamOptions, onEvent: (event: Record<string, unknown>) => void, callSignal?: AbortSignal) => {
        const url = join(streamOptions.url);
        const channel = isChannelUrl(url, config.baseUrl);
        const target = host.mapUrl(sanitizeUrl(url, channel, config.apiKey));
        const headers = sanitizeHeaders({ "Content-Type": "application/json", Accept: "text/event-stream", ...streamOptions.headers }, channel, config.apiKey);
        const signals = [options.signal, callSignal].filter(Boolean) as AbortSignal[];
        const signal = signals.length ? AbortSignal.any(signals) : undefined;
        const entry: ModelCallUpstream = { method: "POST", url: traceUrl(target, secrets), headers: traceHeaders(headers, secrets), body: traceValue(streamOptions.data) };
        let response: Response;
        try {
            response = await fetch(target, { method: "POST", headers, body: JSON.stringify(streamOptions.data), signal });
        } catch (error) {
            options.onUpstream?.({ ...entry, error: error instanceof Error ? error.message : String(error) });
            throw error;
        }
        if (!response.ok) {
            const data = response.headers.get("content-type")?.includes("json") ? await response.json() : undefined;
            options.onUpstream?.({ ...entry, status: response.status, response: traceValue(data) });
            throw new Error("Stream request failed", { cause: { status: response.status, data } });
        }
        options.onUpstream?.({ ...entry, status: response.status });
        const emitEvent = (event: Record<string, unknown>) => {
            const nested = event.response as { error?: unknown } | undefined;
            if (event.error || nested?.error || event.type === "error") {
                throw new Error("Stream request failed", { cause: { data: nested?.error ? nested : event } });
            }
            onEvent(event);
        };
        if (!response.headers.get("content-type")?.includes("text/event-stream")) {
            emitEvent(await response.json());
            return;
        }
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        const parser = createParser({ onEvent: ({ data }) => { if (data && data !== "[DONE]") emitEvent(JSON.parse(data)); } });
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                parser.feed(decoder.decode(value, { stream: true }));
            }
            parser.feed(decoder.decode());
            parser.reset({ consume: true });
        } finally {
            await reader.cancel();
            reader.releaseLock();
        }
    };

    return { http, request, stream };
}
