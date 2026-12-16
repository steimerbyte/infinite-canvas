import { useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Calendar } from "@infinite-canvas/plugin-sdk/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@infinite-canvas/plugin-sdk/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@infinite-canvas/plugin-sdk/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@infinite-canvas/plugin-sdk/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@infinite-canvas/plugin-sdk/ui/alert-dialog";
import { zhCN } from "date-fns/locale";
import { FilterSelect } from "./filter-select";
import { CallDetailDialog } from "./call-detail-dialog";
import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import dayjs from "dayjs";
import { dateRange, duration, groupByDay, groupByModel, kinds, number, statuses, summarize, type CallRecord } from "../lib/statistics";
import { statistics } from "../setup";

function exportRecords(records: CallRecord[]) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `call-records-${dayjs().format("YYYY-MM-DD-HHmmss")}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function Overview({ ctx, embedded }: { ctx: PluginContext; embedded?: boolean }) {
    const { records, saving, storageError, settings } = useSyncExternalStore(statistics.subscribe, statistics.getSnapshot);
    const [period, setPeriod] = useState<string>(settings.defaultPeriod);
    const today = dayjs().format("YYYY-MM-DD");
    const [from, setFrom] = useState(today);
    const [until, setUntil] = useState(today);
    const [range, setRange] = useState<{ from: Date | undefined; to?: Date }>({ from: dayjs(today).toDate(), to: dayjs(today).toDate() });
    const [kind, setKind] = useState("");
    const [channel, setChannel] = useState("");
    const [model, setModel] = useState("");
    const [status, setStatus] = useState("");
    const [page, setPage] = useState(0);
    const [tab, setTab] = useState("records");
    const [openFilter, setOpenFilter] = useState<string | null>(null);
    const [detailRecord, setDetailRecord] = useState<CallRecord | null>(null);
    function changeOpenFilter(filter: string, open: boolean) {
        setOpenFilter((current) => open ? filter : current === filter ? null : current);
    }
    const { start, end } = dateRange(period, today, from, until);
    const filtered = useMemo(() => records.filter((record) => record.startedAt >= start && record.startedAt < end && (!kind || record.kind === kind) && (!channel || record.channelId === channel) && (!model || record.model === model) && (!status || record.status === status)), [records, start, end, kind, channel, model, status]);
    const totals = useMemo(() => summarize(filtered), [filtered]);
    const groups = useMemo(() => tab === "models" ? groupByModel(filtered) : [], [filtered, tab]);
    const days = useMemo(() => tab === "days" ? groupByDay(filtered) : [], [filtered, tab]);
    const channels = useMemo(() => [...new Map(records.filter((record) => record.channelId).map((record) => [record.channelId!, record.channelName])).entries()], [records]);
    const models = useMemo(() => [...new Set(records.filter((record) => !channel || record.channelId === channel).map((record) => record.model))], [records, channel]);
    const count = tab === "records" ? filtered.length : tab === "days" ? days.length : groups.length;
    const currentPage = Math.min(page, Math.max(0, Math.ceil(count / 20) - 1));
    const offset = currentPage * 20;
    const actions = (
        <div className="api-stats-actions">
            <Button variant="outline" size="sm" disabled={!filtered.length} onClick={() => exportRecords(filtered)}>Export filtered records ({number.format(filtered.length)})</Button>
            <AlertDialog><AlertDialogTrigger asChild><Button variant="ghost" size="sm" disabled={!records.length || saving}>Clear records</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Clear all call records?</AlertDialogTitle><AlertDialogDescription>This cannot be undone; plugin settings will be preserved.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => { void statistics.clear(); setPage(0); }}>Clear all</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
        </div>
    );
    return <div className={embedded ? "api-stats api-stats-embedded" : "api-stats"}>
        {embedded ? null : <header className="api-stats-header"><h1>Call Statistics</h1>{actions}</header>}
        {!settings.recordingEnabled ? <p className="api-stats-paused">Recording of new calls is paused; resume it in the plugin settings.</p> : null}
        <div className="api-stats-filters">
            <FilterSelect label="Time range" open={openFilter === "period"} onOpenChange={(open) => changeOpenFilter("period", open)} value={period} onChange={(value) => { setPeriod(value); setPage(0); }} options={[{ value: "today", label: "Today" }, { value: "week", label: "Last 7 days" }, { value: "month", label: "Last 30 days" }, { value: "all", label: "All time" }, { value: "custom", label: "Custom dates" }]} />
            {period === "custom" ? <Popover open={openFilter === "date"} onOpenChange={(open) => changeOpenFilter("date", open)}><PopoverTrigger asChild><Button variant="outline">{from} to {until}</Button></PopoverTrigger><PopoverContent align="start" className="api-stats-date-popup"><Calendar mode="range" locale={zhCN} selected={range} onSelect={(value) => { setRange(value!); if (value?.from && value.to) { setFrom(dayjs(value.from).format("YYYY-MM-DD")); setUntil(dayjs(value.to).format("YYYY-MM-DD")); setPage(0); } }} required /></PopoverContent></Popover> : null}
            <FilterSelect label="Call type" open={openFilter === "kind"} onOpenChange={(open) => changeOpenFilter("kind", open)} value={kind} onChange={(value) => { setKind(value); setPage(0); }} options={[{ value: "", label: "All types" }, ...Object.entries(kinds).filter(([value]) => value !== "video-query").map(([value, label]) => ({ value, label }))]} />
            <FilterSelect label="Call channel" open={openFilter === "channel"} onOpenChange={(open) => changeOpenFilter("channel", open)} value={channel} onChange={(value) => { setChannel(value); setModel(""); setPage(0); }} options={[{ value: "", label: "All channels" }, ...channels.map(([value, label]) => ({ value, label: label! }))]} />
            <FilterSelect label="Call model" open={openFilter === "model"} onOpenChange={(open) => changeOpenFilter("model", open)} value={model} onChange={(value) => { setModel(value); setPage(0); }} options={[{ value: "", label: "All models" }, ...models.map((value) => ({ value, label: value }))]} />
            <FilterSelect label="Call status" open={openFilter === "status"} onOpenChange={(open) => changeOpenFilter("status", open)} value={status} onChange={(value) => { setStatus(value); setPage(0); }} options={[{ value: "", label: "All statuses" }, ...Object.entries(statuses).map(([value, label]) => ({ value, label }))]} />
            {embedded ? actions : null}
        </div>
        <div className="api-stats-summary">
            <div><p className="api-stats-caption">Calls</p><p className="api-stats-value">{number.format(totals.total)}</p><p className="api-stats-meta">{totals.running} running · {totals.failed} failed</p></div>
            <div><p className="api-stats-caption">Success rate</p><p className="api-stats-value">{totals.successRate === null ? "—" : `${number.format(totals.successRate * 100)}%`}</p><p className="api-stats-meta">{totals.success} succeeded · {totals.cancelled} cancelled</p></div>
            <div><p className="api-stats-caption">Average duration</p><p className="api-stats-value">{duration(totals.averageMs)}</p><p className="api-stats-meta" title="95% of completed calls take no longer than this">P95 duration {duration(totals.p95Ms)}</p></div>
            <div><p className="api-stats-caption">Token usage</p><p className="api-stats-value">{totals.usageCount ? number.format(totals.inputTokens + totals.outputTokens) : "—"}</p><p className="api-stats-meta">{totals.usageCount ? `Input ${totals.inputUsageCount ? number.format(totals.inputTokens) : "—"} · Output ${totals.outputUsageCount ? number.format(totals.outputTokens) : "—"}` : "No usage reported yet"}</p></div>
        </div>
        {totals.interrupted ? <p className="api-stats-note">{totals.interrupted} calls have unconfirmed results and are excluded from the success rate. Check generation records for the outcome.</p> : null}
        {storageError ? <div role="alert" className="api-stats-error"><span>Call records could not be saved and may be lost if the page is closed.</span><Button variant="outline" size="sm" disabled={saving || ctx.signal.aborted} onClick={() => void statistics.save()}>Retry save</Button></div> : null}
        <Tabs value={tab} onValueChange={(value) => { setTab(value); setPage(0); }}><TabsList variant="line" className="api-stats-tabs"><TabsTrigger value="records">Call records</TabsTrigger><TabsTrigger value="days">By day</TabsTrigger><TabsTrigger value="models">By model</TabsTrigger></TabsList></Tabs>
        {!count ? <div className="api-stats-empty">{records.length ? "No matching call records" : "No call records yet. They will appear here after you use a model."}</div>
            : tab === "records" ? <Table><TableHeader><TableRow><TableHead>Model / Channel</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead><TableHead>Start time</TableHead><TableHead>Duration</TableHead><TableHead>Token input / output</TableHead><TableHead>Details</TableHead></TableRow></TableHeader><TableBody>
                {filtered.slice(offset, offset + 20).map((record) => <TableRow key={record.id}>
                    <TableCell><p className="api-stats-model-name">{record.model}</p><p className="api-stats-meta">{[record.channelName, record.groupName].filter(Boolean).join(" · ")}</p>{record.status === "failed" && record.errorMessage ? <p className="api-stats-meta api-stats-error-text" title={record.errorMessage}>{record.errorMessage}{record.errorCode ? ` (${record.errorCode})` : ""}</p> : null}</TableCell>
                    <TableCell>{kinds[record.kind]}</TableCell><TableCell><span className="api-stats-status">{statuses[record.status]}</span></TableCell><TableCell>{dayjs(record.startedAt).format("YYYY-MM-DD HH:mm:ss")}</TableCell><TableCell>{duration(record.durationMs)}</TableCell><TableCell>{record.usage?.inputTokens === undefined ? "—" : number.format(record.usage.inputTokens)} / {record.usage?.outputTokens === undefined ? "—" : number.format(record.usage.outputTokens)}</TableCell>
                    <TableCell><Button type="button" variant="ghost" size="xs" onClick={() => setDetailRecord(record)}>View</Button></TableCell>
                </TableRow>)}
            </TableBody></Table> : tab === "days" ? <Table><TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Calls</TableHead><TableHead>Failed</TableHead><TableHead>Success rate</TableHead><TableHead>Known tokens</TableHead></TableRow></TableHeader><TableBody>
                {days.slice(offset, offset + 20).map((day) => <TableRow key={day.date}><TableCell><Button variant="link" size="sm" onClick={() => { setPeriod("custom"); setFrom(day.date); setUntil(day.date); setRange({ from: dayjs(day.date).toDate(), to: dayjs(day.date).toDate() }); setTab("records"); setPage(0); }}>{day.date}</Button></TableCell><TableCell>{day.total}</TableCell><TableCell>{day.failed}</TableCell><TableCell>{day.successRate === null ? "—" : `${number.format(day.successRate * 100)}%`}</TableCell><TableCell>{day.usageCount ? number.format(day.inputTokens + day.outputTokens) : "—"}</TableCell></TableRow>)}
            </TableBody></Table> : <Table><TableHeader><TableRow><TableHead>Model / Channel</TableHead><TableHead>Calls</TableHead><TableHead>Success rate</TableHead><TableHead>Average duration</TableHead><TableHead>P95 duration</TableHead></TableRow></TableHeader><TableBody>
                {groups.slice(offset, offset + 20).map((group) => <TableRow key={group.key}><TableCell><p className="api-stats-model-name">{group.model}</p><p className="api-stats-meta">{[group.channelName, group.groupName].filter(Boolean).join(" · ")}</p></TableCell><TableCell>{group.total}</TableCell><TableCell>{group.successRate === null ? "—" : `${number.format(group.successRate * 100)}%`}</TableCell><TableCell>{duration(group.averageMs)}</TableCell><TableCell>{duration(group.p95Ms)}</TableCell></TableRow>)}
            </TableBody></Table>}
        {count > 20 ? <nav aria-label="Statistics pagination" className="api-stats-pagination"><Button variant="outline" size="sm" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</Button><span className="api-stats-caption">{currentPage + 1} / {Math.ceil(count / 20)}</span><Button variant="outline" size="sm" disabled={offset + 20 >= count} onClick={() => setPage(currentPage + 1)}>Next</Button></nav> : null}
        <CallDetailDialog record={detailRecord} onClose={() => setDetailRecord(null)} />
    </div>;
}
