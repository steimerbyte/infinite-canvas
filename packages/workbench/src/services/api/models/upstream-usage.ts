import type { ModelCallUpstream, ModelCallUsage } from "@infinite-canvas/shared/model-calls";

const numeric = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined);

/**
 * Token usage reported by the model service. Image, audio and video responses carry it next to the result, so the
 * host reads it from the recorded upstream responses; the newest response wins because a call may poll several times.
 */
export function upstreamUsage(upstream: readonly ModelCallUpstream[]): ModelCallUsage | undefined {
    for (let index = upstream.length - 1; index >= 0; index--) {
        const response = upstream[index].response;
        if (!response || typeof response !== "object" || !("usage" in response)) continue;
        const usage = response.usage;
        if (!usage || typeof usage !== "object") continue;
        const inputTokens = "input_tokens" in usage ? numeric(usage.input_tokens) : "prompt_tokens" in usage ? numeric(usage.prompt_tokens) : undefined;
        const outputTokens = "output_tokens" in usage ? numeric(usage.output_tokens) : "completion_tokens" in usage ? numeric(usage.completion_tokens) : undefined;
        if (inputTokens === undefined && outputTokens === undefined) continue;
        return { ...(inputTokens !== undefined && { inputTokens }), ...(outputTokens !== undefined && { outputTokens }) };
    }
    return undefined;
}
