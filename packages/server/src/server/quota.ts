import type { Express } from "express";
import { z } from "zod";
import type { FsStorage } from "../storage/fs-storage.js";
import { findChannelGroup } from "../models/channels.js";
import { logger } from "../utils/logger.js";

/**
 * MiniMax M Plan quota endpoint. It reports the used percentage of the 5-hour and the weekly window directly,
 * so no local accounting is needed. Other providers expose no comparable endpoint.
 */
const QUOTA_HOSTS: Record<string, true> = { "api.minimax.io": true, "api.minimaxi.com": true, "api.minimaxi.io": true };
const QUOTA_PATH = "/backend/account/token_plan/remains_percent";
const QUOTA_CACHE_MS = 30_000;
const QUOTA_TIMEOUT_MS = 15_000;

const percent = z.string().regex(/^\d+(?:\.\d+)?%$/);
const baseResponseSchema = z.object({ status_code: z.number().int(), status_msg: z.string().optional() }).passthrough();
const quotaResponseSchema = z.object({
    model_remains: z.array(z.object({
        model_name: z.string(),
        current_interval_used_percent: percent, current_interval_total_percent: percent, current_interval_status: z.number().int(), end_time: z.number(), remains_time: z.number(),
        current_weekly_used_percent: percent, current_weekly_total_percent: percent, current_weekly_status: z.number().int(), weekly_end_time: z.number(), weekly_remains_time: z.number(),
    }).passthrough()).min(1),
    base_resp: baseResponseSchema,
}).passthrough();

export type QuotaWindow = { usedPercent: number; totalPercent: number; status: number; endTime: number; remainsMs: number };
export type QuotaSnapshot =
    | { supported: true; fetchedAt: number; pool: string; interval: QuotaWindow; weekly: QuotaWindow }
    | { supported: true; fetchedAt: number; error: { code: string; message: string } }
    | { supported: false; reason: "provider" | "key" | "group" };

const toPercent = (value: string) => Number.parseFloat(value);

async function readQuota(origin: string, apiKey: string): Promise<QuotaSnapshot> {
    const fetchedAt = Date.now();
    const response = await fetch(`${origin}${QUOTA_PATH}`, { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }, signal: AbortSignal.timeout(QUOTA_TIMEOUT_MS) });
    const body: unknown = await response.json().catch(() => undefined);
    const base = baseResponseSchema.safeParse(body && typeof body === "object" && "base_resp" in body ? body.base_resp : undefined);
    if (base.success && base.data.status_code !== 0) return { supported: true, fetchedAt, error: { code: String(base.data.status_code), message: base.data.status_msg || "Quota request rejected" } };
    const parsed = quotaResponseSchema.safeParse(body);
    if (!parsed.success) return { supported: true, fetchedAt, error: { code: "RESPONSE", message: `Unexpected quota response (HTTP ${response.status})` } };
    const pool = parsed.data.model_remains[0];
    return {
        supported: true,
        fetchedAt,
        pool: pool.model_name,
        interval: { usedPercent: toPercent(pool.current_interval_used_percent), totalPercent: toPercent(pool.current_interval_total_percent), status: pool.current_interval_status, endTime: pool.end_time, remainsMs: pool.remains_time },
        weekly: { usedPercent: toPercent(pool.current_weekly_used_percent), totalPercent: toPercent(pool.current_weekly_total_percent), status: pool.current_weekly_status, endTime: pool.weekly_end_time, remainsMs: pool.weekly_remains_time },
    };
}

/** Serves the plan quota of one channel group; the channel key never leaves the local service. */
export function mountQuota(app: Express, storage: FsStorage) {
    const cache = new Map<string, { at: number; value: QuotaSnapshot }>();
    app.get("/api/quota", async (req, res) => {
        const groupId = z.string().min(1).safeParse(req.query.groupId);
        if (!groupId.success) return void res.status(400).json({ supported: false, reason: "group" } satisfies QuotaSnapshot);
        const cached = cache.get(groupId.data);
        if (cached && req.query.refresh !== "1" && Date.now() - cached.at < QUOTA_CACHE_MS) return void res.json(cached.value);
        let snapshot: QuotaSnapshot;
        try {
            const { channel, group } = await findChannelGroup(storage, groupId.data);
            const base = new URL(channel.baseUrl);
            if (QUOTA_HOSTS[base.hostname] !== true) snapshot = { supported: false, reason: "provider" };
            else if (!group.apiKey) snapshot = { supported: false, reason: "key" };
            else snapshot = await readQuota(base.origin, group.apiKey);
        } catch (error) {
            const missing = error instanceof Error && error.message === "MODEL_CONFIG_MISSING";
            if (!missing) logger.warn("Quota request failed", { name: error instanceof Error ? error.name : "Error" });
            snapshot = missing ? { supported: false, reason: "group" } : { supported: true, fetchedAt: Date.now(), error: { code: "NETWORK", message: error instanceof Error ? error.message : "Quota request failed" } };
        }
        cache.set(groupId.data, { at: Date.now(), value: snapshot });
        res.json(snapshot);
    });
}
