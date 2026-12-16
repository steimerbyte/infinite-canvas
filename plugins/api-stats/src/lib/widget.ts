import { dateRange, groupByModel, summarize, type CallRecord } from "./statistics";

/** Number of most recent calls listed in the status widget panel. */
export const recentCallLimit = 5;

const numeric = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined);

/** Token usage of a call; records written before the host filled `usage` still carry it in the recorded upstream response. */
export function recordUsage(record: CallRecord) {
    if (record.usage) return record.usage;
    const upstream = record.upstream ?? [];
    for (let index = upstream.length - 1; index >= 0; index--) {
        const response: unknown = upstream[index].response;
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

/**
 * Read-only view model of the status widget: the pill shows today, the panel shows the configured period.
 * `tokens` is null when no call reported usage, so the widget never implies unknown usage as zero.
 * `images` counts the images reported by image calls in the selected period.
 */
export function statusWidgetData(records: CallRecord[], period: string, today: string) {
    const withUsage = (record: CallRecord) => ({ ...record, usage: recordUsage(record) });
    const todayRange = dateRange("today", today, today, today);
    const todayTotals = summarize(records.filter((record) => record.startedAt >= todayRange.start && record.startedAt < todayRange.end).map(withUsage));
    const range = dateRange(period, today, today, today);
    const scoped = records.filter((record) => record.startedAt >= range.start && record.startedAt < range.end).map(withUsage);
    return {
        today: {
            calls: todayTotals.total,
            failed: todayTotals.failed,
            tokens: todayTotals.usageCount ? todayTotals.inputTokens + todayTotals.outputTokens : null,
        },
        images: scoped.reduce((total, record) => total + (record.response?.images ?? 0), 0),
        totals: summarize(scoped),
        models: groupByModel(scoped),
        recent: [...scoped].sort((a, b) => b.startedAt - a.startedAt).slice(0, recentCallLimit),
    };
}
