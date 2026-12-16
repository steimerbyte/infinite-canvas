import assert from "node:assert/strict";
import test from "node:test";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { z } from "zod";
import { CanvasSession } from "../canvas/session.js";
import { ORPHAN_AUDIT_JOB_TYPE, createOrphanAuditHandler } from "../jobs/handlers/orphan-audit.js";
import { JobQueue } from "../jobs/queue.js";
import { jobRecordSchema } from "../jobs/types.js";
import { ModelTasks } from "../models/tasks.js";
import { FsStorage } from "../storage/fs-storage.js";
import { createCanvasHttpApp } from "./http.js";

const errorBodySchema = z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string().optional() }).strict(),
}).strict();

async function errorCode(response: Response) {
    return errorBodySchema.parse(await response.json()).error.code;
}

test("job HTTP routes audit orphans, expose list/detail, and keep the same-origin guard", async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-jobs-http-"));
    const storage = await FsStorage.open(directory);
    const tasks = new ModelTasks(storage);
    await tasks.ready;
    const queue = new JobQueue(storage);
    queue.register(ORPHAN_AUDIT_JOB_TYPE, createOrphanAuditHandler(storage), { concurrency: 1, recoverable: true });
    await queue.ready;
    const orphanBytes = Buffer.from("orphan-data");
    await storage.saveAsset("images", "image:orphan", Readable.from(orphanBytes), "image/png", "test");
    const server: Server = createServer(createCanvasHttpApp({ url: "http://127.0.0.1" }, new CanvasSession(), { storage, tasks, jobs: queue }));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    t.after(async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await queue.close();
        await tasks.close();
        await storage.close();
        await rm(directory, { recursive: true, force: true });
    });

    const foreignPost = await fetch(`${base}/api/jobs`, {
        method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" },
        body: JSON.stringify({ type: ORPHAN_AUDIT_JOB_TYPE }),
    });
    assert.equal(foreignPost.status, 403);
    assert.equal((await fetch(`${base}/api/jobs`, { headers: { origin: "https://evil.example" } })).status, 403);

    const unknown = await fetch(`${base}/api/jobs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "filesystem.delete-everything" }) });
    assert.equal(unknown.status, 400);
    assert.equal(await errorCode(unknown), "JOB_UNKNOWN_TYPE");
    const invalid = await fetch(`${base}/api/jobs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}) });
    assert.equal(invalid.status, 400);
    assert.equal(await errorCode(invalid), "JOB_INVALID");

    const submitted = await fetch(`${base}/api/jobs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: ORPHAN_AUDIT_JOB_TYPE }) });
    assert.equal(submitted.status, 202);
    const created = jobRecordSchema.parse(await submitted.json());
    assert.equal(created.type, ORPHAN_AUDIT_JOB_TYPE);

    let record = created;
    const deadline = Date.now() + 3000;
    while (record.status !== "completed" && record.status !== "failed" && Date.now() < deadline) {
        // Condition polling until the background audit job finishes.
        await new Promise((resolve) => setTimeout(resolve, 10));
        const detail = await fetch(`${base}/api/jobs/${created.id}`);
        assert.equal(detail.status, 200);
        record = jobRecordSchema.parse(await detail.json());
    }
    assert.equal(record.status, "completed");
    assert.equal(record.attempts, 1);
    assert.deepEqual(record.result, { files: 1, bytes: orphanBytes.byteLength, candidates: [{ collection: "images", key: "image:orphan", bytes: orphanBytes.byteLength }] });

    const list = z.array(jobRecordSchema).parse(await (await fetch(`${base}/api/jobs?type=${ORPHAN_AUDIT_JOB_TYPE}&status=completed`)).json());
    assert.equal(list.some((job) => job.id === created.id), true);
    const unfiltered = await fetch(`${base}/api/jobs?type=&status=`);
    assert.equal(unfiltered.status, 200);
    assert.ok(z.array(jobRecordSchema).parse(await unfiltered.json()).some((job) => job.id === created.id));
    const invalidQuery = await fetch(`${base}/api/jobs?status=bogus`);
    assert.equal(invalidQuery.status, 400);
    assert.equal(await errorCode(invalidQuery), "JOB_INVALID");
    const missing = await fetch(`${base}/api/jobs/job-00000000-0000-0000-0000-000000000000`);
    assert.equal(missing.status, 404);
    assert.equal(await errorCode(missing), "JOB_NOT_FOUND");

    const cancelled = await fetch(`${base}/api/jobs/${created.id}/cancel`, { method: "POST" });
    assert.equal(cancelled.status, 200);
    assert.equal(jobRecordSchema.parse(await cancelled.json()).status, "completed");

    const asset = await storage.openAsset("images", "image:orphan");
    assert.ok(asset);
    await asset.handle.close();
});
