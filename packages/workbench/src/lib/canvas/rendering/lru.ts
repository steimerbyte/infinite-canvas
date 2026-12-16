export type LruSetOptions = { bytes?: number; visible?: boolean; refs?: number };
export type LruEvictionCandidate<K> = { key: K; refs: number; bytes: number; lastUsed: number; visible: boolean };

type Entry<V> = { value: V; bytes: number; refs: number; visible: boolean; lastUsed: number };

export type ByteLruOptions<K, V> = {
    maxEntries: number;
    maxBytes?: number;
    onEvict?: (value: V, key: K) => void;
    now?: () => number;
};

/**
 * Entry/byte bounded LRU with ref-counting. Eviction prefers unreferenced entries,
 * invisible before visible, and least recently used first. Referenced entries are
 * never evicted; they are evicted once released and capacity is exceeded.
 */
export class ByteLruCache<K, V> {
    private readonly entries = new Map<K, Entry<V>>();
    private totalBytes = 0;
    private clock = 0;
    private readonly maxEntries: number;
    private readonly maxBytes: number;
    private readonly onEvict?: (value: V, key: K) => void;
    private readonly now: () => number;

    constructor(options: ByteLruOptions<K, V>) {
        this.maxEntries = Math.max(1, Math.floor(options.maxEntries));
        this.maxBytes = options.maxBytes === undefined ? Number.POSITIVE_INFINITY : Math.max(0, options.maxBytes);
        this.onEvict = options.onEvict;
        this.now = options.now ?? (() => Date.now());
    }

    get size() {
        return this.entries.size;
    }

    get bytes() {
        return this.totalBytes;
    }

    get maxEntryCount() {
        return this.maxEntries;
    }

    get maxByteCount() {
        return this.maxBytes;
    }

    private nextTick() {
        const wall = this.now();
        this.clock = Math.max(this.clock + 1, Number.isFinite(wall) ? wall : 0);
        return this.clock;
    }

    has(key: K) {
        return this.entries.has(key);
    }

    /** Reads without touching recency (safe for render snapshots). */
    peek(key: K) {
        return this.entries.get(key)?.value;
    }

    refs(key: K) {
        return this.entries.get(key)?.refs ?? 0;
    }

    touch(key: K, visible?: boolean) {
        const entry = this.entries.get(key);
        if (!entry) return false;
        entry.lastUsed = this.nextTick();
        if (visible !== undefined) entry.visible = visible;
        return true;
    }

    /** Inserts or replaces an entry without evicting it itself when it is retained. Returns evicted keys. */
    set(key: K, value: V, options: LruSetOptions = {}): K[] {
        const bytes = Math.max(0, options.bytes ?? 0);
        const existing = this.entries.get(key);
        if (existing) {
            this.totalBytes -= existing.bytes;
            existing.value = value;
            existing.bytes = bytes;
            existing.lastUsed = this.nextTick();
            if (options.visible !== undefined) existing.visible = options.visible;
            if (options.refs !== undefined) existing.refs = Math.max(0, options.refs);
            this.totalBytes += bytes;
            return this.evictIfNeeded();
        }
        this.entries.set(key, {
            value,
            bytes,
            refs: Math.max(0, options.refs ?? 0),
            visible: options.visible ?? true,
            lastUsed: this.nextTick(),
        });
        this.totalBytes += bytes;
        return this.evictIfNeeded();
    }

    retain(key: K) {
        const entry = this.entries.get(key);
        if (!entry) return false;
        entry.refs += 1;
        entry.lastUsed = this.nextTick();
        return true;
    }

    release(key: K) {
        const entry = this.entries.get(key);
        if (!entry) return 0;
        if (entry.refs > 0) entry.refs -= 1;
        this.evictIfNeeded();
        return entry.refs;
    }

    /** Sorted list of eviction candidates (best candidate first). */
    candidates(): LruEvictionCandidate<K>[] {
        return [...this.entries.entries()]
            .map(([key, entry]) => ({ key, refs: entry.refs, bytes: entry.bytes, lastUsed: entry.lastUsed, visible: entry.visible }))
            .sort((a, b) => {
                if ((a.refs === 0) !== (b.refs === 0)) return a.refs === 0 ? -1 : 1;
                if (a.visible !== b.visible) return a.visible ? 1 : -1;
                return a.lastUsed - b.lastUsed;
            });
    }

    evictIfNeeded(): K[] {
        const evicted: K[] = [];
        while (this.entries.size > this.maxEntries || this.totalBytes > this.maxBytes) {
            const candidate = this.candidates().find((item) => item.refs === 0);
            if (!candidate) break;
            const entry = this.entries.get(candidate.key)!;
            this.entries.delete(candidate.key);
            this.totalBytes -= entry.bytes;
            evicted.push(candidate.key);
            this.onEvict?.(entry.value, candidate.key);
        }
        return evicted;
    }

    delete(key: K, force = false): boolean {
        const entry = this.entries.get(key);
        if (!entry) return false;
        if (entry.refs > 0 && !force) return false;
        this.entries.delete(key);
        this.totalBytes -= entry.bytes;
        this.onEvict?.(entry.value, key);
        return true;
    }

    clear() {
        const entries = [...this.entries.entries()];
        this.entries.clear();
        this.totalBytes = 0;
        for (const [key, entry] of entries) this.onEvict?.(entry.value, key);
    }
}
