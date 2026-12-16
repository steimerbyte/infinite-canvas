import localforage from "localforage";
import { abortReason, createAbortError, isAbortError, type SchedulerPriority } from "./scheduler";
import { isWorkerRenderingSupported, runWorkerJob } from "./worker-bridge";
import { createImageThumbnailOnMainThread } from "../../image-thumbnail";

export const MID_TIER_EDGES = [1536, 2048, 3072] as const;
export type MidTierEdge = (typeof MID_TIER_EDGES)[number];

export const MID_TIER_MAX_BYTES = 200 * 1024 * 1024;
export const EDITOR_STAGE_EDGE: MidTierEdge = 3072;
export const TIER_CACHE_PREFIX = "tier:v1:";

const TIER_INDEX_KEY = "__tier_index_v1__";
const TIER_CACHE_DB = "infinite-canvas-tiers";
const TIER_CACHE_STORE = "tiers";

export function tierCacheKey(storageKey: string, edge: number) {
    return `${TIER_CACHE_PREFIX}${storageKey}:${edge}`;
}

/**
 * Picks the smallest mid tier that still satisfies the 0.9 served/needed threshold
 * (same threshold as selectTier); returns the largest tier for extreme zoom.
 */
export function selectMidTierEdge(neededEdge: number, naturalEdge?: number): MidTierEdge | undefined {
    if (!Number.isFinite(neededEdge) || neededEdge <= 0) return undefined;
    if (naturalEdge !== undefined && Number.isFinite(naturalEdge) && naturalEdge > 0 && naturalEdge <= MID_TIER_EDGES[0]) return undefined;
    const target = neededEdge * 0.9;
    for (const edge of MID_TIER_EDGES) if (edge >= target) return edge;
    return MID_TIER_EDGES[MID_TIER_EDGES.length - 1];
}

export type TierIndexEntry = { bytes: number; lastUsed: number };

/** Pure byte-bounded LRU metadata index for cached image tiers. */
export class TierLruIndex {
    private entries = new Map<string, TierIndexEntry>();
    private totalBytes = 0;
    private tick = 0;
    private readonly maxBytes: number;

    constructor(maxBytes = MID_TIER_MAX_BYTES) {
        this.maxBytes = Math.max(0, maxBytes);
    }

    get size() {
        return this.entries.size;
    }

    get bytes() {
        return this.totalBytes;
    }

    get maxByteCount() {
        return this.maxBytes;
    }

    has(key: string) {
        return this.entries.has(key);
    }

    snapshot(): Record<string, TierIndexEntry> {
        return Object.fromEntries([...this.entries.entries()].map(([key, entry]) => [key, { ...entry }]));
    }

    load(raw: unknown) {
        this.entries.clear();
        this.totalBytes = 0;
        this.tick = 0;
        if (!raw || typeof raw !== "object") return;
        // Persisted JSON boundary: validate each entry's byte/timestamp fields before loading it.
        const stored: Record<string, unknown> = raw as Record<string, unknown>;
        for (const [key, value] of Object.entries(stored)) {
            if (!value || typeof value !== "object" || !("bytes" in value) || typeof value.bytes !== "number" || !Number.isFinite(value.bytes) || value.bytes < 0) continue;
            const lastUsed = "lastUsed" in value && typeof value.lastUsed === "number" && Number.isFinite(value.lastUsed) ? value.lastUsed : 0;
            this.entries.set(key, { bytes: value.bytes, lastUsed });
            this.totalBytes += value.bytes;
            if (lastUsed > this.tick) this.tick = lastUsed;
        }
    }

    private nextTick(now?: number) {
        const wall = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
        this.tick = Math.max(wall, this.tick + 1);
        return this.tick;
    }

    touch(key: string, now?: number): boolean {
        const entry = this.entries.get(key);
        if (!entry) return false;
        entry.lastUsed = this.nextTick(now);
        return true;
    }

    /** Inserts/updates an entry and evicts least-recently-used entries until within budget. */
    put(key: string, bytes: number, now?: number): string[] {
        const size = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
        const existing = this.entries.get(key);
        if (existing) this.totalBytes -= existing.bytes;
        this.entries.set(key, { bytes: size, lastUsed: this.nextTick(now) });
        this.totalBytes += size;
        return this.evict();
    }

    remove(key: string): boolean {
        const entry = this.entries.get(key);
        if (!entry) return false;
        this.entries.delete(key);
        this.totalBytes -= entry.bytes;
        return true;
    }

    clear() {
        this.entries.clear();
        this.totalBytes = 0;
    }

    private evict(): string[] {
        const evicted: string[] = [];
        while (this.totalBytes > this.maxBytes && this.entries.size > 0) {
            let oldestKey: string | null = null;
            let oldestEntry: TierIndexEntry | null = null;
            let oldest = Number.POSITIVE_INFINITY;
            for (const [key, entry] of this.entries) {
                if (entry.lastUsed < oldest) {
                    oldest = entry.lastUsed;
                    oldestKey = key;
                    oldestEntry = entry;
                }
            }
            if (oldestKey === null || oldestEntry === null) break;
            this.entries.delete(oldestKey);
            this.totalBytes -= oldestEntry.bytes;
            evicted.push(oldestKey);
        }
        return evicted;
    }
}

export type TierStorage = {
    getItem<T>(key: string): Promise<T | null>;
    setItem<T>(key: string, value: T): Promise<T | null>;
    removeItem(key: string): Promise<void>;
};

let defaultStorage: TierStorage | null | undefined;

function getDefaultTierStorage(): TierStorage | undefined {
    if (defaultStorage !== undefined) return defaultStorage ?? undefined;
    if (typeof indexedDB === "undefined") {
        defaultStorage = null;
        return undefined;
    }
    try {
        defaultStorage = localforage.createInstance({
            name: TIER_CACHE_DB,
            storeName: TIER_CACHE_STORE,
            driver: localforage.INDEXEDDB,
        }) as unknown as TierStorage;
    } catch {
        defaultStorage = null;
    }
    return defaultStorage ?? undefined;
}

export type TierCacheOptions = {
    storage?: TierStorage;
    maxBytes?: number;
    now?: () => number;
};

/**
 * IndexedDB-backed mid-tier cache (localforage, separate instance from `previews`).
 * Entries live under `tier:v1:<storageKey>:<edge>` with a persisted 200 MB byte-LRU index.
 */
export class TierCache {
    private readonly injectedStorage?: TierStorage;
    private readonly maxBytes: number;
    private readonly now: () => number;
    private index: TierLruIndex | null = null;
    private queue: Promise<unknown> = Promise.resolve();

    constructor(options: TierCacheOptions = {}) {
        this.injectedStorage = options.storage;
        this.maxBytes = options.maxBytes ?? MID_TIER_MAX_BYTES;
        this.now = options.now ?? (() => Date.now());
    }

    private storage() {
        return this.injectedStorage ?? getDefaultTierStorage();
    }

    private enqueue<T>(task: () => Promise<T>): Promise<T> {
        const run = this.queue.then(task, task);
        this.queue = run.then(() => undefined, () => undefined);
        return run;
    }

    private async loadIndex(): Promise<TierLruIndex | null> {
        if (this.index) return this.index;
        const storage = this.storage();
        if (!storage) return null;
        const index = new TierLruIndex(this.maxBytes);
        try {
            const raw = await storage.getItem<Record<string, TierIndexEntry>>(TIER_INDEX_KEY);
            if (raw) index.load(raw);
        } catch {
            // Corrupt or unavailable index: start with an empty index.
        }
        this.index = index;
        return index;
    }

    private async persistIndex(storage: TierStorage, index: TierLruIndex) {
        try {
            await storage.setItem(TIER_INDEX_KEY, index.snapshot());
        } catch {
            // Index persistence is best effort; eviction still works for this session.
        }
    }

    async get(storageKey: string, edge: number): Promise<Blob | undefined> {
        const storage = this.storage();
        if (!storage) return undefined;
        const key = tierCacheKey(storageKey, edge);
        return this.enqueue(async () => {
            let blob: Blob | null = null;
            try {
                blob = await storage.getItem<Blob>(key);
            } catch {
                return undefined;
            }
            if (!blob) return undefined;
            const index = await this.loadIndex();
            if (!index) return blob;
            if (index.has(key)) index.touch(key, this.now());
            else index.put(key, blob.size, this.now());
            await this.persistIndex(storage, index);
            return blob;
        }).catch(() => undefined);
    }

    async put(storageKey: string, edge: number, blob: Blob): Promise<void> {
        const storage = this.storage();
        if (!storage) return;
        const key = tierCacheKey(storageKey, edge);
        await this.enqueue(async () => {
            const index = await this.loadIndex();
            if (!index) return;
            try {
                await storage.setItem(key, blob);
            } catch {
                return;
            }
            const evicted = index.put(key, blob.size, this.now());
            for (const evictedKey of evicted) {
                try {
                    await storage.removeItem(evictedKey);
                } catch {
                    // Ignore removal errors; the index no longer references the entry.
                }
            }
            await this.persistIndex(storage, index);
        });
    }

    async delete(storageKey: string, edge: number): Promise<void> {
        const storage = this.storage();
        if (!storage) return;
        const key = tierCacheKey(storageKey, edge);
        await this.enqueue(async () => {
            const index = await this.loadIndex();
            index?.remove(key);
            try {
                await storage.removeItem(key);
            } catch {
                // ignore
            }
            if (index) await this.persistIndex(storage, index);
        });
    }

    async clear(): Promise<void> {
        const storage = this.storage();
        if (!storage) return;
        await this.enqueue(async () => {
            const index = await this.loadIndex();
            if (!index) return;
            for (const key of Object.keys(index.snapshot())) {
                try {
                    await storage.removeItem(key);
                } catch {
                    // ignore
                }
            }
            index.clear();
            await this.persistIndex(storage, index);
        });
    }

    async stats(): Promise<{ entries: number; bytes: number; maxBytes: number }> {
        const index = await this.loadIndex();
        return { entries: index?.size ?? 0, bytes: index?.bytes ?? 0, maxBytes: this.maxBytes };
    }
}

export const tierCache = new TierCache();

export function getCachedTierBlob(storageKey: string, edge: number) {
    return tierCache.get(storageKey, edge);
}

export function putCachedTierBlob(storageKey: string, edge: number, blob: Blob) {
    return tierCache.put(storageKey, edge, blob);
}

export type GenerateMidTierOptions = {
    naturalWidth?: number;
    naturalHeight?: number;
    signal?: AbortSignal;
    priority?: SchedulerPriority;
};

/** Generates a mid tier (WebP q0.82) in the image worker; falls back to the main-thread resize when workers fail. */
export async function generateMidTierBlob(original: Blob, edge: MidTierEdge, options: GenerateMidTierOptions = {}): Promise<Blob> {
    options.signal?.throwIfAborted();
    if (isWorkerRenderingSupported()) {
        try {
            const blob = await runWorkerJob("tier", {
                blob: original,
                edge,
                quality: 0.82,
                naturalWidth: options.naturalWidth,
                naturalHeight: options.naturalHeight,
            }, { signal: options.signal, priority: options.priority ?? "background" });
            options.signal?.throwIfAborted();
            return blob;
        } catch (error) {
            if (isAbortError(error) || options.signal?.aborted) throw error;
            // Worker unsupported/crashed: fall through to the main-thread fallback.
        }
    }
    const fallback = await createImageThumbnailOnMainThread(original, edge, { quality: 0.82, signal: options.signal });
    if (!fallback) throw new Error("Failed to generate the image tier.");
    return fallback;
}

export type LoadMidTierBlobOptions = GenerateMidTierOptions & {
    original?: Blob;
    readOriginal?: (storageKey: string, signal?: AbortSignal) => Promise<Blob>;
};

type TierFlight = { controller: AbortController; waiters: number; promise: Promise<Blob> };
const tierFlights = new Map<string, TierFlight>();

async function defaultReadOriginal(storageKey: string, signal?: AbortSignal) {
    // Dynamic import keeps this module importable in Node tests without app service aliases/cycle.
    const images = await import("../../../services/image-storage");
    return images.readImageBlob(storageKey, undefined, { signal });
}

/**
 * Loads a mid tier from the IndexedDB cache or generates it once (deduplicated) from the
 * original, caching the result. Aborting all waiters cancels the underlying worker job.
 */
export async function loadMidTierBlob(storageKey: string, edge: MidTierEdge, options: LoadMidTierBlobOptions = {}): Promise<Blob> {
    options.signal?.throwIfAborted();
    const key = tierCacheKey(storageKey, edge);
    let flight = tierFlights.get(key);
    if (!flight) {
        const controller = new AbortController();
        const created: TierFlight = { controller, waiters: 0, promise: Promise.resolve(new Blob()) };
        created.promise = (async () => {
            const cached = await getCachedTierBlob(storageKey, edge);
            controller.signal.throwIfAborted();
            if (cached) return cached;
            const original = options.original ?? await (options.readOriginal ?? defaultReadOriginal)(storageKey, controller.signal);
            controller.signal.throwIfAborted();
            const blob = await generateMidTierBlob(original, edge, {
                naturalWidth: options.naturalWidth,
                naturalHeight: options.naturalHeight,
                signal: controller.signal,
                priority: options.priority ?? "background",
            });
            controller.signal.throwIfAborted();
            await putCachedTierBlob(storageKey, edge, blob).catch(() => {});
            return blob;
        })().finally(() => {
            if (tierFlights.get(key) === created) tierFlights.delete(key);
        });
        created.promise.catch(() => {});
        tierFlights.set(key, created);
        flight = created;
    }
    const active = flight;
    active.waiters += 1;
    const { promise, resolve, reject } = Promise.withResolvers<Blob>();
    let settled = false;
    const signal = options.signal;
    function cleanup() {
        if (settled) return false;
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        active.waiters = Math.max(0, active.waiters - 1);
        return true;
    }
    function onAbort() {
        if (!cleanup()) return;
        if (active.waiters === 0) {
            active.controller.abort(signal ? abortReason(signal) : createAbortError());
            if (tierFlights.get(key) === active) tierFlights.delete(key);
        }
        reject(signal ? abortReason(signal) : createAbortError());
    }
    if (signal) {
        if (signal.aborted) {
            onAbort();
            return promise;
        }
        signal.addEventListener("abort", onAbort, { once: true });
    }
    active.promise.then(
        (blob) => { if (!cleanup()) return; resolve(blob); },
        (error) => { if (!cleanup()) return; reject(error); },
    );
    return promise;
}
