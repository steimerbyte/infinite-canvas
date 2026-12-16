import { ModelExecutionError } from "@infinite-canvas/shared/model-http";
import { runScriptInRealm } from "./sandbox/session.js";
import type { ScriptArgs, ScriptHost } from "./sandbox/types.js";

export { DEFAULT_PLUGIN_TIMEOUT_MS } from "./sandbox/types.js";
export { buildModelApiUrl, CHANNEL_KEY_SENTINEL } from "./sandbox/gateway.js";
export type { PluginHttp, PluginHttpOptions, PluginPollOptions, ScriptArgs, ScriptHost } from "./sandbox/types.js";

/**
 * Runs a call script in an isolated realm (a permission-restricted Node child process, or a Web Worker without
 * network and storage globals). The realm only sees the credential sentinel; the host gateway performs every
 * request. There is no in-process fallback: a realm that cannot be created fails the call.
 */
export async function runScript<T = unknown>(args: ScriptArgs, host: ScriptHost): Promise<T> {
    return await runScriptInRealm<T>(args, host);
}

/** Normalize whatever an image script returns into the app's generated-image shape. */
export function normalizePluginImages(result: unknown): string[] {
    const items = Array.isArray(result) ? result : [result];
    const urls = items
        .map((item) => {
            if (typeof item === "string") return item;
            if (item && typeof item === "object") {
                const record = item as Record<string, unknown>;
                if (typeof record.dataUrl === "string") return record.dataUrl;
                if (typeof record.url === "string") return record.url;
                if (typeof record.b64_json === "string") return `data:image/png;base64,${record.b64_json}`;
            }
            return "";
        })
        .filter(Boolean);
    if (!urls.length) throw new ModelExecutionError("MODEL_RESULT_MISSING");
    return urls;
}
