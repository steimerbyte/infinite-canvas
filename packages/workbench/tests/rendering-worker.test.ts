import assert from "node:assert/strict";
import { test } from "node:test";
import {
    RenderWorkerPool,
    WORKER_CRASH_ERROR,
    WORKER_TERMINATED_ERROR,
    WORKER_TIMEOUT_ERROR,
    WORKER_UNSUPPORTED_ERROR,
    getDefaultWorkerPool,
    getDefaultWorkerPoolStats,
    isWorkerRenderingSupported,
    runWorkerJob,
    type WorkerCancelRequest,
    type WorkerJobRequest,
    type WorkerLike,
    type WorkerResponseMessage,
} from "../src/lib/canvas/rendering/worker-bridge";
import { TierCache, selectMidTierEdge, tierCacheKey, type TierStorage } from "../src/lib/canvas/rendering/tier-cache";
import type { TimerApi } from "../src/lib/canvas/rendering/scheduler";

type Posted = { message: unknown; transfer?: Transferable[] };

class FakeWorker implements WorkerLike {
    posted: Posted[] = [];
    terminated = false;
    private listeners = new Map<string, Set<(event: unknown) => void>>();

    postMessage(message: unknown, transfer?: Transferable[]) {
        if (this.terminated) throw new Error("Worker terminated");
        this.posted.push({ message, transfer });
    }

    terminate() {
        this.terminated = true;
    }

    addEventListener(type: string, listener: (event: unknown) => void) {
        let set = this.listeners.get(type);
        if (!set) {
            set = new Set();
            this.listeners.set(type, set);
        }
        set.add(listener);
    }

    removeEventListener(type: string, listener: (event: unknown) => void) {
        this.listeners.get(type)?.delete(listener);
    }

    emit(type: string, event: unknown) {
        for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
    }

    jobMessages(): WorkerJobRequest[] {
        return this.posted.map((entry) => entry.message).filter((message): message is WorkerJobRequest => typeof message === "object" && message !== null && (message as WorkerCancelRequest).kind !== "cancel");
    }

    cancelMessages(): WorkerCancelRequest[] {
        return this.posted.map((entry) => entry.message).filter((message): message is WorkerCancelRequest => typeof message === "object" && message !== null && (message as WorkerCancelRequest).kind === "cancel");
    }

    respond(id: number, result: unknown) {
        const data: WorkerResponseMessage = { id, ok: true, result };
        this.emit("message", { data });
    }

    fail(id: number, name: string, message: string) {
        const data: WorkerResponseMessage = { id, ok: false, error: { name, message } };
        this.emit("message", { data });
    }
}

function fakeTimers() {
    let nextHandle = 1;
    const pending = new Map<number, { callback: () => void; ms: number }>();
    const timers: TimerApi = {
        setTimeout(callback, ms) {
            const handle = nextHandle++;
            pending.set(handle, { callback, ms });
            return handle;
        },
        clearTimeout(handle) {
            pending.delete(handle as number);
        },
    };
    return {
        timers,
        count: () => pending.size,
        fireAll: () => {
            for (const [handle, entry] of [...pending.entries()]) {
                pending.delete(handle);
                entry.callback();
            }
        },
    };
}

function fakeBitmap() {
    return { width: 16, height: 16, closed: 0, close() { this.closed += 1; } } as unknown as ImageBitmap & { closed: number };
}

async function flush() {
    for (let index = 0; index < 6; index++) await Promise.resolve();
}

class MemoryTierStorage implements TierStorage {
    items = new Map<string, unknown>();
    async getItem<T>(key: string): Promise<T | null> {
        return (this.items.has(key) ? this.items.get(key) as T : null);
    }
    async setItem<T>(key: string, value: T): Promise<T | null> {
        this.items.set(key, value);
        return value;
    }
    async removeItem(key: string): Promise<void> {
        this.items.delete(key);
    }
}

function blobOfSize(size: number) {
    return { size } as Blob;
}

test("worker bridge stays importable without DOM/Worker globals and rejects with WorkerUnsupportedError", async () => {
    assert.equal(isWorkerRenderingSupported(), false);
    assert.equal(getDefaultWorkerPool(), undefined);
    assert.equal(getDefaultWorkerPoolStats(), null);
    await assert.rejects(
        runWorkerJob("thumbnail", { blob: new Blob(["x"]), maxEdge: 768 }),
        (error: unknown) => error instanceof Error && error.name === WORKER_UNSUPPORTED_ERROR,
    );
});

test("RenderWorkerPool creates workers lazily, caps at maxWorkers and dispatches queued work on completion", async () => {
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({
        maxWorkers: 2,
        workerFactory: () => {
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
        },
    });
    assert.equal(workers.length, 0);
    assert.deepEqual(pool.stats, { workers: 0, active: 0, queued: 0, pending: 0, heavyActive: 0 });

    const first = pool.submit("thumbnail", { blob: new Blob(["a"]), maxEdge: 768 });
    assert.equal(workers.length, 1);
    const second = pool.submit("thumbnail", { blob: new Blob(["b"]), maxEdge: 768 });
    assert.equal(workers.length, 2);
    const third = pool.submit("thumbnail", { blob: new Blob(["c"]), maxEdge: 768 });
    assert.equal(workers.length, 2);
    assert.deepEqual(pool.stats, { workers: 2, active: 2, queued: 1, pending: 3, heavyActive: 0 });

    const request1 = workers[0].jobMessages()[0];
    const request2 = workers[1].jobMessages()[0];
    workers[0].respond(request1.id, "thumb-1");
    assert.equal(await first, "thumb-1");
    assert.equal(workers[0].jobMessages().length, 2, "queued job is dispatched to the idle worker");
    assert.equal(workers[1].jobMessages().length, 1);
    assert.equal(pool.stats.queued, 0);

    const request3 = workers[0].jobMessages()[1];
    workers[1].respond(request2.id, "thumb-2");
    workers[0].respond(request3.id, "thumb-3");
    assert.equal(await second, "thumb-2");
    assert.equal(await third, "thumb-3");
    assert.equal(pool.stats.pending, 0);
    assert.equal(pool.stats.active, 0);
    assert.equal(pool.stats.workers, 2, "workers stay alive for reuse");
    pool.terminate();
    assert.ok(workers.every((worker) => worker.terminated));
});

test("RenderWorkerPool prefers interactive jobs over older background jobs", async () => {
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({ maxWorkers: 1, workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } });
    const background1 = pool.submit("thumbnail", { blob: new Blob(["1"]), maxEdge: 768 }, { priority: "background" });
    const background2 = pool.submit("thumbnail", { blob: new Blob(["2"]), maxEdge: 768 }, { priority: "background" });
    const interactive = pool.submit("thumbnail", { blob: new Blob(["3"]), maxEdge: 768 }, { priority: "interactive" });
    const worker = workers[0];
    const ids = worker.jobMessages().map((message) => message.id);
    assert.equal(ids.length, 1);
    assert.equal(worker.jobMessages()[0].priority, "background");
    assert.equal(pool.stats.queued, 2);

    worker.respond(ids[0], "first");
    assert.equal(await background1, "first");
    assert.equal(worker.jobMessages()[1].priority, "interactive");
    worker.respond(worker.jobMessages()[1].id, "interactive");
    assert.equal(await interactive, "interactive");
    assert.equal(worker.jobMessages()[2].priority, "background");
    worker.respond(worker.jobMessages()[2].id, "background2");
    assert.equal(await background2, "background2");
    pool.terminate();
});

test("RenderWorkerPool enforces heavy-job concurrency (tier/lut-bake) while light jobs use a second worker", async () => {
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({ maxWorkers: 2, heavyConcurrency: 1, workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } });
    const tier1 = pool.submit("tier", { blob: new Blob(["t1"]), edge: 1536 });
    const tier2 = pool.submit("tier", { blob: new Blob(["t2"]), edge: 2048 });
    const thumb = pool.submit("thumbnail", { blob: new Blob(["t"]), maxEdge: 768 });
    assert.equal(pool.stats.workers, 2);
    assert.equal(pool.stats.heavyActive, 1);
    assert.equal(pool.stats.queued, 1);
    assert.equal(workers[0].jobMessages().length, 1);
    assert.equal(workers[0].jobMessages()[0].kind, "tier");
    assert.equal(workers[1].jobMessages().length, 1);
    assert.equal(workers[1].jobMessages()[0].kind, "thumbnail");

    workers[0].respond(workers[0].jobMessages()[0].id, "tier1");
    assert.equal(await tier1, "tier1");
    assert.equal(workers[0].jobMessages().length, 2, "second tier starts after the first finishes");
    assert.equal(workers[0].jobMessages()[1].kind, "tier");
    assert.equal(pool.stats.heavyActive, 1);

    workers[0].respond(workers[0].jobMessages()[1].id, "tier2");
    workers[1].respond(workers[1].jobMessages()[0].id, "thumb");
    assert.equal(await tier2, "tier2");
    assert.equal(await thumb, "thumb");
    assert.equal(pool.stats.heavyActive, 0);
    pool.terminate();
});

test("RenderWorkerPool cancel keeps the slot busy until the worker answers and releases stale results", async () => {
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({ maxWorkers: 1, workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } });
    const bitmap = fakeBitmap();
    const running = pool.submit("lut-preview", { sourceKey: "source-a", mix: 0 });
    const worker = workers[0];
    const runningId = worker.jobMessages()[0].id;
    pool.cancel(runningId);
    await assert.rejects(running, (error: unknown) => error instanceof Error && error.name === "AbortError");
    assert.equal(worker.cancelMessages().length, 1);
    assert.equal(worker.cancelMessages()[0].payload.targetId, runningId);
    assert.equal(pool.stats.active, 1, "slot remains busy until the worker responds to the cancelled job");
    assert.equal(worker.terminated, false);

    const queuedController = new AbortController();
    const queued = pool.submit("thumbnail", { blob: new Blob(["q"]), maxEdge: 768 }, { signal: queuedController.signal });
    assert.equal(pool.stats.queued, 1);
    queuedController.abort();
    await assert.rejects(queued, (error: unknown) => error instanceof Error && error.name === "AbortError");
    assert.equal(pool.stats.queued, 0);
    assert.equal(worker.posted.length, 2, "cancelling a queued job posts no worker message");

    const after = pool.submit("lut-preview", { sourceKey: "source-b", mix: 0 });
    assert.equal(worker.jobMessages().length, 1, "new job waits for the cancelled job's stale response");
    worker.respond(runningId, bitmap);
    assert.equal(bitmap.closed, 1, "stale ImageBitmap result is closed");
    assert.equal(worker.jobMessages().length, 2);
    const afterId = worker.jobMessages()[1].id;
    const nextBitmap = fakeBitmap();
    worker.respond(afterId, nextBitmap);
    assert.equal(await after, nextBitmap);
    assert.equal(nextBitmap.closed, 0);
    pool.terminate();
});

test("RenderWorkerPool per-key supersession and generations reject stale jobs", async () => {
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({ maxWorkers: 1, workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } });
    const first = pool.submit("thumbnail", { blob: new Blob(["1"]), maxEdge: 768 }, { key: "node-preview", generation: 1 });
    const second = pool.submit("thumbnail", { blob: new Blob(["2"]), maxEdge: 768 }, { key: "node-preview", generation: 2 });
    const worker = workers[0];
    await assert.rejects(first, (error: unknown) => error instanceof Error && error.name === "AbortError");
    assert.equal(worker.cancelMessages().length, 1);
    worker.respond(worker.jobMessages()[0].id, "stale");
    assert.equal(worker.jobMessages().length, 2, "newer job is dispatched after the stale response");
    worker.respond(worker.jobMessages()[1].id, "fresh");
    assert.equal(await second, "fresh");

    const messageCount = worker.posted.length;
    await assert.rejects(
        pool.submit("thumbnail", { blob: new Blob(["old"]), maxEdge: 768 }, { key: "node-preview", generation: 1 }),
        (error: unknown) => error instanceof Error && error.name === "AbortError",
    );
    assert.equal(worker.posted.length, messageCount, "stale generation is rejected before reaching the worker");
    pool.terminate();
});

test("RenderWorkerPool timeout terminates the worker, rejects with WorkerTimeoutError and recreates lazily", async () => {
    const clock = fakeTimers();
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({ maxWorkers: 1, timers: clock.timers, workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } });
    const timedOut = pool.submit("thumbnail", { blob: new Blob(["slow"]), maxEdge: 768 }, { timeoutMs: 50 });
    assert.equal(clock.count(), 1);
    clock.fireAll();
    await assert.rejects(timedOut, (error: unknown) => error instanceof Error && error.name === WORKER_TIMEOUT_ERROR);
    assert.equal(workers[0].terminated, true);
    assert.equal(clock.count(), 0);
    assert.deepEqual(pool.stats, { workers: 0, active: 0, queued: 0, pending: 0, heavyActive: 0 });

    const next = pool.submit("thumbnail", { blob: new Blob(["next"]), maxEdge: 768 });
    assert.equal(workers.length, 2);
    const request = workers[1].jobMessages()[0];
    workers[1].respond(request.id, "ok");
    assert.equal(await next, "ok");
    assert.equal(clock.count(), 0);
    pool.terminate();
});

test("RenderWorkerPool crash rejects the active job, terminates the worker and ignores late messages", async () => {
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({ maxWorkers: 1, workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } });
    const crashed = pool.submit("tier", { blob: new Blob(["x"]), edge: 1536 });
    const first = workers[0];
    first.emit("error", { message: "boom" });
    await assert.rejects(crashed, (error: unknown) => error instanceof Error && error.name === WORKER_CRASH_ERROR && error.message === "boom");
    assert.equal(first.terminated, true);
    assert.deepEqual(pool.stats, { workers: 0, active: 0, queued: 0, pending: 0, heavyActive: 0 });

    const recovered = pool.submit("thumbnail", { blob: new Blob(["y"]), maxEdge: 768 });
    assert.equal(workers.length, 2);
    const second = workers[1];
    const secondRequest = second.jobMessages()[0];
    const lateBitmap = fakeBitmap();
    first.respond(999, lateBitmap);
    assert.equal(lateBitmap.closed, 1, "late results from a replaced worker are released");
    second.respond(secondRequest.id, "recovered");
    assert.equal(await recovered, "recovered");
    pool.terminate();
});

test("RenderWorkerPool terminate rejects running and queued jobs and refuses new work", async () => {
    const clock = fakeTimers();
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({ maxWorkers: 1, timers: clock.timers, workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } });
    const running = pool.submit("tier", { blob: new Blob(["r"]), edge: 1536 });
    const queued = pool.submit("thumbnail", { blob: new Blob(["q"]), maxEdge: 768 });
    assert.equal(pool.stats.queued, 1);
    pool.terminate();
    await assert.rejects(running, (error: unknown) => error instanceof Error && error.name === WORKER_TERMINATED_ERROR);
    await assert.rejects(queued, (error: unknown) => error instanceof Error && error.name === WORKER_TERMINATED_ERROR);
    assert.equal(workers[0].terminated, true);
    assert.equal(clock.count(), 0);
    assert.deepEqual(pool.stats, { workers: 0, active: 0, queued: 0, pending: 0, heavyActive: 0 });
    await assert.rejects(pool.submit("thumbnail", { blob: new Blob(["late"]), maxEdge: 768 }), (error: unknown) => error instanceof Error && error.name === WORKER_TERMINATED_ERROR);
});

test("RenderWorkerPool progress messages do not settle the job and abort signals cancel", async () => {
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({ maxWorkers: 1, workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } });
    const progress: string[] = [];
    const controller = new AbortController();
    const job = pool.submit("thumbnail", { blob: new Blob(["p"]), maxEdge: 768 }, { signal: controller.signal, onProgress: (event) => progress.push(event.stage) });
    const worker = workers[0];
    const request = worker.jobMessages()[0];
    worker.emit("message", { data: { id: request.id, ok: true, progress: { stage: "resize" } } satisfies WorkerResponseMessage });
    await flush();
    assert.deepEqual(progress, ["resize"]);
    assert.equal(pool.stats.active, 1);
    controller.abort();
    await assert.rejects(job, (error: unknown) => error instanceof Error && error.name === "AbortError");
    assert.equal(worker.cancelMessages().length, 1);
    assert.equal(worker.cancelMessages()[0].payload.targetId, request.id);
    pool.terminate();
});

test("RenderWorkerPool routes affinity keys to the same worker", async () => {
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({ maxWorkers: 2, workerFactory: () => { const worker = new FakeWorker(); workers.push(worker); return worker; } });
    try {
        const a1 = pool.submit("lut-preview", { sourceKey: "s1", mix: 0 }, { affinityKey: "src-1" });
        const b1 = pool.submit("lut-preview", { sourceKey: "s2", mix: 0 }, { affinityKey: "src-2" });
        assert.equal(workers.length, 2);
        assert.equal(workers[0].jobMessages().length, 1);
        assert.equal(workers[1].jobMessages().length, 1);
        const bRequest = workers[1].jobMessages()[0];
        workers[1].respond(bRequest.id, fakeBitmap());
        await b1;
        assert.equal(pool.stats.active, 1, "worker 1 is idle again");
        const a2 = pool.submit("lut-preview", { sourceKey: "s1", mix: 1 }, { affinityKey: "src-1" });
        assert.equal(workers[0].jobMessages().length, 1, "busy affinity slot is skipped");
        assert.equal(workers[1].jobMessages().length, 2, "affinity job falls back to the idle worker");
        assert.equal(pool.stats.queued, 0);
        const aRequest = workers[0].jobMessages()[0];
        workers[0].respond(aRequest.id, fakeBitmap());
        await a1;
        const a2Request = workers[1].jobMessages()[1];
        workers[1].respond(a2Request.id, fakeBitmap());
        await a2;
        const a3 = pool.submit("lut-preview", { sourceKey: "s1", mix: 1 }, { affinityKey: "src-1" });
        assert.equal(workers[0].jobMessages().length, 2, "affinity slot is preferred once it is free");
        assert.equal(workers[1].jobMessages().length, 2);
        workers[0].respond(workers[0].jobMessages()[1].id, fakeBitmap());
        await a3;
    } finally {
        pool.terminate();
    }
});

test("selectMidTierEdge picks 1536/2048/3072 with the 0.9 upgrade threshold", () => {
    assert.equal(selectMidTierEdge(900), 1536);
    assert.equal(selectMidTierEdge(1500), 1536);
    assert.equal(selectMidTierEdge(1700), 1536);
    assert.equal(selectMidTierEdge(1800), 2048);
    assert.equal(selectMidTierEdge(2600), 3072);
    assert.equal(selectMidTierEdge(5000), 3072);
    assert.equal(selectMidTierEdge(0), undefined);
    assert.equal(selectMidTierEdge(1500, 1024), undefined);
});

test("TierCache byte LRU evicts oldest entries, touches on read and deletes blobs from storage", async () => {
    const storage = new MemoryTierStorage();
    let now = 1000;
    const cache = new TierCache({ storage, maxBytes: 100, now: () => now++ });
    await cache.put("image:a", 1536, blobOfSize(60));
    await cache.put("image:b", 1536, blobOfSize(40));
    assert.equal((await cache.stats()).bytes, 100);
    const hitA = await cache.get("image:a", 1536);
    assert.equal(hitA?.size, 60);
    assert.equal(storage.items.has(tierCacheKey("image:a", 1536)), true);
    await cache.put("image:c", 1536, blobOfSize(40));
    assert.equal(storage.items.has(tierCacheKey("image:b", 1536)), false, "least recently used entry is evicted");
    assert.equal(storage.items.has(tierCacheKey("image:a", 1536)), true);
    assert.equal(storage.items.has(tierCacheKey("image:c", 1536)), true);
    assert.deepEqual(await cache.stats(), { entries: 2, bytes: 100, maxBytes: 100 });
    assert.equal(await cache.get("image:b", 1536), undefined);
    await cache.delete("image:a", 1536);
    assert.equal(storage.items.has(tierCacheKey("image:a", 1536)), false);
    assert.equal((await cache.stats()).entries, 1);
});

test("TierCache evicts an oversized entry and persists the LRU index across instances", async () => {
    const storage = new MemoryTierStorage();
    const cache = new TierCache({ storage, maxBytes: 100 });
    await cache.put("image:big", 3072, blobOfSize(200));
    assert.equal(storage.items.has(tierCacheKey("image:big", 3072)), false);
    assert.equal((await cache.stats()).entries, 0);
    await cache.put("image:a", 2048, blobOfSize(70));
    await cache.put("image:b", 1536, blobOfSize(20));
    const reloaded = new TierCache({ storage, maxBytes: 100 });
    assert.deepEqual(await reloaded.stats(), { entries: 2, bytes: 90, maxBytes: 100 });
    assert.equal((await reloaded.get("image:a", 2048))?.size, 70);
    await reloaded.put("image:c", 1536, blobOfSize(20));
    assert.equal(storage.items.has(tierCacheKey("image:b", 1536)), false, "persisted recency order drives eviction after reload");
    assert.equal(storage.items.has(tierCacheKey("image:a", 2048)), true);
});

test("TierCache is a no-op without a provided store when IndexedDB is absent", async () => {
    const cache = new TierCache();
    await cache.put("image:x", 1536, blobOfSize(10));
    assert.equal(await cache.get("image:x", 1536), undefined);
    assert.deepEqual(await cache.stats(), { entries: 0, bytes: 0, maxBytes: 200 * 1024 * 1024 });
});
