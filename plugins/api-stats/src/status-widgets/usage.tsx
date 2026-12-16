import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@infinite-canvas/plugin-sdk/ui/table";
import type { PluginContext, PluginStatusWidget } from "@infinite-canvas/plugin-sdk";
import dayjs from "dayjs";
import { duration, number, statuses } from "../lib/statistics";
import { fetchQuota, formatRemaining, quotaLabel, quotaTone, type QuotaSnapshot, type QuotaWindow } from "../lib/quota";
import { statusWidgetData } from "../lib/widget";
import { statisticsPage } from "../pages/statistics";
import { statistics } from "../setup";

const periodTitles: Record<string, string> = { today: "Today", week: "Last 7 days", month: "Last 30 days", all: "All time" };
const quotaRefreshMs = 60_000;

/** Plugins have no router handle; the host router follows the history change announced through popstate, and keeps its own entry index in the history state. */
function openStatisticsPage() {
    const { idx } = (window.history.state ?? {}) as { idx?: number };
    window.history.pushState({ idx: typeof idx === "number" ? idx + 1 : 0 }, "", `/extensions/${encodeURIComponent(statisticsPage.id)}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
}

function QuotaRow({ label, window }: { label: string; window: QuotaWindow }) {
    const limited = window.status !== 3;
    return <div className="api-stats-widget-quota-row" data-tone={quotaTone(window)}>
        <span>{label}</span>
        <span className="api-stats-widget-quota-value">{quotaLabel(window)}</span>
        <div className="api-stats-widget-quota-bar" role="progressbar" aria-label={`${label} used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={limited ? Math.round(window.usedPercent) : undefined}><div style={{ width: `${Math.min(100, Math.max(0, window.usedPercent))}%` }} /></div>
        <span className="api-stats-widget-meta">resets in {formatRemaining(window.remainsMs)}</span>
    </div>;
}

function UsageStatusWidget({ ctx }: { ctx: PluginContext }) {
    const { records, settings } = useSyncExternalStore(statistics.subscribe, statistics.getSnapshot);
    const [open, setOpen] = useState(false);
    const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
    const panelId = useId();
    const today = dayjs().format("YYYY-MM-DD");
    const data = useMemo(() => statusWidgetData(records, settings.defaultPeriod, today), [records, settings.defaultPeriod, today]);
    const refreshQuota = useCallback((refresh = false) => { void fetchQuota(ctx.signal, refresh).then(setQuota); }, [ctx.signal]);
    useEffect(() => {
        refreshQuota();
        const timer = window.setInterval(() => refreshQuota(), quotaRefreshMs);
        return () => window.clearInterval(timer);
    }, [refreshQuota]);
    const afterCall = useRef<number | undefined>(undefined);
    useEffect(() => {
        const release = ctx.on("model.call.finished", () => {
            window.clearTimeout(afterCall.current);
            afterCall.current = window.setTimeout(() => refreshQuota(true), 2000);
        });
        return () => { release(); window.clearTimeout(afterCall.current); };
    }, [ctx, refreshQuota]);
    if (ctx.signal.aborted) return null;
    const { totals } = data;
    return <div className="api-stats-widget" onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>
        {open ? <section id={panelId} aria-label="API usage" className="api-stats-widget-panel">
            {quota ? <>
                <h3>Plan quota</h3>
                {"error" in quota ? <p className="api-stats-widget-empty">Quota unavailable: {quota.error.message}{quota.error.code ? ` (${quota.error.code})` : ""}</p>
                    : <div className="api-stats-widget-quota"><QuotaRow label="5-hour window" window={quota.interval} /><QuotaRow label="Weekly" window={quota.weekly} /></div>}
            </> : null}
            <h3>{periodTitles[settings.defaultPeriod] ?? periodTitles.all}</h3>
            <dl className="api-stats-widget-totals">
                <dt>Calls</dt><dd>{number.format(totals.total)}</dd>
                <dt>Images generated</dt><dd>{number.format(data.images)}</dd>
                <dt>Succeeded / failed / cancelled</dt><dd>{number.format(totals.success)} / {number.format(totals.failed)} / {number.format(totals.cancelled)}</dd>
                <dt>Success rate</dt><dd>{totals.successRate === null ? "—" : `${number.format(totals.successRate * 100)}%`}</dd>
                <dt>Average / P95 duration</dt><dd>{duration(totals.averageMs)} / {duration(totals.p95Ms)}</dd>
                <dt>Input / output tokens</dt><dd>{totals.inputUsageCount ? number.format(totals.inputTokens) : "—"} / {totals.outputUsageCount ? number.format(totals.outputTokens) : "—"}</dd>
            </dl>
            <h3>By model</h3>
            {data.models.length ? <Table><TableHeader><TableRow><TableHead>Model</TableHead><TableHead>Calls</TableHead><TableHead>Success</TableHead><TableHead>Tokens</TableHead></TableRow></TableHeader><TableBody>
                {data.models.map((group) => <TableRow key={group.key}>
                    <TableCell><span className="api-stats-widget-model">{group.model}</span>{group.channelName ? <span className="api-stats-widget-meta"> · {group.channelName}</span> : null}</TableCell>
                    <TableCell>{number.format(group.total)}</TableCell>
                    <TableCell>{number.format(group.success)} · {group.successRate === null ? "—" : `${number.format(group.successRate * 100)}%`}</TableCell>
                    <TableCell>{group.usageCount ? number.format(group.inputTokens + group.outputTokens) : "—"}</TableCell>
                </TableRow>)}
            </TableBody></Table> : <p className="api-stats-widget-empty">No calls in this period.</p>}
            <h3>Latest calls</h3>
            {data.recent.length ? <Table><TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Model</TableHead><TableHead>Status</TableHead><TableHead>Duration</TableHead></TableRow></TableHeader><TableBody>
                {data.recent.map((record) => <TableRow key={record.id}>
                    <TableCell>{dayjs(record.startedAt).format("HH:mm:ss")}</TableCell>
                    <TableCell>{record.model}</TableCell>
                    <TableCell>{statuses[record.status]}</TableCell>
                    <TableCell>{duration(record.durationMs)}</TableCell>
                </TableRow>)}
            </TableBody></Table> : <p className="api-stats-widget-empty">No calls in this period.</p>}
            {settings.showInSidebar ? <div className="api-stats-widget-actions"><Button type="button" variant="outline" size="sm" onClick={openStatisticsPage}>Open statistics</Button></div> : null}
        </section> : null}
        <button type="button" title="API usage" className="api-stats-widget-pill" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen((value) => !value)}>
            {quota && "interval" in quota ? <><span>5h {quotaLabel(quota.interval)}</span><span>week {quotaLabel(quota.weekly)}</span></> : null}
            <span>{number.format(data.today.calls)} calls</span>
            <span>{data.today.tokens === null ? "—" : number.format(data.today.tokens)} tokens</span>
            <span>{number.format(data.today.failed)} failed</span>
        </button>
    </div>;
}

export const usageWidget: PluginStatusWidget = { id: "api-stats:usage", title: "API usage", Content: UsageStatusWidget };
