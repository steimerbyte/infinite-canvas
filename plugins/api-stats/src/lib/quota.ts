/**
 * Plan quota of the MiniMax M Plan key behind the first channel group that has a key.
 * The local service performs the request; the browser edition has no channel key and therefore no quota.
 */
export type QuotaWindow = { usedPercent: number; totalPercent: number; status: number; endTime: number; remainsMs: number };
export type QuotaSnapshot =
    | { supported: true; fetchedAt: number; pool: string; interval: QuotaWindow; weekly: QuotaWindow }
    | { supported: true; fetchedAt: number; error: { code: string; message: string } };

const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

function readWindow(value: unknown): QuotaWindow | null {
    if (!value || typeof value !== "object") return null;
    if (!("usedPercent" in value) || !("totalPercent" in value) || !("status" in value) || !("endTime" in value) || !("remainsMs" in value)) return null;
    const usedPercent = finite(value.usedPercent);
    const totalPercent = finite(value.totalPercent);
    const status = finite(value.status);
    const endTime = finite(value.endTime);
    const remainsMs = finite(value.remainsMs);
    return usedPercent === null || totalPercent === null || status === null || endTime === null || remainsMs === null ? null : { usedPercent, totalPercent, status, endTime, remainsMs };
}

/** Returns null for unsupported providers, missing servers and malformed payloads, so the widget can hide the quota. */
export function parseQuota(value: unknown): QuotaSnapshot | null {
    if (!value || typeof value !== "object" || !("supported" in value) || value.supported !== true) return null;
    const fetchedAt = "fetchedAt" in value ? finite(value.fetchedAt) ?? Date.now() : Date.now();
    if ("error" in value && value.error && typeof value.error === "object") {
        const code = "code" in value.error ? String(value.error.code) : "";
        const message = "message" in value.error ? String(value.error.message) : "Quota request failed";
        return { supported: true, fetchedAt, error: { code, message } };
    }
    const interval = "interval" in value ? readWindow(value.interval) : null;
    const weekly = "weekly" in value ? readWindow(value.weekly) : null;
    if (!interval || !weekly) return null;
    return { supported: true, fetchedAt, pool: "pool" in value && typeof value.pool === "string" ? value.pool : "general", interval, weekly };
}

export function formatRemaining(ms: number): string {
    const minutes = Math.max(0, Math.floor(ms / 60_000));
    if (minutes < 1) return "< 1 min";
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const rest = minutes % 60;
    if (days) return `${days} d ${hours} h`;
    if (hours) return `${hours} h ${rest} min`;
    return `${rest} min`;
}

/** Status 3 means the window has no limit; status 2 means it is exhausted. */
export function quotaTone(window: QuotaWindow): "ok" | "warn" | "error" | "none" {
    if (window.status === 3) return "none";
    if (window.status === 2 || window.usedPercent >= 100) return "error";
    return window.usedPercent >= 80 ? "warn" : "ok";
}

export function quotaLabel(window: QuotaWindow): string {
    return window.status === 3 ? "No limit" : `${Math.round(window.usedPercent)}%`;
}

async function firstGroupWithKey(signal?: AbortSignal): Promise<string | null> {
    const response = await fetch("/api/channels", { signal });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const channels = Array.isArray(body) ? body : body && typeof body === "object" && "channels" in body && Array.isArray(body.channels) ? body.channels : null;
    if (!channels) return null;
    for (const channel of channels) {
        if (!channel || typeof channel !== "object" || !("groups" in channel) || !Array.isArray(channel.groups)) continue;
        for (const group of channel.groups) {
            if (group && typeof group === "object" && "hasApiKey" in group && group.hasApiKey === true && "id" in group && typeof group.id === "string") return group.id;
        }
    }
    return null;
}

export async function fetchQuota(signal?: AbortSignal, refresh = false): Promise<QuotaSnapshot | null> {
    try {
        const groupId = await firstGroupWithKey(signal);
        if (!groupId) return null;
        const response = await fetch(`/api/quota?groupId=${encodeURIComponent(groupId)}${refresh ? "&refresh=1" : ""}`, { signal });
        if (!response.ok) return null;
        return parseQuota(await response.json());
    } catch {
        return null;
    }
}
