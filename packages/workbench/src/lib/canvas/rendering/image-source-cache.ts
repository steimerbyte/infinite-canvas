import { ByteLruCache } from "./lru";
import { RenderScheduler, abortReason, throwIfAborted, type SchedulerPriority } from "./scheduler";
import { recordCacheHit, recordRenderingMetric } from "./metrics";

export type DecodedDisplaySource = {
    key: string;
    url: string;
    width: number;
    height: number;
    bytes: number;
};

export type PreparedDisplaySource = { url: string; width: number; height: number };

export type DisplaySourceDeps = {
    loadBlob?: (storageKey: string, signal: AbortSignal) => Promise<Blob>;
    prepareUrl?: (blob: Blob, signal: AbortSignal) => Promise<PreparedDisplaySource>;
    revokeUrl?: (url: string) => void;
};

export type DisplaySourceCacheOptions = DisplaySourceDeps & {
    maxEntries?: number;
    maxBytes?: number;
    concurrency?: number;
    scheduler?: RenderScheduler;
    now?: () => number;
};

export const DISPLAY_CACHE_MAX_ENTRIES = 16;
export const DISPLAY_CACHE_MAX_BYTES = 128 * 1024 * 1024;
export const DISPLAY_LOAD_CONCURRENCY = 2;

function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) return Promise.reject(abortReason(signal));
    return new Promise<T>((resolve, reject) => {
        let settled = false;
        const cleanup = () => signal.removeEventListener("abort", onAbort);
        const onAbort = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(abortReason(signal));
        };
        signal.addEventListener("abort", onAbort, { once: true });
        promise.then(
            (value) => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(value);
            },
            (error) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(error);
            },
        );
    });
}

async function defaultLoadBlob(storageKey: string, signal: AbortSignal) {
    // Dynamic import keeps this module loadable in Node tests without the @workbench app aliases (and avoids an import cycle).
    const images = await import("../../../services/image-storage");
    return images.readImageBlob(storageKey, undefined, { signal });
}

async function defaultPrepareUrl(blob: Blob, signal: AbortSignal): Promise<PreparedDisplaySource> {
    throwIfAborted(signal);
    const url = URL.createObjectURL(blob);
    let revoked = false;
    const revoke = () => {
        if (revoked) return;
        revoked = true;
        URL.revokeObjectURL(url);
    };
    try {
        const image = new Image();
        image.decoding = "async";
        await new Promise<void>((resolve, reject) => {
            let settled = false;
            const cleanup = () => {
                signal.removeEventListener("abort", onAbort);
                image.onload = null;
                image.onerror = null;
            };
            const onAbort = () => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(abortReason(signal));
            };
            if (signal.aborted) {
                onAbort();
                return;
            }
            signal.addEventListener("abort", onAbort, { once: true });
            image.onload = () => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve();
            };
            image.onerror = () => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error("Failed to decode image"));
            };
            image.src = url;
        });
        if (typeof image.decode === "function") await raceWithAbort(image.decode(), signal);
        throwIfAborted(signal);
        return { url, width: image.naturalWidth || 1, height: image.naturalHeight || 1 };
    } catch (error) {
        revoke();
        throw error;
    }
}

type Flight = {
    controller: AbortController;
    waiters: number;
    committed: boolean;
    promise: Promise<DecodedDisplaySource>;
};

/**
 * Shared display-URL cache for decoded high-resolution images. One object URL per
 * storage key is kept alive by reference count; eviction is byte/entry-bounded and
 * revokes URLs exactly once. Loads/decode run through the shared RenderScheduler
 * with max 2 concurrent high-res operations.
 */
export class DisplaySourceCache {
    private readonly lru: ByteLruCache<string, DecodedDisplaySource>;
    private readonly scheduler: RenderScheduler;
    private readonly loadBlob: (storageKey: string, signal: AbortSignal) => Promise<Blob>;
    private readonly prepareUrl: (blob: Blob, signal: AbortSignal) => Promise<PreparedDisplaySource>;
    private readonly revokeUrl: (url: string) => void;
    private readonly flights = new Map<string, Flight>();

    constructor(options: DisplaySourceCacheOptions = {}) {
        this.loadBlob = options.loadBlob ?? defaultLoadBlob;
        this.prepareUrl = options.prepareUrl ?? defaultPrepareUrl;
        this.revokeUrl = options.revokeUrl ?? ((url) => URL.revokeObjectURL(url));
        this.scheduler = options.scheduler ?? new RenderScheduler({ concurrency: options.concurrency ?? DISPLAY_LOAD_CONCURRENCY });
        this.lru = new ByteLruCache<string, DecodedDisplaySource>({
            maxEntries: options.maxEntries ?? DISPLAY_CACHE_MAX_ENTRIES,
            maxBytes: options.maxBytes ?? DISPLAY_CACHE_MAX_BYTES,
            now: options.now,
            onEvict: (source) => {
                recordRenderingMetric({ type: "upgrade-evicted", storageKey: source.key, tier: "original", edge: Math.max(source.width, source.height) });
                this.revokeUrl(source.url);
            },
        });
    }

    get stats() {
        return {
            size: this.lru.size,
            bytes: this.lru.bytes,
            maxEntries: this.lru.maxEntryCount,
            maxBytes: this.lru.maxByteCount,
            pending: this.scheduler.pending,
            active: this.scheduler.activeCount,
            inflight: this.flights.size,
        };
    }

    has(key: string) {
        return this.lru.has(key);
    }

    refs(key: string) {
        return this.lru.refs(key);
    }

    /** Retains a cached entry synchronously if present. */
    acquireCached(key: string): DecodedDisplaySource | undefined {
        const source = this.lru.peek(key);
        if (!source) return undefined;
        this.lru.retain(key);
        this.lru.touch(key, true);
        recordCacheHit();
        return source;
    }

    /** Loads (or reuses) a display source and returns it with one retained reference. */
    request(storageKey: string, options: { signal?: AbortSignal; priority?: SchedulerPriority } = {}): Promise<DecodedDisplaySource> {
        const signal = options.signal;
        if (signal?.aborted) return Promise.reject(abortReason(signal));
        const cached = this.acquireCached(storageKey);
        if (cached) return Promise.resolve(cached);
        let flight = this.flights.get(storageKey);
        if (!flight) flight = this.startFlight(storageKey, options.priority ?? "interactive");
        flight.waiters += 1;
        return this.waitForFlight(storageKey, flight, signal);
    }

    private startFlight(storageKey: string, priority: SchedulerPriority): Flight {
        const controller = new AbortController();
        const flight: Flight = {
            controller,
            waiters: 0,
            committed: false,
            promise: Promise.resolve({ key: "", url: "", width: 0, height: 0, bytes: 0 }),
        };
        const scheduled = this.scheduler.schedule(
            storageKey,
            async (signal) => {
                const blob = await this.loadBlob(storageKey, signal);
                throwIfAborted(signal);
                const prepared = await this.prepareUrl(blob, signal);
                if (signal.aborted) {
                    this.revokeUrl(prepared.url);
                    throw abortReason(signal);
                }
                return prepared;
            },
            { signal: controller.signal, priority },
        );
        flight.promise = scheduled
            .then((prepared) => {
                const source: DecodedDisplaySource = {
                    key: storageKey,
                    url: prepared.url,
                    width: prepared.width,
                    height: prepared.height,
                    bytes: Math.max(0, prepared.width * prepared.height * 4),
                };
                flight.committed = true;
                if (flight.waiters <= 0) {
                    this.revokeUrl(source.url);
                    throw abortReason();
                }
                this.lru.set(storageKey, source, { bytes: source.bytes, visible: true, refs: flight.waiters });
                return source;
            })
            .finally(() => {
                if (this.flights.get(storageKey) === flight) this.flights.delete(storageKey);
            });
        // Avoid unhandled rejections when every waiter aborted.
        flight.promise.catch(() => {});
        this.flights.set(storageKey, flight);
        return flight;
    }

    private waitForFlight(storageKey: string, flight: Flight, signal?: AbortSignal): Promise<DecodedDisplaySource> {
        return new Promise<DecodedDisplaySource>((resolve, reject) => {
            let done = false;
            const cleanup = () => signal?.removeEventListener("abort", onAbort);
            const onAbort = () => {
                if (done) return;
                done = true;
                cleanup();
                flight.waiters = Math.max(0, flight.waiters - 1);
                if (flight.committed) {
                    // This waiter's reference was counted when the flight committed.
                    this.lru.release(storageKey);
                } else if (flight.waiters === 0) {
                    flight.controller.abort(abortReason(signal));
                    if (this.flights.get(storageKey) === flight) this.flights.delete(storageKey);
                }
                reject(abortReason(signal));
            };
            if (signal?.aborted) {
                onAbort();
                return;
            }
            if (signal) signal.addEventListener("abort", onAbort, { once: true });
            flight.promise.then(
                (source) => {
                    if (done) return;
                    done = true;
                    cleanup();
                    flight.waiters = Math.max(0, flight.waiters - 1);
                    resolve(source);
                },
                (error) => {
                    if (done) return;
                    done = true;
                    cleanup();
                    flight.waiters = Math.max(0, flight.waiters - 1);
                    reject(error);
                },
            );
        });
    }

    /** Releases one reference; over-budget unreferenced entries are evicted immediately. */
    release(storageKey: string) {
        if (!this.lru.has(storageKey)) return 0;
        return this.lru.release(storageKey);
    }

    /** Drops the entry regardless of references; used for tests and project teardown. */
    invalidate(storageKey: string) {
        return this.lru.delete(storageKey, true);
    }

    clear() {
        for (const flight of this.flights.values()) flight.controller.abort(abortReason());
        this.flights.clear();
        this.lru.clear();
    }
}

export const displaySourceCache = new DisplaySourceCache();

