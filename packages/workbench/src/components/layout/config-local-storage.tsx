import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { CircleAlert, FolderOpen, LoaderCircle, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { StorageUsage } from "@infinite-canvas/shared/storage-inspection";
import { storageInspection } from "@workbench/services/storage-inspection/runtime";
import { formatStorageBytes } from "@workbench/lib/local-storage-utils";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { ChannelRemoveConfirmation } from "./channel-remove-confirmation";
import "./config-network.css";
import "./config-local-storage.css";

const assetCategories = new Set(["images", "media", "previews", "library"]);
const assetColor = "var(--fd-highlight)";
const otherColor = "var(--fd-label)";

export function ConfigLocalStorage({ signal }: { signal: AbortSignal }) {
    const [usage, setUsage] = useState<StorageUsage | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const reading = useRef<AbortSignal | null>(null);

    const refresh = useCallback(async () => {
        if (signal.aborted || reading.current === signal) return;
        reading.current = signal;
        setLoading(true);
        setError("");
        try {
            const result = await storageInspection.usage();
            if (!signal.aborted) setUsage(result);
        } catch (reason) {
            console.error("Failed to read local storage usage", reason);
            if (!signal.aborted) setError("Unable to read storage usage right now. Click \"Refresh stats\" to try again.");
        } finally {
            if (reading.current === signal) reading.current = null;
            if (!signal.aborted) setLoading(false);
        }
    }, [signal]);

    async function cleanup() {
        try {
            const { files, bytes } = await storageInspection.cleanup();
            toast.success(files ? `Cleaned up ${files} unused files, freeing ${formatStorageBytes(bytes)}.` : "No files to clean up.", workbenchMessageOptions.success);
        } catch (reason) {
            console.error("Failed to clean up unused files", reason);
            toast.error("Failed to clean up unused files. Please try again later.", workbenchMessageOptions.error);
        }
        await refresh();
    }

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const contentBytes = usage?.contentBytes ?? 0;
    const assetBytes = usage ? usage.categories.filter((category) => assetCategories.has(category.id)).reduce((total, category) => total + category.bytes, 0) : 0;
    const otherBytes = Math.max(0, contentBytes - assetBytes);
    const assetPercent = contentBytes > 0 ? (assetBytes / contentBytes) * 100 : 0;
    const otherPercent = 100 - assetPercent;
    const parts = [
        { label: "Assets", bytes: assetBytes, percent: assetPercent, color: assetColor },
        { label: "Other", bytes: otherBytes, percent: otherPercent, color: otherColor },
    ];
    const metrics = usage ? [
        { label: "Storage used", value: usage.contentBytes, total: null },
        { label: "Used", value: usage.usedBytes, total: usage.totalBytes },
        { label: "Available", value: usage.availableBytes, total: null },
    ] : [];

    return (
        <div className="storage-overview settings-network space-y-4" aria-busy={loading}>
            {error && <div role="alert" className="storage-usage-error flex items-center gap-2 rounded-none border border-error-border bg-error-soft px-3 py-2 text-sm text-error"><CircleAlert aria-hidden className="size-4 shrink-0" />{error}</div>}
            {!usage && loading ? (
                <div role="status" className="flex min-h-64 flex-col items-center justify-center gap-2 text-sm text-muted-foreground"><LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" />Calculating storage usage</div>
            ) : usage ? (
                <section className="rounded-none border border-border bg-surface p-5 sm:p-6" aria-label="Asset usage">
                    <div className="flex items-center justify-between gap-4">
                        <h3 className="m-0 font-heading text-lg font-light">Asset usage</h3>
                        <div className="flex items-center gap-1">
                            {storageInspection.openFolder && <Button type="button" variant="ghost" onClick={() => void storageInspection.openFolder!()}><FolderOpen aria-hidden className="size-3.5" />Open storage folder</Button>}
                            <ChannelRemoveConfirmation question="Clean up unused files?" description="This deletes images and audio/video not used by canvases, assets, generation records, chats, or plugins. Files referenced by undo records of deleted content may no longer be recoverable." onConfirm={cleanup}>
                                <Button type="button" variant="ghost" disabled={loading}><Trash2 aria-hidden className="size-3.5" />Clean up unused files</Button>
                            </ChannelRemoveConfirmation>
                            <Button type="button" variant="ghost" aria-busy={loading} aria-disabled={loading} onClick={() => void refresh()}>
                                {loading ? <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" /> : <RefreshCw aria-hidden className="size-3.5" />}Refresh stats
                            </Button>
                        </div>
                    </div>
                    <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-6">
                        <div className="size-36 shrink-0 sm:size-40">
                            <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={`Assets ${formatStorageBytes(assetBytes)}, ${formatStoragePercent(assetPercent)}; other ${formatStorageBytes(otherBytes)}, ${formatStoragePercent(otherPercent)}`}>
                                <circle cx="60" cy="60" r="50" fill="none" stroke="var(--fd-well)" strokeWidth="16" />
                                {contentBytes > 0 && <>
                                    <circle cx="60" cy="60" r="50" pathLength="100" fill="none" stroke={assetColor} strokeWidth="16" strokeDasharray={`${assetPercent} ${100 - assetPercent}`} />
                                    <circle cx="60" cy="60" r="50" pathLength="100" fill="none" stroke={otherColor} strokeWidth="16" strokeDasharray={`${otherPercent} ${100 - otherPercent}`} strokeDashoffset={-assetPercent} />
                                </>}
                            </svg>
                        </div>
                        <div className="w-full min-w-0 flex-1 space-y-3 sm:w-56 sm:flex-none">
                            {parts.map((part) => (
                                <div key={part.label} className="flex items-center gap-2 text-sm">
                                    <span className="size-2 shrink-0 rounded-none" style={{ background: part.color }} />
                                    <span>{part.label}</span>
                                    <span className="fd-nums ml-auto font-medium">{formatStorageBytes(part.bytes)}</span>
                                    <span className="fd-nums w-14 text-right text-xs text-muted-foreground">{formatStoragePercent(part.percent)}</span>
                                </div>
                            ))}
                        </div>
                        <div className="grid w-full gap-4 border-t border-border pt-5 lg:ml-auto lg:w-auto lg:shrink-0 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
                            {metrics.map((metric) => (
                                <div key={metric.label} className="min-w-0">
                                    <div className="fd-micro text-label">{metric.label}</div>
                                    <div className="mt-0.5 flex items-baseline gap-1.5">
                                        <span className="fd-nums font-heading text-2xl font-light tracking-tight text-foreground">{metric.value === null ? "—" : formatStorageBytes(metric.value)}</span>
                                        {metric.value !== null && metric.total !== null && <span className="fd-nums text-xs text-muted-foreground">/ {formatStorageBytes(metric.total)}</span>}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            ) : null}
        </div>
    );
}

function formatStoragePercent(percent: number) {
    if (percent > 0 && percent < 0.01) return "< 0.01%";
    return `${percent.toFixed(2)}%`;
}
