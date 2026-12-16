export type SchedulerPriority = "interactive" | "background";
export type SchedulerPriorityOrder = readonly SchedulerPriority[];

export function createAbortError(message = "Aborted"): Error {
    if (typeof DOMException !== "undefined") return new DOMException(message, "AbortError");
    const error = new Error(message);
    error.name = "AbortError";
    return error;
}

export function abortReason(signal?: AbortSignal): Error {
    if (signal?.reason instanceof Error) return signal.reason;
    return createAbortError();
}

export function isAbortError(error: unknown): boolean {
    return typeof error === "object" && error !== null && (error as { name?: string }).name === "AbortError";
}

export function throwIfAborted(signal?: AbortSignal) {
    if (signal?.aborted) throw abortReason(signal);
}

export type ScheduleOptions = { signal?: AbortSignal; priority?: SchedulerPriority };

type Task = {
    key: string;
    priority: SchedulerPriority;
    seq: number;
    run: (signal: AbortSignal) => Promise<unknown>;
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
    controller: AbortController;
    settled: boolean;
    started: boolean;
    detachSignal?: () => void;
};

/**
 * Priority queue with a hard concurrency limit. `interactive` runs before `background`,
 * FIFO within a priority. External abort either removes a queued task or aborts the
 * running task's signal while its concurrency slot stays busy until the runner settles.
 */
export class RenderScheduler {
    private readonly concurrency: number;
    private readonly order: SchedulerPriorityOrder;
    private readonly queue: Task[] = [];
    private readonly active = new Set<Task>();
    private seq = 0;

    constructor(options: { concurrency?: number; order?: SchedulerPriorityOrder } = {}) {
        this.concurrency = Math.max(1, Math.floor(options.concurrency ?? 2));
        this.order = options.order ?? ["interactive", "background"];
    }

    get pending() {
        return this.queue.length;
    }

    get activeCount() {
        return this.active.size;
    }

    get concurrencyLimit() {
        return this.concurrency;
    }

    schedule<T>(key: string, run: (signal: AbortSignal) => Promise<T>, options: ScheduleOptions = {}): Promise<T> {
        if (options.signal?.aborted) return Promise.reject(abortReason(options.signal));
        const priority = options.priority ?? "interactive";
        let task!: Task;
        const promise = new Promise<T>((resolve, reject) => {
            task = {
                key,
                priority,
                seq: ++this.seq,
                run,
                resolve: resolve as (value: unknown) => void,
                reject,
                controller: new AbortController(),
                settled: false,
                started: false,
            };
        });
        const abort = () => {
            if (task.settled) return;
            if (!task.started) {
                const index = this.queue.indexOf(task);
                if (index >= 0) this.queue.splice(index, 1);
                this.finish(task, { error: abortReason(options.signal) });
            } else {
                // Reject the waiter immediately; keep the active slot until the runner actually settles.
                this.finish(task, { error: abortReason(options.signal) });
                task.controller.abort(abortReason(options.signal));
            }
        };
        this.queue.push(task);
        if (options.signal) {
            options.signal.addEventListener("abort", abort, { once: true });
            task.detachSignal = () => options.signal!.removeEventListener("abort", abort);
        }
        this.pump();
        return promise;
    }

    cancel(key: string, reason: unknown = createAbortError()): boolean {
        const queued = this.queue.filter((task) => task.key === key);
        for (const task of queued) {
            const index = this.queue.indexOf(task);
            if (index >= 0) this.queue.splice(index, 1);
            this.finish(task, { error: reason });
        }
        return queued.length > 0;
    }

    cancelAll(reason: unknown = createAbortError()) {
        for (const task of this.queue.splice(0)) this.finish(task, { error: reason });
        for (const task of this.active) {
            if (!task.settled) this.finish(task, { error: reason });
            task.controller.abort(reason);
        }
    }

    private rank(priority: SchedulerPriority) {
        const index = this.order.indexOf(priority);
        return index < 0 ? this.order.length : index;
    }

    private nextTask() {
        let bestIndex = -1;
        let best: Task | undefined;
        for (let index = 0; index < this.queue.length; index++) {
            const task = this.queue[index];
            if (!best || this.rank(task.priority) < this.rank(best.priority) || (this.rank(task.priority) === this.rank(best.priority) && task.seq < best.seq)) {
                best = task;
                bestIndex = index;
            }
        }
        if (bestIndex >= 0) this.queue.splice(bestIndex, 1);
        return best;
    }

    private finish(task: Task, outcome: { value: unknown } | { error: unknown }) {
        if (task.settled) return;
        task.settled = true;
        task.detachSignal?.();
        task.detachSignal = undefined;
        if ("error" in outcome) task.reject(outcome.error);
        else task.resolve(outcome.value);
    }

    private pump() {
        while (this.active.size < this.concurrency && this.queue.length > 0) {
            const task = this.nextTask();
            if (!task) break;
            task.started = true;
            this.active.add(task);
            let runner: Promise<unknown>;
            try {
                runner = Promise.resolve(task.run(task.controller.signal));
            } catch (error) {
                runner = Promise.reject(error);
            }
            runner.then(
                (value) => this.finish(task, { value }),
                (error) => this.finish(task, { error }),
            ).finally(() => {
                this.active.delete(task);
                this.pump();
            });
        }
    }
}

export const DEFAULT_SETTLE_DELAY_MS = 140;

export type TimerApi = {
    setTimeout: (callback: () => void, ms: number) => unknown;
    clearTimeout: (handle: unknown) => void;
};

const defaultTimers: TimerApi = {
    setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Per-key trailing-edge debounce used for zoom/pan settle. */
export class SettleDebouncer {
    private readonly timers = new Map<string, unknown>();
    private readonly delayMs: number;
    private readonly timersApi: TimerApi;

    constructor(delayMs = DEFAULT_SETTLE_DELAY_MS, timersApi: TimerApi = defaultTimers) {
        this.delayMs = Math.max(0, delayMs);
        this.timersApi = timersApi;
    }

    get pendingCount() {
        return this.timers.size;
    }

    isPending(key: string) {
        return this.timers.has(key);
    }

    /** Schedules `run` after the delay, resetting any pending timer for the same key. */
    schedule(key: string, run: () => void) {
        this.cancel(key);
        const handle = this.timersApi.setTimeout(() => {
            this.timers.delete(key);
            run();
        }, this.delayMs);
        this.timers.set(key, handle);
    }

    cancel(key: string) {
        if (!this.timers.has(key)) return;
        this.timersApi.clearTimeout(this.timers.get(key));
        this.timers.delete(key);
    }

    cancelAll() {
        for (const handle of this.timers.values()) this.timersApi.clearTimeout(handle);
        this.timers.clear();
    }
}

/** Optional settle-state hook for callers that know about wheel/pan interaction. */
export function canUpgradeDuringInteraction(state: { interacting?: boolean; settling?: boolean; viewportDelta?: number }) {
    return !state.interacting && !state.settling && (state.viewportDelta ?? 0) === 0;
}
