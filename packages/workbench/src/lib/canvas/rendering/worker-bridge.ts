import type { Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";
import {
    IMAGE_OPS_HEAVY_KINDS,
    IMAGE_OPS_WORKER_TIMEOUTS,
    type EncodeJobPayload,
    type OpsBakeJobPayload,
    type OpsPreviewJobPayload,
    type TransformBakeJobPayload,
    type TransformBakeResult,
} from "../image-ops/worker-jobs";
import { abortReason, createAbortError, type TimerApi } from "./scheduler";

export type WorkerJobKind = "thumbnail" | "tier" | "lut-preview" | "lut-bake" | "ops-preview" | "ops-bake" | "encode" | "transform-bake";
export type WorkerJobPriority = "interactive" | "background";

export type ThumbnailJobPayload = {
    blob: Blob;
    maxEdge: number;
    quality?: number;
    naturalWidth?: number;
    naturalHeight?: number;
};

export type TierJobPayload = {
    blob: Blob;
    edge: number;
    quality?: number;
    naturalWidth?: number;
    naturalHeight?: number;
};

export type LutPreviewJobPayload = {
    sourceKey: string;
    blob?: Blob;
    naturalWidth?: number;
    naturalHeight?: number;
    lut?: Lut3D | null;
    mix: number;
    maxEdge?: number;
};

export type LutBakeJobPayload =
    | { bitmap: ImageBitmap; blob?: undefined; lut: Lut3D; mix: number }
    | { blob: Blob; bitmap?: undefined; lut: Lut3D; mix: number };

export type WorkerJobPayloads = {
    thumbnail: ThumbnailJobPayload;
    tier: TierJobPayload;
    "lut-preview": LutPreviewJobPayload;
    "lut-bake": LutBakeJobPayload;
    "ops-preview": OpsPreviewJobPayload;
    "ops-bake": OpsBakeJobPayload;
    encode: EncodeJobPayload;
    "transform-bake": TransformBakeJobPayload;
};

export type WorkerJobResults = {
    thumbnail: Blob;
    tier: Blob;
    "lut-preview": ImageBitmap;
    "lut-bake": Blob;
    "ops-preview": ImageBitmap;
    "ops-bake": Blob;
    encode: Blob;
    "transform-bake": TransformBakeResult;
};

/** Job request posted to an image worker. `transfer` is passed as the postMessage transfer list. */
export type WorkerJobRequest<K extends WorkerJobKind = WorkerJobKind> = {
    id: number;
    kind: K;
    priority: WorkerJobPriority;
    payload: WorkerJobPayloads[K];
};

export type WorkerCancelRequest = {
    id: number;
    kind: "cancel";
    priority: WorkerJobPriority;
    payload: { targetId: number };
};

export type WorkerIncomingMessage = WorkerJobRequest | WorkerCancelRequest;

export type WorkerProgress = { stage: string; value?: number };

export type WorkerResponseMessage =
    | { id: number; ok: true; result: unknown }
    | { id: number; ok: true; progress: WorkerProgress }
    | { id: number; ok: false; error: { name: string; message: string } };

export const WORKER_UNSUPPORTED_ERROR = "WorkerUnsupportedError";
export const WORKER_TERMINATED_ERROR = "WorkerTerminatedError";
export const WORKER_TIMEOUT_ERROR = "WorkerTimeoutError";
export const WORKER_CRASH_ERROR = "WorkerCrashError";

export class WorkerJobError extends Error {
    constructor(name: string, message: string) {
        super(message);
        this.name = name;
    }
}

export function makeWorkerError(name: string, message: string) {
    return new WorkerJobError(name, message);
}

function errorName(error: unknown): string | undefined {
    if (typeof error !== "object" || error === null || !("name" in error)) return undefined;
    return typeof error.name === "string" ? error.name : undefined;
}

export function isWorkerUnsupportedError(error: unknown): boolean {
    return errorName(error) === WORKER_UNSUPPORTED_ERROR;
}

export function isWorkerAbortError(error: unknown): boolean {
    return errorName(error) === "AbortError";
}

export type WorkerLike = {
    postMessage(message: unknown, transfer?: Transferable[]): void;
    terminate(): void;
    addEventListener(type: string, listener: (event: unknown) => void): void;
    removeEventListener?(type: string, listener: (event: unknown) => void): void;
};

export type RenderWorkerPoolOptions = {
    maxWorkers?: number;
    heavyConcurrency?: number;
    workerFactory?: () => WorkerLike;
    timers?: TimerApi;
    timeouts?: Partial<Record<WorkerJobKind, number>>;
};

export type RunWorkerJobOptions = {
    signal?: AbortSignal;
    priority?: WorkerJobPriority;
    /** Jobs sharing a key supersede each other; older results are discarded as stale. */
    key?: string;
    /** Optional external generation; older generations for the same key are rejected as stale. */
    generation?: number;
    timeoutMs?: number;
    /** Jobs sharing an affinity key prefer the same worker (e.g. worker-side source cache); a busy slot falls back to an idle one. */
    affinityKey?: string;
    onProgress?: (progress: WorkerProgress) => void;
};

export type WorkerPoolStats = {
    workers: number;
    active: number;
    queued: number;
    pending: number;
    heavyActive: number;
};

const DEFAULT_TIMEOUTS: Record<WorkerJobKind, number> = {
    thumbnail: 60_000,
    tier: 180_000,
    "lut-preview": 15_000,
    "lut-bake": 180_000,
    ...IMAGE_OPS_WORKER_TIMEOUTS,
};

const HEAVY_KINDS: ReadonlySet<WorkerJobKind> = new Set<WorkerJobKind>(["tier", "lut-bake", ...IMAGE_OPS_HEAVY_KINDS]);

const defaultTimers: TimerApi = {
    setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function defaultWorkerCountFor(hardwareConcurrency?: number): number {
    const cores = typeof hardwareConcurrency === "number" && Number.isFinite(hardwareConcurrency) && hardwareConcurrency > 0 ? hardwareConcurrency : 4;
    return Math.min(2, Math.max(1, Math.floor(cores / 2)));
}

export function defaultWorkerCount(): number {
    const cores = typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : 4;
    return defaultWorkerCountFor(cores);
}

function createBrowserWorker(): WorkerLike {
    return new Worker(new URL("./worker/image.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike;
}

/** Vite resolves the literal `new Worker(new URL(..., import.meta.url), { type: "module" })` above into a module worker chunk. */
export function isWorkerRenderingSupported(): boolean {
    return typeof Worker !== "undefined" && typeof Blob !== "undefined";
}

function transferredBitmapFor(kind: WorkerJobKind, payload: WorkerJobPayloads[WorkerJobKind]): ImageBitmap | undefined {
    if (kind !== "lut-bake" && kind !== "ops-bake" && kind !== "encode" && kind !== "transform-bake") return undefined;
    if (!("bitmap" in payload)) return undefined;
    return payload.bitmap;
}

function closeWorkerResult(value: unknown) {
    if (!value || typeof value !== "object" || !("close" in value)) return;
    const close = value.close;
    if (typeof close !== "function") return;
    try {
        close.call(value);
    } catch {
        // Releasing a stale result is best effort.
    }
}

type JobState = "queued" | "running";

type Job = {
    id: number;
    kind: WorkerJobKind;
    priority: WorkerJobPriority;
    payload: WorkerJobPayloads[WorkerJobKind];
    transfer: Transferable[];
    key?: string;
    keyToken?: number;
    generation?: number;
    affinityKey?: string;
    heavy: boolean;
    onProgress?: (progress: WorkerProgress) => void;
    timeoutOverride?: number;
    seq: number;
    state: JobState;
    slot?: WorkerSlot;
    settled: boolean;
    cancelled: boolean;
    timer?: unknown;
    detachSignal?: () => void;
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
};

type WorkerSlot = {
    index: number;
    worker: WorkerLike | null;
    current: Job | null;
};

function timeoutError(job: Job) {
    return makeWorkerError(WORKER_TIMEOUT_ERROR, `Worker job "${job.kind}" timed out.`);
}

function crashErrorEvent(event: unknown) {
    if (event && typeof event === "object" && "message" in event && typeof event.message === "string" && event.message) return event.message;
    return "Image worker crashed.";
}

function eventData(event: unknown): unknown {
    if (!event || typeof event !== "object" || !("data" in event)) return undefined;
    return event.data;
}

/**
 * Small document-free worker pool: lazy worker creation, one running job per worker,
 * interactive-before-background priority, heavy-job (tier/LUT/ops bake + transform bake) concurrency cap,
 * cooperative cancellation, per-key generations, timeouts and crash recovery.
 */
export class RenderWorkerPool {
    private readonly maxWorkers: number;
    private readonly heavyConcurrency: number;
    private readonly workerFactory: () => WorkerLike;
    private readonly timers: TimerApi;
    private readonly timeouts: Record<WorkerJobKind, number>;
    private readonly slots: WorkerSlot[];
    private queue: Job[] = [];
    private readonly jobs = new Map<number, Job>();
    private readonly keyTokens = new Map<string, number>();
    private readonly keyGenerations = new Map<string, number>();
    private readonly affinityAssignments = new Map<string, number>();
    private nextId = 1;
    private seq = 0;
    private nextKeyToken = 1;
    private heavyActive = 0;
    private closed = false;

    constructor(options: RenderWorkerPoolOptions = {}) {
        this.maxWorkers = Math.max(1, Math.floor(options.maxWorkers ?? defaultWorkerCount()));
        this.heavyConcurrency = Math.max(1, Math.floor(options.heavyConcurrency ?? 1));
        this.workerFactory = options.workerFactory ?? createBrowserWorker;
        this.timers = options.timers ?? defaultTimers;
        this.timeouts = { ...DEFAULT_TIMEOUTS, ...options.timeouts };
        this.slots = Array.from({ length: this.maxWorkers }, (_, index) => ({ index, worker: null, current: null }));
    }

    get stats(): WorkerPoolStats {
        return {
            workers: this.slots.reduce((count, slot) => count + (slot.worker ? 1 : 0), 0),
            active: this.slots.reduce((count, slot) => count + (slot.current ? 1 : 0), 0),
            queued: this.queue.length,
            pending: this.jobs.size,
            heavyActive: this.heavyActive,
        };
    }

    submit<K extends WorkerJobKind>(kind: K, payload: WorkerJobPayloads[K], options: RunWorkerJobOptions = {}): Promise<WorkerJobResults[K]> {
        if (this.closed) return Promise.reject(makeWorkerError(WORKER_TERMINATED_ERROR, "Worker pool terminated."));
        if (options.signal?.aborted) return Promise.reject(abortReason(options.signal));
        const key = options.key;
        if (key && options.generation !== undefined) {
            const latest = this.keyGenerations.get(key);
            if (latest !== undefined && options.generation < latest) return Promise.reject(createAbortError("Stale worker job generation."));
        }
        const id = this.nextId++;
        const priority = options.priority ?? "interactive";
        const transferredBitmap = transferredBitmapFor(kind, payload);
        const transfer: Transferable[] = transferredBitmap ? [transferredBitmap] : [];
        const { promise, resolve, reject } = Promise.withResolvers<WorkerJobResults[K]>();
        const settle = resolve as (value: unknown) => void;
        const job: Job = {
            id,
            kind,
            priority,
            payload: payload as WorkerJobPayloads[WorkerJobKind],
            transfer,
            key,
            generation: options.generation,
            affinityKey: options.affinityKey,
            heavy: HEAVY_KINDS.has(kind),
            onProgress: options.onProgress,
            timeoutOverride: options.timeoutMs,
            seq: ++this.seq,
            state: "queued",
            settled: false,
            cancelled: false,
            resolve: settle,
            reject,
        };
        if (key) {
            const token = this.nextKeyToken++;
            job.keyToken = token;
            const previousToken = this.keyTokens.get(key);
            this.keyTokens.set(key, token);
            if (options.generation !== undefined) this.keyGenerations.set(key, Math.max(this.keyGenerations.get(key) ?? 0, options.generation));
            if (previousToken !== undefined) this.cancelByKey(key, createAbortError("Superseded by a newer worker job."));
        }
        if (options.signal) {
            const onAbort = () => this.cancelJob(job, abortReason(options.signal));
            options.signal.addEventListener("abort", onAbort, { once: true });
            job.detachSignal = () => options.signal?.removeEventListener("abort", onAbort);
        }
        this.jobs.set(job.id, job);
        this.queue.push(job);
        this.pump();
        return promise;
    }

    cancel(id: number, reason: unknown = createAbortError()): boolean {
        const job = this.jobs.get(id);
        if (!job) return false;
        return this.cancelJob(job, reason);
    }

    cancelByKey(key: string, reason: unknown = createAbortError()): number {
        let cancelled = 0;
        for (const job of [...this.jobs.values()]) {
            if (job.key !== key) continue;
            if (this.cancelJob(job, reason)) cancelled += 1;
        }
        return cancelled;
    }

    terminate() {
        if (this.closed) return;
        this.closed = true;
        const error = makeWorkerError(WORKER_TERMINATED_ERROR, "Worker pool terminated.");
        for (const job of [...this.queue]) this.failQueuedJob(job, error);
        this.queue = [];
        for (const slot of this.slots) {
            const worker = slot.worker;
            slot.worker = null;
            const job = slot.current;
            slot.current = null;
            if (worker) {
                try { worker.terminate(); } catch { /* already gone */ }
            }
            if (job) {
                if (job.heavy) this.heavyActive = Math.max(0, this.heavyActive - 1);
                job.slot = undefined;
                this.cleanupJob(job);
                if (!job.settled) {
                    job.settled = true;
                    job.reject(error);
                }
            }
        }
        this.jobs.clear();
        this.keyTokens.clear();
        this.keyGenerations.clear();
        this.affinityAssignments.clear();
        this.heavyActive = 0;
    }

    private cleanupJob(job: Job) {
        if (job.timer !== undefined) {
            this.timers.clearTimeout(job.timer);
            job.timer = undefined;
        }
        job.detachSignal?.();
        job.detachSignal = undefined;
        this.jobs.delete(job.id);
    }

    private failQueuedJob(job: Job, error: unknown) {
        const index = this.queue.indexOf(job);
        if (index >= 0) this.queue.splice(index, 1);
        this.cleanupJob(job);
        if (!job.settled) {
            job.settled = true;
            job.reject(error);
        }
    }

    private cancelJob(job: Job, reason: unknown): boolean {
        if (job.settled) return false;
        job.cancelled = true;
        if (job.state === "queued") {
            this.failQueuedJob(job, reason);
            return true;
        }
        job.settled = true;
        job.reject(reason);
        const slot = job.slot;
        const worker = slot?.worker;
        if (slot && worker) {
            const message: WorkerCancelRequest = { id: job.id, kind: "cancel", priority: "interactive", payload: { targetId: job.id } };
            try {
                worker.postMessage(message, []);
            } catch {
                this.resetSlot(slot, makeWorkerError(WORKER_CRASH_ERROR, "Could not cancel worker job."));
                this.pump();
            }
        }
        return true;
    }

    private timeoutFor(job: Job) {
        return Math.max(1, job.timeoutOverride ?? this.timeouts[job.kind] ?? DEFAULT_TIMEOUTS[job.kind]);
    }

    private priorityRank(priority: WorkerJobPriority) {
        return priority === "interactive" ? 0 : 1;
    }

    private pickSlot(job: Job): WorkerSlot | null {
        if (job.affinityKey) {
            const assigned = this.affinityAssignments.get(job.affinityKey);
            if (assigned !== undefined) {
                const slot = this.slots[assigned];
                if (slot && !slot.current) return slot;
            }
        }
        const idle = this.slots.find((slot) => slot.worker !== null && slot.current === null);
        if (idle) return idle;
        const fresh = this.slots.find((slot) => slot.worker === null && slot.current === null);
        return fresh ?? null;
    }

    private pickJob(): { job: Job; slot: WorkerSlot } | null {
        const candidates = [...this.queue].sort((a, b) => this.priorityRank(a.priority) - this.priorityRank(b.priority) || a.seq - b.seq);
        for (const job of candidates) {
            if (job.heavy && this.heavyActive >= this.heavyConcurrency) continue;
            const slot = this.pickSlot(job);
            if (slot) return { job, slot };
        }
        return null;
    }

    private pump() {
        if (this.closed) return;
        while (true) {
            const match = this.pickJob();
            if (!match) break;
            const { job, slot } = match;
            const queueIndex = this.queue.indexOf(job);
            if (queueIndex >= 0) this.queue.splice(queueIndex, 1);
            job.state = "running";
            job.slot = slot;
            slot.current = job;
            if (job.heavy) this.heavyActive += 1;
            if (job.affinityKey && !this.affinityAssignments.has(job.affinityKey)) this.affinityAssignments.set(job.affinityKey, slot.index);
            let worker: WorkerLike;
            try {
                worker = this.ensureWorker(slot);
            } catch (error) {
                const message = error instanceof Error && error.message ? error.message : "Failed to create worker.";
                this.finishRunningJob(job, { error: makeWorkerError(WORKER_CRASH_ERROR, message) });
                continue;
            }
            job.timer = this.timers.setTimeout(() => this.handleTimeout(job), this.timeoutFor(job));
            try {
                const request: WorkerJobRequest = {
                    id: job.id,
                    kind: job.kind,
                    priority: job.priority,
                    payload: job.payload,
                };
                worker.postMessage(request, job.transfer);
            } catch (error) {
                const message = error instanceof Error && error.message ? error.message : "Failed to post worker job.";
                this.resetSlot(slot, makeWorkerError(WORKER_CRASH_ERROR, message));
            }
        }
    }

    private ensureWorker(slot: WorkerSlot): WorkerLike {
        if (slot.worker) return slot.worker;
        const worker = this.workerFactory();
        worker.addEventListener("message", (event) => this.handleMessage(slot, worker, event));
        worker.addEventListener("error", (event) => this.handleWorkerError(slot, worker, event));
        worker.addEventListener("messageerror", (event) => this.handleWorkerError(slot, worker, event));
        slot.worker = worker;
        return worker;
    }

    private handleMessage(slot: WorkerSlot, worker: WorkerLike, event: unknown) {
        // Event data crosses the worker boundary; validate the discriminant below before using it.
        const data = eventData(event) as WorkerResponseMessage | undefined;
        if (slot.worker !== worker) {
            if (data && typeof data === "object" && "result" in data) closeWorkerResult(data.result);
            return;
        }
        if (!data || typeof data !== "object" || typeof data.id !== "number") return;
        const job = slot.current;
        if (!job || job.id !== data.id) {
            if ("result" in data) closeWorkerResult(data.result);
            return;
        }
        if (data.ok === true && "progress" in data && data.progress && !("result" in data)) {
            if (!job.cancelled) job.onProgress?.(data.progress);
            return;
        }
        if (data.ok === true && "result" in data) {
            this.finishRunningJob(job, { value: data.result });
            return;
        }
        const error = data.ok === false
            ? makeWorkerError(data.error?.name || "Error", data.error?.message || "Worker job failed.")
            : makeWorkerError("WorkerProtocolError", "Invalid worker response.");
        this.finishRunningJob(job, { error });
    }

    private handleWorkerError(slot: WorkerSlot, worker: WorkerLike, event: unknown) {
        if (slot.worker !== worker) return;
        this.resetSlot(slot, makeWorkerError(WORKER_CRASH_ERROR, crashErrorEvent(event)));
        this.pump();
    }

    private handleTimeout(job: Job) {
        const slot = job.slot;
        if (!slot || slot.current !== job) return;
        this.resetSlot(slot, timeoutError(job));
        this.pump();
    }

    private finishRunningJob(job: Job, outcome: { value: unknown } | { error: unknown }) {
        const slot = job.slot;
        if (slot && slot.current === job) slot.current = null;
        if (job.heavy) this.heavyActive = Math.max(0, this.heavyActive - 1);
        job.slot = undefined;
        this.cleanupJob(job);
        const stale = job.cancelled || (job.key !== undefined && this.keyTokens.get(job.key) !== job.keyToken);
        if (stale) {
            if ("value" in outcome) closeWorkerResult(outcome.value);
            if (!job.settled) {
                job.settled = true;
                job.reject(createAbortError("Stale worker result."));
            }
        } else if (!job.settled) {
            job.settled = true;
            if ("error" in outcome) job.reject(outcome.error);
            else job.resolve(outcome.value);
        }
        this.pump();
    }

    private resetSlot(slot: WorkerSlot, jobError?: unknown) {
        const worker = slot.worker;
        slot.worker = null;
        const job = slot.current;
        slot.current = null;
        if (worker) {
            try { worker.terminate(); } catch { /* already gone */ }
        }
        if (!job) return;
        if (job.heavy) this.heavyActive = Math.max(0, this.heavyActive - 1);
        job.slot = undefined;
        this.cleanupJob(job);
        if (!job.settled) {
            job.settled = true;
            job.reject(jobError ?? makeWorkerError(WORKER_CRASH_ERROR, "Worker terminated."));
        }
    }
}

let defaultPool: RenderWorkerPool | undefined;

export function getDefaultWorkerPool(): RenderWorkerPool | undefined {
    if (!isWorkerRenderingSupported()) return undefined;
    if (!defaultPool) defaultPool = new RenderWorkerPool();
    return defaultPool;
}

export function getDefaultWorkerPoolStats(): WorkerPoolStats | null {
    return defaultPool?.stats ?? null;
}

export function runWorkerJob<K extends WorkerJobKind>(kind: K, payload: WorkerJobPayloads[K], options: RunWorkerJobOptions = {}): Promise<WorkerJobResults[K]> {
    if (!isWorkerRenderingSupported()) {
        return Promise.reject(makeWorkerError(WORKER_UNSUPPORTED_ERROR, "Web Workers are not available in this environment."));
    }
    const pool = getDefaultWorkerPool();
    if (!pool) return Promise.reject(makeWorkerError(WORKER_UNSUPPORTED_ERROR, "Web Workers are not available in this environment."));
    return pool.submit(kind, payload, options);
}

export function cancelWorkerJob(id: number, reason?: unknown): boolean {
    return defaultPool?.cancel(id, reason) ?? false;
}

export function terminateWorkerPool() {
    defaultPool?.terminate();
    defaultPool = undefined;
}
