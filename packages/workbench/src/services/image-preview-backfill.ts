import { createImageThumbnail } from "../lib/image-thumbnail";
import { storage } from "./storage/runtime";
import { storageInspection } from "./storage-inspection/runtime";

export type PreviewBackfillResult = {
    created: number;
    failed: number;
    skipped: number;
};

export type PreviewBackfillProgress = PreviewBackfillResult & {
    total: number;
    processed: number;
    key?: string;
};

export type PreviewBackfillDeps = {
    /** Keys of existing original images (metadata only, no blob reads). */
    listImageKeys(): Promise<string[]>;
    /** Keys of existing previews. */
    listPreviewKeys(): Promise<string[]>;
    loadOriginal(key: string): Promise<Blob>;
    createPreview(blob: Blob): Promise<Blob | undefined>;
    writePreview(key: string, preview: Blob): Promise<void>;
    /** Keys that must not be attempted (e.g. permanently failing keys in this session). */
    excludedKeys?: ReadonlySet<string>;
    onProgress?(progress: PreviewBackfillProgress): void;
    onItemError?(key: string, error: unknown): void;
    yield?: () => Promise<void>;
    signal?: AbortSignal;
};

type SchedulerLike = {
    yield?: () => Promise<void>;
};

async function defaultYield() {
    const scheduler = (globalThis as { scheduler?: SchedulerLike }).scheduler;
    if (typeof scheduler?.yield === "function") {
        await scheduler.yield();
        return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * Creates missing image previews sequentially. Only original images without a preview are read;
 * failures are counted per item and never abort the run (except an aborted signal). Nothing is deleted.
 */
export async function backfillMissingPreviews(deps: PreviewBackfillDeps): Promise<PreviewBackfillResult> {
    const signal = deps.signal;
    const [imageKeys, previewKeys] = await Promise.all([deps.listImageKeys(), deps.listPreviewKeys()]);
    const existingPreviews = new Set(previewKeys);
    const seen = new Set<string>();
    const missing: string[] = [];
    for (const key of imageKeys) {
        if (seen.has(key) || existingPreviews.has(key) || deps.excludedKeys?.has(key)) continue;
        seen.add(key);
        missing.push(key);
    }

    const result: PreviewBackfillResult = { created: 0, failed: 0, skipped: 0 };
    const emit = (key?: string) => deps.onProgress?.({
        total: missing.length,
        processed: result.created + result.failed + result.skipped,
        ...result,
        key,
    });
    const skipRemaining = (from: number) => {
        result.skipped += missing.length - from;
        emit();
    };

    emit();
    for (let index = 0; index < missing.length; index += 1) {
        const key = missing[index];
        if (signal?.aborted) {
            skipRemaining(index);
            break;
        }
        try {
            const original = await deps.loadOriginal(key);
            if (signal?.aborted) {
                skipRemaining(index);
                break;
            }
            const preview = await deps.createPreview(original);
            if (!preview || preview.size === 0) {
                result.failed += 1;
                emit(key);
            } else {
                if (signal?.aborted) {
                    skipRemaining(index);
                    break;
                }
                await deps.writePreview(key, preview);
                result.created += 1;
                emit(key);
            }
        } catch (error) {
            if (signal?.aborted) {
                skipRemaining(index);
                break;
            }
            deps.onItemError?.(key, error);
            result.failed += 1;
            emit(key);
        }
        if (signal?.aborted) {
            skipRemaining(index + 1);
            break;
        }
        await (deps.yield ?? defaultYield)();
    }
    return result;
}

const sessionFailedKeys = new Set<string>();

function createRuntimeDeps(signal: AbortSignal, excludedKeys: ReadonlySet<string>): PreviewBackfillDeps {
    return {
        listImageKeys: async () => (await storageInspection.entries("images")).map((entry) => entry.key),
        listPreviewKeys: async () => (await storageInspection.entries("previews")).map((entry) => entry.key),
        loadOriginal: async (key) => {
            const blob = await storage.images.getItem<Blob>(key);
            if (!blob) throw new Error(`Missing original image: ${key}`);
            return blob;
        },
        createPreview: (blob) => createImageThumbnail(blob),
        writePreview: async (key, preview) => {
            await storage.previews.setItem(key, preview);
        },
        excludedKeys,
        onItemError: (key) => { sessionFailedKeys.add(key); },
        signal,
    };
}

export type SchedulePreviewBackfillOptions = {
    /** Overrides the runtime storage dependencies (used by tests). */
    deps?: (signal: AbortSignal, excludedKeys: ReadonlySet<string>) => PreviewBackfillDeps;
    /** Overrides idle scheduling; returns a cancel function. */
    schedule?: (start: () => void) => () => void;
    /** Target for the pagehide abort listener; `null` disables it. */
    pagehideTarget?: Pick<Window, "addEventListener" | "removeEventListener"> | null;
    onError?: (error: unknown) => void;
};

type IdleGlobal = typeof globalThis & {
    requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
};

const IDLE_TIMEOUT_MS = 3000;

function scheduleIdle(task: () => void): () => void {
    const idleGlobal = globalThis as IdleGlobal;
    if (typeof idleGlobal.requestIdleCallback === "function") {
        const handle = idleGlobal.requestIdleCallback(task, { timeout: IDLE_TIMEOUT_MS });
        return () => idleGlobal.cancelIdleCallback?.(handle);
    }
    const handle = setTimeout(task, IDLE_TIMEOUT_MS);
    return () => clearTimeout(handle);
}

type SchedulerEntry = {
    promise: Promise<PreviewBackfillResult>;
    abort: () => void;
};

let current: SchedulerEntry | null = null;

/**
 * Single-flight preview backfill, delayed until the browser is idle after startup.
 * Aborts via `pagehide`; the trigger fires once per page start.
 */
export function schedulePreviewBackfill(options: SchedulePreviewBackfillOptions = {}): Promise<PreviewBackfillResult> {
    if (current) return current.promise;

    const controller = new AbortController();
    const target = options.pagehideTarget !== undefined
        ? options.pagehideTarget
        : typeof window !== "undefined" ? window : null;

    let entry: SchedulerEntry;
    let started = false;
    let settled = false;
    let cancelIdle: (() => void) | null = null;
    const { promise, resolve: resolveResult } = Promise.withResolvers<PreviewBackfillResult>();

    const finish = (result: PreviewBackfillResult) => {
        if (settled) return;
        settled = true;
        cancelIdle = null;
        target?.removeEventListener("pagehide", onPageHide);
        if (current === entry) current = null;
        resolveResult(result);
    };
    const cancelPending = () => {
        if (started) return;
        started = true;
        const cancel = cancelIdle;
        cancelIdle = null;
        cancel?.();
        finish({ created: 0, failed: 0, skipped: 0 });
    };
    const onPageHide = () => {
        controller.abort();
        cancelPending();
    };

    entry = {
        promise,
        abort: () => {
            controller.abort();
            cancelPending();
        },
    };
    current = entry;
    target?.addEventListener("pagehide", onPageHide, { once: true });

    const start = () => {
        if (started || settled) return;
        started = true;
        cancelIdle = null;
        void (async () => {
            let result: PreviewBackfillResult = { created: 0, failed: 0, skipped: 0 };
            try {
                const deps = options.deps
                    ? options.deps(controller.signal, sessionFailedKeys)
                    : createRuntimeDeps(controller.signal, sessionFailedKeys);
                result = await backfillMissingPreviews(deps);
            } catch (error) {
                if (options.onError) options.onError(error);
                else console.error("[preview-backfill]", error);
            } finally {
                finish(result);
            }
        })();
    };

    const schedule = options.schedule ?? scheduleIdle;
    const cancel = schedule(start);
    if (!started) cancelIdle = cancel;
    return promise;
}
