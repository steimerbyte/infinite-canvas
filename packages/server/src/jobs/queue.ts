import { randomUUID } from "node:crypto";
import type { FsStorage } from "../storage/fs-storage.js";
import { logger } from "../utils/logger.js";
import {
    jobJsonSchema, jobRecordSchema, JobError,
    type JobHandler, type JobHandlerOptions, type JobJsonValue, type JobQueueOptions, type JobRecord, type JobStatus,
} from "./types.js";

type RegisteredHandler = {
    handler: JobHandler;
    concurrency: number;
    recoverable: boolean;
    timeoutMs?: number;
};

type RunningJob = {
    controller: AbortController;
    type: string;
    done: Promise<void>;
};

type JobOutcome = { ok: true; result: unknown } | { ok: false; error: unknown };

type JobFilter = { type?: string; status?: JobStatus };

function queuedRecord(record: JobRecord, runAt: number, updatedAt: number): JobRecord {
    const { startedAt: _startedAt, finishedAt: _finishedAt, error: _error, progress: _progress, ...rest } = record;
    return { ...rest, status: "queued", runAt, updatedAt };
}

function failureDetails(error: unknown): { code: string; message?: string; retryable: boolean } {
    if (error instanceof JobError) {
        return {
            code: error.code,
            ...(error.message && error.message !== error.code ? { message: error.message } : {}),
            retryable: error.retryable,
        };
    }
    const retryable = Boolean(error && typeof error === "object" && "retryable" in error && error.retryable === true);
    if (error instanceof Error) return { code: "JOB_FAILED", message: error.message, retryable };
    return { code: "JOB_FAILED", retryable };
}

export class JobQueue {
    private readonly records = new Map<string, JobRecord>();
    private readonly order = new Map<string, number>();
    private readonly handlers = new Map<string, RegisteredHandler>();
    private readonly running = new Map<string, RunningJob>();
    private timer?: NodeJS.Timeout;
    private chain: Promise<unknown> = Promise.resolve();
    private sequence = 0;
    private restored = false;
    private closed = false;
    private closePromise?: Promise<void>;
    private readonly globalConcurrency: number;
    readonly ready: Promise<void>;

    constructor(private storage: FsStorage, options: JobQueueOptions = {}) {
        const globalConcurrency = options.globalConcurrency ?? 2;
        if (!Number.isInteger(globalConcurrency) || globalConcurrency < 1) throw new JobError("JOB_INVALID", "Global concurrency must be a positive integer.");
        this.globalConcurrency = globalConcurrency;
        this.ready = this.restore();
        void this.ready.then(() => { this.restored = true; }, () => {});
    }

    private serialize<T>(operation: () => Promise<T>): Promise<T> {
        const result = this.chain.then(operation);
        this.chain = result.then(() => undefined, () => undefined);
        return result;
    }

    private async save(record: JobRecord) {
        await this.storage.save("jobs", record.id, jobRecordSchema.parse(record), "jobs");
    }

    private async restore() {
        const rows = await this.storage.list("jobs");
        await this.serialize(async () => {
            const now = Date.now();
            for (const row of rows) {
                const parsed = jobRecordSchema.safeParse(row.value);
                if (!parsed.success || parsed.data.id !== row.key) {
                    logger.error("Skipping invalid job record", { key: row.key, error: parsed.success ? "Record id does not match key" : parsed.error });
                    continue;
                }
                let record = parsed.data;
                this.order.set(record.id, ++this.sequence);
                if (record.cancelRequested && (record.status === "running" || record.status === "queued")) {
                    record = { ...record, status: "cancelled", finishedAt: now, updatedAt: now };
                    await this.save(record);
                } else if (record.status === "running") {
                    const registration = this.handlers.get(record.type);
                    record = registration?.recoverable
                        ? queuedRecord(record, record.runAt, now)
                        : { ...record, status: "failed", error: { code: "JOB_INTERRUPTED" }, finishedAt: now, updatedAt: now };
                    await this.save(record);
                }
                this.records.set(record.id, record);
            }
            await this.pump();
        });
    }

    register(type: string, handler: JobHandler, options: JobHandlerOptions = {}) {
        if (!type) throw new JobError("JOB_INVALID", "Job type must not be empty.");
        const concurrency = options.concurrency ?? 1;
        if (!Number.isInteger(concurrency) || concurrency < 1) throw new JobError("JOB_INVALID", "Handler concurrency must be a positive integer.");
        if (options.timeoutMs !== undefined && (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0)) throw new JobError("JOB_INVALID", "Handler timeout must be positive.");
        this.handlers.set(type, {
            handler, concurrency, recoverable: options.recoverable === true,
            ...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
        });
        if (this.restored) this.kick();
    }

    async enqueue(type: string, payload: unknown = {}, options: { priority?: number; maxAttempts?: number; runAt?: number } = {}): Promise<JobRecord> {
        await this.ready;
        if (this.closed) throw new JobError("JOB_QUEUE_CLOSED", "The job queue is closing.");
        if (!this.handlers.has(type)) throw new JobError("JOB_UNKNOWN_TYPE", `Unknown job type: ${type}`);
        const priority = options.priority ?? 0;
        if (!Number.isInteger(priority)) throw new JobError("JOB_INVALID", "Job priority must be an integer.");
        const maxAttempts = options.maxAttempts ?? 3;
        if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new JobError("JOB_INVALID", "maxAttempts must be a positive integer.");
        const now = Date.now();
        const runAt = options.runAt ?? now;
        if (!Number.isFinite(runAt)) throw new JobError("JOB_INVALID", "runAt must be a finite timestamp.");
        const candidate = {
            id: `job-${randomUUID()}`, type, status: "queued", priority, payload,
            attempts: 0, maxAttempts, runAt, createdAt: now, updatedAt: now,
        };
        const parsed = jobRecordSchema.safeParse(candidate);
        if (!parsed.success) throw new JobError("JOB_INVALID", "Job payload must be JSON-serializable.", false, { cause: parsed.error });
        const record = parsed.data;
        await this.serialize(async () => {
            await this.save(record);
            this.records.set(record.id, record);
            this.order.set(record.id, ++this.sequence);
            await this.pump();
        });
        const stored = this.records.get(record.id) ?? record;
        return structuredClone(stored);
    }

    async get(id: string): Promise<JobRecord | null> {
        await this.ready;
        const record = this.records.get(id);
        return record ? structuredClone(record) : null;
    }

    async list(filter: JobFilter = {}): Promise<JobRecord[]> {
        await this.ready;
        return [...this.records.values()]
            .filter((record) => (filter.type === undefined || record.type === filter.type) && (filter.status === undefined || record.status === filter.status))
            .sort((a, b) => b.createdAt - a.createdAt || (this.order.get(b.id) ?? 0) - (this.order.get(a.id) ?? 0))
            .map((record) => structuredClone(record));
    }

    async cancel(id: string): Promise<JobRecord> {
        await this.ready;
        const result = await this.serialize(async () => {
            const record = this.records.get(id);
            if (!record) throw new JobError("JOB_NOT_FOUND", `Job ${id} was not found.`);
            if (record.status === "completed" || record.status === "failed" || record.status === "cancelled") return record;
            const now = Date.now();
            const next: JobRecord = { ...record, status: "cancelled", cancelRequested: true, finishedAt: now, updatedAt: now };
            this.records.set(id, next);
            await this.save(next);
            const running = this.running.get(id);
            if (running) running.controller.abort(new JobError("JOB_CANCELLED", "Job was cancelled."));
            this.scheduleTimer();
            return next;
        });
        return structuredClone(result);
    }

    close(): Promise<void> {
        return this.closePromise ??= this.performClose();
    }

    private async performClose() {
        try { await this.ready; } catch { /* Nothing was restored. */ }
        this.closed = true;
        if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
        let entries: [string, RunningJob][] = [];
        await this.serialize(async () => {
            entries = [...this.running.entries()];
            const now = Date.now();
            for (const [id] of entries) {
                const record = this.records.get(id);
                if (!record || record.status !== "running") continue;
                const registration = this.handlers.get(record.type);
                const next: JobRecord = registration?.recoverable
                    ? queuedRecord(record, record.runAt, now)
                    : { ...record, status: "failed", error: { code: "JOB_INTERRUPTED" }, finishedAt: now, updatedAt: now };
                this.records.set(id, next);
                await this.save(next);
            }
        });
        for (const [, entry] of entries) entry.controller.abort(new JobError("JOB_CLOSED", "Job queue is closing."));
        await Promise.allSettled(entries.map(([, entry]) => entry.done));
        await this.serialize(async () => undefined);
    }

    private kick() {
        if (this.closed) return;
        void this.serialize(async () => this.pump()).catch((error: unknown) => logger.error("Job scheduling failed", { error }));
    }

    private scheduleTimer() {
        if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
        if (this.closed) return;
        const now = Date.now();
        let next = Infinity;
        for (const record of this.records.values()) {
            if (record.status !== "queued" || !this.handlers.has(record.type)) continue;
            if (record.runAt > now && record.runAt < next) next = record.runAt;
        }
        if (next === Infinity) return;
        this.timer = setTimeout(() => {
            this.timer = undefined;
            this.kick();
        }, Math.max(0, next - Date.now()));
    }

    private async pump() {
        if (this.closed) return;
        const now = Date.now();
        const queued = [...this.records.values()]
            .filter((record) => record.status === "queued" && record.runAt <= now && this.handlers.has(record.type))
            .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt ||
                (this.order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (this.order.get(b.id) ?? Number.MAX_SAFE_INTEGER));
        for (const record of queued) {
            if (this.closed) break;
            if (this.running.size >= this.globalConcurrency) break;
            const registration = this.handlers.get(record.type);
            if (!registration) continue;
            let typeRunning = 0;
            for (const running of this.running.values()) if (running.type === record.type) typeRunning += 1;
            if (typeRunning >= registration.concurrency) continue;
            await this.launch(record, registration);
        }
        this.scheduleTimer();
    }

    private async launch(record: JobRecord, registration: RegisteredHandler) {
        const now = Date.now();
        const { finishedAt: _finishedAt, error: _error, ...rest } = record;
        const next: JobRecord = { ...rest, status: "running", attempts: record.attempts + 1, startedAt: now, updatedAt: now };
        await this.save(next);
        this.records.set(next.id, next);
        const controller = new AbortController();
        const entry: RunningJob = { controller, type: next.type, done: Promise.resolve() };
        this.running.set(next.id, entry);
        entry.done = this.executeJob(structuredClone(next), registration, controller);
    }

    private async executeJob(job: JobRecord, registration: RegisteredHandler, controller: AbortController) {
        let timedOut = false;
        let timer: NodeJS.Timeout | undefined;
        if (registration.timeoutMs !== undefined) {
            timer = setTimeout(() => {
                timedOut = true;
                controller.abort(new JobError("JOB_TIMEOUT", "Job timed out."));
            }, registration.timeoutMs);
        }
        const progress = (value: number) => {
            if (!Number.isFinite(value)) return;
            const clamped = Math.min(1, Math.max(0, value));
            void this.serialize(async () => {
                if (this.closed) return;
                const current = this.records.get(job.id);
                if (!current || current.status !== "running" || current.progress === clamped) return;
                const next: JobRecord = { ...current, progress: clamped, updatedAt: Date.now() };
                await this.save(next);
                this.records.set(job.id, next);
            }).catch((error: unknown) => logger.error("Failed to update job progress", { id: job.id, error }));
        };
        let outcome: JobOutcome;
        try {
            const result = await registration.handler({ job, signal: controller.signal, progress });
            outcome = timedOut ? { ok: false, error: new JobError("JOB_TIMEOUT", "Job timed out.") } : { ok: true, result };
        } catch (error) {
            outcome = { ok: false, error: timedOut ? new JobError("JOB_TIMEOUT", "Job timed out.") : error };
        } finally {
            clearTimeout(timer);
        }
        await this.serialize(async () => {
            await this.finishJob(job.id, outcome);
            if (!this.closed) await this.pump();
        });
    }

    private async finishJob(id: string, outcome: JobOutcome) {
        this.running.delete(id);
        const current = this.records.get(id);
        if (!current || current.status !== "running") return;
        const now = Date.now();
        let completed = outcome.ok;
        let result: JobJsonValue | undefined;
        let retryable = false;
        let errorInfo: { code: string; message?: string } | undefined;
        if (outcome.ok) {
            if (outcome.result !== undefined) {
                const parsed = jobJsonSchema.safeParse(outcome.result);
                if (parsed.success) result = parsed.data;
                else { completed = false; errorInfo = { code: "JOB_RESULT_INVALID", message: "Job result is not JSON-serializable." }; }
            }
        } else {
            const details = failureDetails(outcome.error);
            errorInfo = { code: details.code, ...(details.message !== undefined && { message: details.message }) };
            retryable = details.retryable;
        }
        let next: JobRecord;
        if (completed) {
            next = { ...current, status: "completed", finishedAt: now, updatedAt: now, ...(result !== undefined && { result }) };
        } else if (retryable && current.attempts < current.maxAttempts) {
            const delay = Math.min(30_000, 500 * 2 ** Math.max(0, current.attempts - 1));
            next = queuedRecord(current, now + delay, now);
        } else {
            next = { ...current, status: "failed", error: errorInfo ?? { code: "JOB_FAILED" }, finishedAt: now, updatedAt: now };
        }
        this.records.set(id, next);
        await this.save(next);
    }
}
