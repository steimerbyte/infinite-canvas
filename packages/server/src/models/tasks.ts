import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { ModelExecutionError, type LocalModelRequest, type ModelTaskTarget, type ModelTask, type ModelErrorCode } from "@infinite-canvas/shared/model-http";
import type { ModelCallUpstream } from "@infinite-canvas/shared/model-calls";
import type { FsStorage } from "../storage/fs-storage.js";
import { logger } from "../utils/logger.js";
import { toModelError } from "@infinite-canvas/model-runtime/execute";
import { executeModel, type RemoteVideo } from "./execute.js";

type TaskRecord = { snapshot: ModelTask; fingerprint: string; request?: LocalModelRequest; remote?: RemoteVideo };
const taskStatuses: ReadonlySet<unknown> = new Set(["running", "completed", "failed", "interrupted", "cancelled", "paused"]);

function isTaskRecord(key: unknown, value: unknown): value is TaskRecord {
    if (typeof key !== "string" || !key || !value || typeof value !== "object") return false;
    const record = value as Partial<TaskRecord>;
    if (typeof record.fingerprint !== "string") return false;
    const snapshot = record.snapshot as Partial<ModelTask> | undefined;
    if (!snapshot || typeof snapshot !== "object") return false;
    if (snapshot.taskId !== key || !taskStatuses.has(snapshot.status)) return false;
    if (record.remote !== undefined && (!record.remote || typeof record.remote !== "object")) return false;
    if (record.request !== undefined && (!record.request || typeof record.request !== "object")) return false;
    return true;
}
type Worker = { controller: AbortController; started: Promise<void>; done: Promise<void> };

/** Error code and model service message for display on the page. */
export function modelErrorInfo(error: unknown): { code: ModelErrorCode; message?: string } {
    const mapped = toModelError(error);
    const { code, detail } = mapped instanceof ModelExecutionError ? mapped : new ModelExecutionError("MODEL_FAILED");
    logger.warn("Model execution failed", { name: error instanceof Error ? error.name : "Error", code });
    return { code, message: detail };
}

export class ModelTasks {
    private workers = new Map<string, Worker>();
    private opening = new Map<string, Promise<ModelTask>>();
    private closing = false;
    private writeFailures = new Set<string>();
    private records = new Map<string, TaskRecord>();
    private observers = new Map<string, Set<() => void>>();
    readonly ready: Promise<void>;

    constructor(private storage: FsStorage) {
        this.ready = this.restore();
    }

    private async restore() {
        for (const row of await this.storage.list("task")) {
            try {
                if (!isTaskRecord(row.key, row.value)) {
                    logger.error("Skipping invalid task record", { key: typeof row.key === "string" ? row.key : undefined, code: "INVALID_TASK_RECORD" });
                    continue;
                }
                const taskId = row.key;
                let record = row.value;
                const { status, code } = record.snapshot;
                if (record.remote && !record.remote.channelFingerprint && (status === "running" || status === "paused")) {
                    if (status !== "paused" || code !== "MODEL_LOCAL_VIDEO_CONNECTION_UNVERIFIED") {
                        const snapshot: ModelTask = { ...record.snapshot, status: "paused", code: "MODEL_LOCAL_VIDEO_CONNECTION_UNVERIFIED", updatedAt: Date.now(), revision: randomUUID() };
                        record = { ...record, snapshot };
                        await this.storage.save("task", taskId, record, "models");
                    }
                    this.records.set(taskId, record);
                    continue;
                }
                if (record.snapshot.status !== "running") {
                    this.records.set(taskId, record);
                    continue;
                }
                if (record.remote) {
                    this.records.set(taskId, record);
                    this.launch(record);
                    continue;
                }
                const snapshot: ModelTask = { ...record.snapshot, status: record.request ? "paused" : "interrupted", code: record.request ? "MODEL_TASK_RESUMABLE" : "MODEL_TASK_INTERRUPTED", updatedAt: Date.now(), revision: randomUUID() };
                record = { ...record, snapshot };
                await this.storage.save("task", taskId, record, "models");
                this.records.set(taskId, record);
            } catch (error) {
                const code = error instanceof Error ? (error as NodeJS.ErrnoException).code ?? error.name : "UNKNOWN";
                logger.error("Task record could not be restored", { key: typeof row.key === "string" ? row.key : undefined, code });
            }
        }
    }

    private async loadRecord(taskId: string): Promise<TaskRecord | undefined> {
        const row = await this.storage.read<TaskRecord>("task", taskId);
        const record = row?.value ?? undefined;
        if (record && !this.records.has(taskId) && isTaskRecord(taskId, record)) this.records.set(taskId, record);
        return this.records.get(taskId) ?? record;
    }

    async submit(taskId: string, request: LocalModelRequest, target?: ModelTaskTarget): Promise<ModelTask> {
        await this.ready;
        if (this.closing) throw new ModelExecutionError("MODEL_UNAVAILABLE");
        if (request.action === "video-query") throw new ModelExecutionError("MODEL_CONFIG_MISSING");
        const fingerprint = createHash("sha256").update(JSON.stringify([request, target])).digest("hex");
        const opening = this.opening.get(taskId);
        if (opening) await opening;
        const action = request.action;
        const create = async () => {
            const existing = this.records.get(taskId) ?? await this.loadRecord(taskId);
            if (existing) {
                if (existing.fingerprint !== fingerprint) throw new ModelExecutionError("MODEL_TASK_CONFLICT");
                return existing.snapshot;
            }
            const createdAt = Date.now();
            const snapshot: ModelTask = { taskId, action, status: "running", model: request.call.model, target, createdAt, updatedAt: createdAt, revision: randomUUID() };
            const record: TaskRecord = { snapshot, fingerprint, request };
            await this.storage.save("task", taskId, record, "models");
            this.records.set(taskId, record);
            this.launch(record, request);
            return snapshot;
        };
        const pending = create();
        this.opening.set(taskId, pending);
        try { return await pending; } finally { if (this.opening.get(taskId) === pending) this.opening.delete(taskId); }
    }

    private launch(record: TaskRecord, request?: LocalModelRequest) {
        const { taskId } = record.snapshot;
        const active = this.workers.get(taskId);
        if (active || this.closing) return active?.started;
        const controller = new AbortController();
        const { signal } = controller;
        const save = async (patch: Partial<ModelTask>) => {
            const snapshot = { ...record.snapshot, ...patch, updatedAt: Date.now(), revision: randomUUID() };
            await this.storage.save("task", taskId, { ...record, snapshot }, "models");
            this.writeFailures.delete(taskId);
            record.snapshot = snapshot;
            this.records.set(taskId, record);
            for (const wake of this.observers.get(taskId) ?? []) wake();
        };
        const started = request ? Promise.resolve() : save({ status: "running", code: undefined, message: undefined });
        const run = async () => {
            let pendingWrite = Promise.resolve();
            let latestText = record.snapshot.text;
            // Only the submission-phase request is saved; subsequent queries repeat at a fixed interval and are not written to the task record.
            const upstream: ModelCallUpstream[] = [];
            const onText = (text: string) => {
                latestText = text;
                pendingWrite = pendingWrite.then(async () => {
                    if (latestText !== record.snapshot.text) await save({ text: latestText });
                });
                void pendingWrite.catch(() => {});
            };
            try {
                await started;
                if (request) {
                    const result = await executeModel(this.storage, request, signal, onText, { taskId, onUpstream: (entry) => upstream.push(entry) });
                    await pendingWrite;
                    if (typeof result === "object" && "upstreamId" in result) {
                        record.remote = result;
                        await save({ upstream });
                    } else {
                        if (typeof result === "object" && "pending" in result) throw new ModelExecutionError("MODEL_RESULT_MISSING");
                        await save({ status: "completed", result, upstream });
                        return;
                    }
                }
                const remote = record.remote!;
                for (let attempt = 0; attempt < 120; attempt++) {
                    signal.throwIfAborted();
                    const result = await executeModel(this.storage, { action: "video-query", call: remote.call }, signal, onText, { taskId, remote });
                    if (typeof result === "object" && "collection" in result) {
                        await save({ status: "completed", result });
                        return;
                    }
                    if (attempt < 119) await delay(2500, undefined, { signal });
                }
                await save({ status: "paused", code: "MODEL_TASK_PAUSED" });
            } catch (error) {
                await pendingWrite.catch(() => {});
                if (signal.aborted) {
                    if (this.closing && record.remote) return;
                    if (this.closing && request) await save({ status: "paused", code: "MODEL_TASK_RESUMABLE" });
                    else await save(this.closing ? { status: "interrupted", code: "MODEL_TASK_INTERRUPTED" } : { status: "cancelled", code: "MODEL_TASK_CANCELLED" });
                } else {
                    const { code, message } = modelErrorInfo(error);
                    const pauseCode = code === "MODEL_VIDEO_CONNECTION_CHANGED" || code === "MODEL_LOCAL_VIDEO_CONNECTION_UNVERIFIED" ? code : "MODEL_TASK_PAUSED";
                    await save(record.remote && code !== "MODEL_TASK_FAILED" ? { status: "paused", code: pauseCode, message: undefined } : { status: "failed", code, message, ...(request && { upstream }) });
                }
            }
        };
        const done = run().catch((error) => {
            this.writeFailures.add(taskId);
            for (const wake of this.observers.get(taskId) ?? []) wake();
            logger.error("Task could not be saved", { taskId, error });
        }).finally(() => this.workers.delete(taskId));
        this.workers.set(taskId, { controller, started, done });
        return started;
    }

    async read(taskId: string, after: string | undefined, signal: AbortSignal): Promise<ModelTask> {
        await this.ready;
        // Subscribe before reading so a terminal state written between the two is not missed.
        let wake!: () => void;
        const changed = new Promise<void>((resolve) => { wake = resolve; });
        const observers = this.observers.get(taskId) ?? new Set();
        this.observers.set(taskId, observers);
        observers.add(wake);
        signal.addEventListener("abort", wake, { once: true });
        try {
            signal.throwIfAborted();
            const record = this.records.get(taskId) ?? await this.loadRecord(taskId);
            if (!record) throw new ModelExecutionError("MODEL_TASK_MISSING");
            if (this.writeFailures.has(taskId)) throw new ModelExecutionError("MODEL_UNAVAILABLE");
            const task = record.snapshot;
            if (task.status !== "running" || task.revision !== after) return task;
            await changed;
            signal.throwIfAborted();
            if (this.writeFailures.has(taskId)) throw new ModelExecutionError("MODEL_UNAVAILABLE");
            const latest = this.records.get(taskId) ?? await this.loadRecord(taskId);
            return latest!.snapshot;
        } finally {
            observers.delete(wake);
            if (!observers.size) this.observers.delete(taskId);
            signal.removeEventListener("abort", wake);
        }
    }

    async resume(taskId: string) {
        await this.ready;
        if (this.closing) throw new ModelExecutionError("MODEL_UNAVAILABLE");
        const record = this.records.get(taskId) ?? await this.loadRecord(taskId);
        if (!record) throw new ModelExecutionError("MODEL_TASK_MISSING");
        if (record.snapshot.status !== "paused") return;
        await this.workers.get(taskId)?.done;
        const latest = this.records.get(taskId) ?? await this.loadRecord(taskId);
        if (!latest || latest.snapshot.status !== "paused" || this.workers.has(taskId)) return;
        if (latest.remote?.channelFingerprint) {
            await this.launch(latest);
            return;
        }
        // A task paused by a service stop keeps its outgoing request; Retry resumes that exact request under the same task ID.
        if (latest.remote || !latest.request) return;
        const snapshot: ModelTask = { ...latest.snapshot, status: "running", code: undefined, message: undefined, text: undefined, result: undefined, upstream: undefined, updatedAt: Date.now(), revision: randomUUID() };
        const next: TaskRecord = { ...latest, snapshot };
        await this.storage.save("task", taskId, next, "models");
        this.records.set(taskId, next);
        await this.launch(next, latest.request);
    }

    async cancel(taskId: string) {
        await this.ready;
        await this.opening.get(taskId);
        const worker = this.workers.get(taskId);
        worker?.controller.abort();
        await worker?.done;
    }

    async close() {
        this.closing = true;
        await this.ready;
        await Promise.allSettled(this.opening.values());
        for (const worker of this.workers.values()) worker.controller.abort();
        await Promise.allSettled([...this.workers.values()].map((worker) => worker.done));
    }
}
