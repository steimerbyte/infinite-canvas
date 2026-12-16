import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { FsStorage } from "../storage/fs-storage.js";
import { JobQueue } from "./queue.js";
import { JobError } from "./types.js";
import { createOrphanAuditHandler, ORPHAN_AUDIT_JOB_TYPE } from "./handlers/orphan-audit.js";

// Condition polling across real fs persistence; deterministic timer mocking cannot cover these file-backed transitions.
async function waitFor(check: () => Promise<boolean>, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await check()) return true;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return false;
}

async function createStorage(t: TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-jobs-"));
    const storage = await FsStorage.open(directory);
    const queues: JobQueue[] = [];
    t.after(async () => {
        for (const queue of queues) await queue.close();
        await storage.close();
        await rm(directory, { recursive: true, force: true });
    });
    return { storage, queues };
}

test("runs jobs sequentially per handler concurrency, highest priority first, FIFO within a priority", async (t) => {
    const { storage, queues } = await createStorage(t);
    const queue = new JobQueue(storage);
    queues.push(queue);
    const order: string[] = [];
    let active = 0, maxActive = 0;
    const blockerStarted = Promise.withResolvers<void>();
    const releaseBlocker = Promise.withResolvers<void>();
    queue.register("serial", async ({ job, progress }) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        try {
            order.push(String(job.payload));
            if (job.payload === "blocker") {
                progress(0.25);
                blockerStarted.resolve();
                await releaseBlocker.promise;
            }
            return String(job.payload);
        } finally { active -= 1; }
    }, { concurrency: 1 });
    await queue.ready;
    const blocker = await queue.enqueue("serial", "blocker");
    await blockerStarted.promise;
    assert.equal(await waitFor(async () => (await queue.get(blocker.id))?.progress === 0.25), true);
    const low1 = await queue.enqueue("serial", "low1");
    const high = await queue.enqueue("serial", "high", { priority: 5 });
    const low2 = await queue.enqueue("serial", "low2");
    releaseBlocker.resolve();
    assert.equal(await waitFor(async () => (await Promise.all([blocker, low1, high, low2].map((job) => queue.get(job.id)))).every((job) => job?.status === "completed")), true);
    assert.deepEqual(order, ["blocker", "high", "low1", "low2"]);
    assert.equal(maxActive, 1);
    assert.equal((await queue.get(high.id))?.result, "high");
});

test("cancel aborts a running job's signal and marks queued and running jobs cancelled", async (t) => {
    const { storage, queues } = await createStorage(t);
    const queue = new JobQueue(storage);
    queues.push(queue);
    let invocations = 0;
    const started = Promise.withResolvers<void>();
    const aborted = Promise.withResolvers<unknown>();
    queue.register("slow", ({ signal }) => {
        invocations += 1;
        started.resolve();
        return new Promise<never>((_, reject) => {
            if (signal.aborted) { reject(signal.reason); return; }
            signal.addEventListener("abort", () => { aborted.resolve(signal.reason); reject(signal.reason); }, { once: true });
        });
    }, { concurrency: 1 });
    await queue.ready;
    const first = await queue.enqueue("slow", { n: 1 });
    await started.promise;
    const second = await queue.enqueue("slow", { n: 2 });
    const queuedCancel = await queue.cancel(second.id);
    assert.equal(queuedCancel.status, "cancelled");
    assert.equal(queuedCancel.cancelRequested, true);
    assert.ok(queuedCancel.finishedAt !== undefined);
    const runningCancel = await queue.cancel(first.id);
    assert.equal(runningCancel.status, "cancelled");
    assert.equal(runningCancel.cancelRequested, true);
    const reason = await aborted.promise;
    assert.equal(reason instanceof JobError ? reason.code : undefined, "JOB_CANCELLED");
    assert.equal(invocations, 1);
    await assert.rejects(queue.cancel("job-00000000-0000-0000-0000-000000000000"), { code: "JOB_NOT_FOUND" });
    assert.equal(await waitFor(async () => (await queue.list()).every((record) => record.status === "cancelled")), true);
});

test("close requeues recoverable running jobs and a new queue resumes them", async (t) => {
    const { storage, queues } = await createStorage(t);
    const firstQueue = new JobQueue(storage, { globalConcurrency: 1 });
    queues.push(firstQueue);
    const started = Promise.withResolvers<void>();
    firstQueue.register("resumable", ({ signal }) => {
        started.resolve();
        return new Promise<never>((_, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
    }, { concurrency: 1, recoverable: true });
    await firstQueue.ready;
    const job = await firstQueue.enqueue("resumable", { step: 1 });
    await started.promise;
    await firstQueue.close();
    const stopped = await firstQueue.get(job.id);
    assert.equal(stopped?.status, "queued");
    assert.equal(stopped?.attempts, 1);
    assert.equal(stopped?.startedAt, undefined);

    const secondQueue = new JobQueue(storage, { globalConcurrency: 1 });
    queues.push(secondQueue);
    let resumedJob: { attempts: number } | undefined;
    secondQueue.register("resumable", ({ job: running }) => {
        resumedJob = { attempts: running.attempts };
        return { resumed: true };
    }, { concurrency: 1, recoverable: true });
    await secondQueue.ready;
    assert.equal(await waitFor(async () => (await secondQueue.get(job.id))?.status === "completed"), true);
    const completed = await secondQueue.get(job.id);
    assert.equal(completed?.attempts, 2);
    assert.deepEqual(completed?.result, { resumed: true });
    assert.deepEqual(resumedJob, { attempts: 2 });
});

test("close marks non-recoverable running jobs failed JOB_INTERRUPTED and does not resume them", async (t) => {
    const { storage, queues } = await createStorage(t);
    const firstQueue = new JobQueue(storage, { globalConcurrency: 1 });
    queues.push(firstQueue);
    const started = Promise.withResolvers<void>();
    firstQueue.register("fragile", ({ signal }) => {
        started.resolve();
        return new Promise<never>((_, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
    }, { concurrency: 1, recoverable: false });
    await firstQueue.ready;
    const job = await firstQueue.enqueue("fragile", {});
    await started.promise;
    await firstQueue.close();
    const interrupted = await firstQueue.get(job.id);
    assert.equal(interrupted?.status, "failed");
    assert.deepEqual(interrupted?.error, { code: "JOB_INTERRUPTED" });
    assert.ok(interrupted?.finishedAt !== undefined);

    const secondQueue = new JobQueue(storage, { globalConcurrency: 1 });
    queues.push(secondQueue);
    let invocations = 0;
    secondQueue.register("fragile", () => { invocations += 1; });
    await secondQueue.ready;
    assert.equal((await secondQueue.get(job.id))?.status, "failed");
    assert.equal(invocations, 0);
});

test("retryable failures back off until maxAttempts while non-retryable failures stop immediately", async (t) => {
    const { storage, queues } = await createStorage(t);
    const queue = new JobQueue(storage);
    queues.push(queue);
    const timestamps: number[] = [];
    queue.register("flaky", () => {
        timestamps.push(Date.now());
        throw new JobError("JOB_TEMP", "try later", true);
    }, { concurrency: 1 });
    queue.register("fatal", () => { throw new Error("boom"); }, { concurrency: 1 });
    await queue.ready;
    const flaky = await queue.enqueue("flaky", {}, { maxAttempts: 2 });
    // Real retry backoff timer (500 ms minimum) is the behavior under test.
    assert.equal(await waitFor(async () => (await queue.get(flaky.id))?.status === "failed", 4000), true);
    const failed = await queue.get(flaky.id);
    assert.equal(failed?.attempts, 2);
    assert.deepEqual(failed?.error, { code: "JOB_TEMP", message: "try later" });
    assert.equal(timestamps.length, 2);
    assert.ok(timestamps[1] - timestamps[0] >= 400);

    const fatal = await queue.enqueue("fatal", {});
    assert.equal(await waitFor(async () => (await queue.get(fatal.id))?.status === "failed"), true);
    const fatalRecord = await queue.get(fatal.id);
    assert.equal(fatalRecord?.attempts, 1);
    assert.deepEqual(fatalRecord?.error, { code: "JOB_FAILED", message: "boom" });
});

test("runAt delays execution until its scheduled time", async (t) => {
    const { storage, queues } = await createStorage(t);
    const queue = new JobQueue(storage);
    queues.push(queue);
    let startedAt: number | undefined;
    const done = Promise.withResolvers<void>();
    queue.register("delayed", ({ job }) => {
        startedAt = Date.now();
        done.resolve();
        return job.runAt;
    }, { concurrency: 1 });
    await queue.ready;
    // Real scheduling timer is the behavior under test.
    const runAt = Date.now() + 50;
    const job = await queue.enqueue("delayed", {}, { runAt });
    assert.equal(job.status, "queued");
    assert.equal(startedAt, undefined);
    await done.promise;
    assert.ok(startedAt !== undefined && startedAt >= runAt);
    assert.equal(await waitFor(async () => (await queue.get(job.id))?.status === "completed"), true);
});

test("orphan audit reports unreferenced assets read-only, pins job payload assets, and leaves cleanup unchanged", async (t) => {
    const { storage, queues } = await createStorage(t);
    const usedBytes = Buffer.from("used-image-bytes");
    const orphanBytes = Buffer.from("orphan-image-bytes");
    const pinnedBytes = Buffer.from("pinned-image-bytes");
    await storage.saveAsset("images", "image:used", Readable.from(usedBytes), "image/png", "test");
    await storage.saveAsset("images", "image:orphan", Readable.from(orphanBytes), "image/png", "test");
    await storage.saveAsset("images", "image:pinned", Readable.from(pinnedBytes), "image/jpeg", "test");
    await storage.save("preferences", "refs", { storageKey: "image:used" }, "test");

    const queue = new JobQueue(storage);
    queues.push(queue);
    queue.register(ORPHAN_AUDIT_JOB_TYPE, createOrphanAuditHandler(storage), { concurrency: 1, recoverable: true });
    queue.register("hold", () => "held", { concurrency: 1 });
    await queue.ready;
    await queue.enqueue("hold", { storageKey: "image:pinned" }, { runAt: Date.now() + 60_000 });
    const job = await queue.enqueue(ORPHAN_AUDIT_JOB_TYPE, {});
    assert.equal(await waitFor(async () => (await queue.get(job.id))?.status === "completed"), true);
    const completed = await queue.get(job.id);
    assert.deepEqual(completed?.result, {
        files: 1,
        bytes: orphanBytes.byteLength,
        candidates: [{ collection: "images", key: "image:orphan", bytes: orphanBytes.byteLength }],
    });

    for (const key of ["image:used", "image:orphan", "image:pinned"]) {
        const asset = await storage.openAsset("images", key);
        assert.ok(asset, key);
        await asset.handle.close();
    }
    const cleaned = await storage.cleanup();
    assert.deepEqual(cleaned, { files: 1, bytes: orphanBytes.byteLength });
    const stillUsed = await storage.openAsset("images", "image:used");
    assert.ok(stillUsed);
    await stillUsed.handle.close();
    const stillPinned = await storage.openAsset("images", "image:pinned");
    assert.ok(stillPinned);
    await stillPinned.handle.close();
    assert.equal(await storage.openAsset("images", "image:orphan"), null);
});
