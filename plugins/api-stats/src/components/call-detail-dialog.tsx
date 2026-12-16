import { useState } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@infinite-canvas/plugin-sdk/ui/tabs";
import dayjs from "dayjs";
import { duration, kinds, number, statuses, type CallRecord } from "../lib/statistics";

type DetailTab = "request" | "upstream" | "response";

export function CallDetailDialog({ record, onClose }: { record: CallRecord | null; onClose: () => void }) {
    return (
        <Dialog open={Boolean(record)} onOpenChange={(open) => { if (!open) onClose(); }}>
            <DialogContent className="api-stats-detail-dialog z-[1200]" overlayClassName="z-[1190]">
                {record ? <CallDetail key={record.id} record={record} /> : null}
            </DialogContent>
        </Dialog>
    );
}

function CallDetail({ record }: { record: CallRecord }) {
    // Open the actual request tab by default when available; most useful for troubleshooting parameters.
    const [tab, setTab] = useState<DetailTab>(record.upstream?.length ? "upstream" : "request");
    const [copied, setCopied] = useState<DetailTab>();
    const value = tab === "request" ? record.request : tab === "upstream" ? (record.upstream?.length ? record.upstream : undefined) : record.response;
    const emptyText = tab === "upstream"
        ? ["text", "chat", "summary"].includes(record.kind) ? "Text and chat calls do not record the actual request." : record.upstream ? "The call failed before sending, so no request was sent to the model service; see the error above." : record.status === "running" ? "The actual request will be shown when the call completes." : "This record has no saved actual request; it may be an old record from before an update, or payload recording may be disabled in the plugin settings."
        : `This record has no saved ${tab === "request" ? "request parameters" : "response content"}; it may be an old record or payload recording may be disabled in the plugin settings.`;
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(JSON.stringify(value, null, 2));
            setCopied(tab);
            setTimeout(() => setCopied((current) => current === tab ? undefined : current), 1500);
        } catch { /* Keep the text selectable manually when the clipboard is unavailable */ }
    };
    return <>
        <DialogHeader>
            <DialogTitle>Call Details</DialogTitle>
            <DialogDescription>{kinds[record.kind]} · {record.model} · {statuses[record.status]}</DialogDescription>
        </DialogHeader>
        <dl className="api-stats-detail-meta">
            <DetailTerm label="Channel / Group">{record.channelName || record.channelId || "—"}{record.groupName ? ` · ${record.groupName}` : ""}</DetailTerm>
            <DetailTerm label="Start time">{dayjs(record.startedAt).format("YYYY-MM-DD HH:mm:ss")}</DetailTerm>
            <DetailTerm label="Duration">{duration(record.durationMs)}</DetailTerm>
            <DetailTerm label="Token">{record.usage?.inputTokens === undefined && record.usage?.outputTokens === undefined ? "—" : `Input ${record.usage?.inputTokens === undefined ? "—" : number.format(record.usage.inputTokens)} / Output ${record.usage?.outputTokens === undefined ? "—" : number.format(record.usage.outputTokens)}`}</DetailTerm>
            {record.errorCode || record.errorMessage ? <DetailTerm label="Error"><span className="api-stats-error-text" title={record.errorMessage}>{record.errorMessage || "—"}{record.errorCode ? ` (${record.errorCode})` : ""}</span></DetailTerm> : null}
        </dl>
        <div className="api-stats-detail-tabs">
            <Tabs value={tab} onValueChange={(next) => setTab(next as DetailTab)}>
                <TabsList variant="line">
                    <TabsTrigger value="request">Request Parameters</TabsTrigger>
                    <TabsTrigger value="upstream">Actual Request{record.upstream?.length ? ` ${record.upstream.length}` : ""}</TabsTrigger>
                    <TabsTrigger value="response">Response</TabsTrigger>
                </TabsList>
            </Tabs>
            {value ? <Button type="button" variant="ghost" size="xs" onClick={() => void copy()}>{copied === tab ? "Copied" : "Copy"}</Button> : null}
        </div>
        {value ? <pre className="api-stats-detail-pre">{JSON.stringify(value, null, 2)}</pre> : <p className="api-stats-caption">{emptyText}</p>}
    </>;
}

function DetailTerm({ label, children }: { label: string; children: React.ReactNode }) {
    return <><dt>{label}</dt><dd>{children}</dd></>;
}
