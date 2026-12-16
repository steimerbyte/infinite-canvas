/**
 * Token usage returned by a single model request; fields not provided remain unknown.
 */
export type AgentTokenUsage = {
    /**
     * Total input tokens, including cache hits.
     */
    inputTokens: number | undefined;
    /**
     * Total output tokens, including reasoning.
     */
    outputTokens: number | undefined;
    /**
     * Reasoning tokens within the output.
     */
    reasoningTokens: number | undefined;
    /**
     * Input tokens served from cache.
     */
    cacheReadTokens: number | undefined;
};

/**
 * Aggregated usage for requests returned so far; if any request is missing a field, do not treat a partial total as complete.
 */
export function getAgentUsage(usages: AgentTokenUsage[]) {
    const totals = Object.fromEntries((["inputTokens", "outputTokens", "reasoningTokens", "cacheReadTokens"] as const).map((key) => [
        key,
        usages.length && usages.every((usage) => usage[key] !== undefined) ? usages.reduce((sum, usage) => sum + usage[key]!, 0) : undefined,
    ])) as AgentTokenUsage;
    const cacheHitRate = totals.inputTokens !== undefined && totals.inputTokens > 0 && totals.cacheReadTokens !== undefined
        ? totals.cacheReadTokens / totals.inputTokens * 100
        : undefined;
    return { ...totals, cacheHitRate };
}
