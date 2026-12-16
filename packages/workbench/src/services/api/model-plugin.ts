import { network } from "@workbench/services/network/runtime";
import { modelCapabilityLabels } from "@workbench/constant/labels";
import { runScript, type ScriptHost } from "@infinite-canvas/model-runtime/script";
import { assertCallScript, toModelError } from "@infinite-canvas/model-runtime/execute";
import { createCallScriptSource } from "@infinite-canvas/model-runtime/call-scripts/template";
import { useCallScriptStore } from "@workbench/stores/use-call-script-store";
import { normalizeLocalProxyUrl, useConfigStore } from "@workbench/stores/use-config-store";

import type { ModelCapability } from "@infinite-canvas/shared/models";
import type { ModelCall, ModelExecutionConfig } from "@infinite-canvas/shared/model-execution";

import type { GenerateTextOnStepEndCallback, LanguageModelUsage, ModelMessage, StopCondition, TextStreamPart, ToolSet } from "ai";
import type { TextAgentProtocol } from "@infinite-canvas/shared/model-execution";

export type RunPluginArgs = {
    capability: ModelCapability;
    script: string;
    config: ModelExecutionConfig;
    prompt?: string;
    images?: string[];
    videos?: string[];
    audios?: string[];
    messages?: unknown[];
    tools?: ToolSet;
    stopWhen?: StopCondition<any, any>;
    onAgentStepStart?: () => void;
    onAgentStepEnd?: GenerateTextOnStepEndCallback<ToolSet>;
    onAgentEvent?: (event: TextStreamPart<ToolSet>) => void;
    onReasoningDelta?: (text: string) => void;
    contextTokens?: number;
    compactContext?: boolean;
    onAgentCompacting?: (compacting: boolean) => void;
    onAgentContextCompacted?: (messages: ModelMessage[], usage: LanguageModelUsage) => void;
    options?: Record<string, unknown>;
    signal?: AbortSignal;
    onDelta?: (text: string) => void;
    taskId?: string;
};

/** Chat tool loop: validate the call method, then run the script; callbacks stop firing after stop. */
export async function runModelCall<T = unknown>(args: RunPluginArgs & { config: ModelCall }): Promise<T> {
    assertCallScript(useCallScriptStore.getState(), args.config, args.capability);
    const { signal } = args;
    const guard = <A extends unknown[], V>(callback: ((...values: A) => V) | undefined) => callback && ((...values: A) => { signal?.throwIfAborted(); return callback(...values); });
    signal?.throwIfAborted();
    const result = await runModelPlugin<T>({
        ...args,
        onDelta: guard(args.onDelta), onAgentEvent: guard(args.onAgentEvent),
        onAgentStepStart: guard(args.onAgentStepStart), onAgentStepEnd: guard(args.onAgentStepEnd),
        onAgentCompacting: guard(args.onAgentCompacting), onAgentContextCompacted: guard(args.onAgentContextCompacted),
    });
    signal?.throwIfAborted();
    return result;
}

/** How the browser reads assets, uploads public links, and recognizes the local proxy. */
export function createBrowserScriptHost(signal?: AbortSignal): ScriptHost {
    const toBlob = async (source: string | Blob) => {
        if (source instanceof Blob) return source;
        try {
            const response = await fetch(network.url(source), { signal });
            if (!response.ok) throw new Error("Media request failed", { cause: response });
            return await response.blob();
        } catch (error) {
            signal?.throwIfAborted();
            if (error instanceof DOMException && error.name === "AbortError") throw error;
            throw new Error("SCRIPT_REFERENCE_READ_FAILED", { cause: error });
        }
    };
    return {
        mapUrl: network.url,
        toBlob,
        toDataUrl: async (source) => {
            if (typeof source === "string" && source.startsWith("data:")) return source;
            const blob = await toBlob(source);
            return new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = () => reject(new Error("SCRIPT_REFERENCE_READ_FAILED", { cause: reader.error }));
                reader.onabort = () => reject(new DOMException("Aborted", "AbortError"));
                reader.onloadend = () => signal?.removeEventListener("abort", abort);
                const abort = () => reader.abort();
                if (signal?.aborted) { reject(new DOMException("Aborted", "AbortError")); return; }
                signal?.addEventListener("abort", abort, { once: true });
                reader.readAsDataURL(blob);
            });
        },
        toPublicUrl: async (source) => {
            const { toPublicMediaUrl } = await import("@workbench/services/object-storage");
            return toPublicMediaUrl(source, signal);
        },
        proxied: (url) => {
            const proxyBase = normalizeLocalProxyUrl(useConfigStore.getState().config.proxyUrl);
            return network.kind === "browser" && Boolean(proxyBase) && url.startsWith(`${proxyBase}/`);
        },
    };
}

/**
 * A script only defines main(params); parameters and tools are provided through a single object, with no loose variables injected.
 */
export async function runModelPlugin<T = unknown>(args: RunPluginArgs): Promise<T> {
    const host = createBrowserScriptHost(args.signal);
    try {
        return await runScript<T>(args, {
            ...host,
            runTextAgent: async (protocol, settings) => {
                const { runTextAgent } = await import("./text-agent");
                return runTextAgent(protocol as TextAgentProtocol, args, settings as import("./text-agent").TextAgentSettings);
            },
        });
    } catch (error) {
        if (args.tools) throw error;
        throw toModelError(error, host.proxied);
    }
}

export function getPluginAuthoringPrompt(capability: ModelCapability, modelName: string, draft: string) {
    return [
        `Write a call script for Infinite Canvas. Purpose: ${modelCapabilityLabels[capability]}, model: ${modelName}.`,
        "Only define async function main(params), which the app calls; no manual call or top-level return is needed. Keep the full parameter comments from the template and destructure params as needed; generation settings are in params.options, and helper methods are used via params.utils. Do not rely on loose global variables, do not write import statements or Markdown fences, and output only the complete source code.\nPrioritize readability in formatting: put each field of multi-field objects such as request config and request body on its own line, indent nested content by level; break long conditions and chained calls across lines, use code blocks for conditions and loops, and do not squeeze multiple fields or processing steps onto one line.",
        createCallScriptSource(capability),
        "Current source code (modify based on this)",
        draft,
    ].join("\n\n");
}

