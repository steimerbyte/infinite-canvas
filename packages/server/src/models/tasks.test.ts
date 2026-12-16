import assert from "node:assert/strict";
import test from "node:test";
import { createServer, type Server } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { builtinCallScripts } from "@infinite-canvas/model-runtime/call-scripts/builtin";
import type { ModelChannel } from "@infinite-canvas/shared/channels";
import type { LocalModelRequest, ModelTask } from "@infinite-canvas/shared/model-http";
import { FsStorage } from "../storage/fs-storage.js";
import { ModelTasks } from "./tasks.js";
import { logger } from "../utils/logger.js";

const script = builtinCallScripts.find((item) => item.id === "openai-chat-text")!;
const signal = () => AbortSignal.timeout(5000);

function pause(ms: number) { const { promise, resolve } = Promise.withResolvers<void>(); setTimeout(resolve, ms); return promise; }

/** Local chat-completions upstream that streams three chunks slowly, so a task can be stopped mid-stream. Real delays are the point: the HTTP stream must be interrupted between chunks. */
async function mockUpstream(delayMs: number) {
    let requests = 0;
    const firstChunk = Promise.withResolvers<void>();
    const server: Server = createServer(async (request, response) => {
        for await (const _ of request);
        requests++;
        response.on("error", () => {});
        response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        let index = 0;
        for (const chunk of ["The ", "buffered ", "answer"]) {
            if (index++) await pause(delayMs);
            if (response.destroyed) return;
            response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`);
            firstChunk.resolve();
        }
        await pause(delayMs);
        if (response.destroyed) return;
        response.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`);
        response.end("data: [DONE]\n\n");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    return {
        firstChunk: firstChunk.promise,
        get requests() { return requests; },
        close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
        channel: {
            id: "mock", name: "Mock", baseUrl: `http://127.0.0.1:${port}/v1`,
            groups: [{ id: "mock-group", name: "Mock", apiKey: "test-key", models: [{ name: "mock-text", capability: "text" as const, scriptId: script.id }] }],
        } satisfies ModelChannel,
    };
}

const textRequest: LocalModelRequest = {
    action: "text",
    call: { groupId: "mock-group", model: "mock-text", scriptId: script.id, script: script.source, systemPrompt: "", reasoningEffort: "auto" },
    messages: [{ role: "user", content: "hello" }],
};

async function setup(t: { after: (fn: () => Promise<void>) => void }, delayMs: number) {
    const upstream = await mockUpstream(delayMs);
    const directory = await mkdtemp(path.join(tmpdir(), "model-tasks-"));
    const storage = await FsStorage.open(directory);
    t.after(async () => { await upstream.close(); await storage.close(); await rm(directory, { recursive: true, force: true }); });
    await storage.save("privateChannels", "channels", [upstream.channel], "test");
    return { upstream, storage };
}

async function readUntilDone(tasks: ModelTasks, taskId: string): Promise<ModelTask> {
    let snapshot = await tasks.read(taskId, undefined, signal());
    while (snapshot.status === "running") snapshot = await tasks.read(taskId, snapshot.revision, signal());
    return snapshot;
}

test("A stopped service pauses a running task with its request, and resume completes it after restart", async (t) => {
    const { upstream, storage } = await setup(t, 40);
    const taskId = "task-resume";
    const first = new ModelTasks(storage);
    await first.ready;
    assert.equal((await first.submit(taskId, textRequest)).status, "running");
    await upstream.firstChunk;
    await first.close();

    const paused = await first.read(taskId, undefined, signal());
    assert.equal(paused.status, "paused");
    assert.equal(paused.code, "MODEL_TASK_RESUMABLE");

    const second = new ModelTasks(storage);
    await second.ready;
    const restored = await second.read(taskId, undefined, signal());
    assert.equal(restored.status, "paused");
    assert.equal(restored.code, "MODEL_TASK_RESUMABLE");

    await second.resume(taskId);
    const completed = await readUntilDone(second, taskId);
    assert.equal(completed.status, "completed");
    assert.equal(completed.result, "The buffered answer");
    assert.equal(upstream.requests, 2);
    await second.close();
});

test("A task left running by a hard kill restores as paused with its request, resumes, and legacy records stay interrupted", async (t) => {
    const { upstream, storage } = await setup(t, 10);
    const crashedId = "task-crashed";
    const legacyId = "task-legacy";
    const snapshot = { action: "text" as const, model: "mock-text", createdAt: 1, updatedAt: 1, revision: "r1" };
    await storage.save("task", crashedId, { snapshot: { ...snapshot, taskId: crashedId, status: "running" }, fingerprint: "fp", request: textRequest }, "models");
    await storage.save("task", legacyId, { snapshot: { ...snapshot, taskId: legacyId, status: "running" }, fingerprint: "fp" }, "models");

    const tasks = new ModelTasks(storage);
    await tasks.ready;
    const legacy = await tasks.read(legacyId, undefined, signal());
    assert.equal(legacy.status, "interrupted");
    assert.equal(legacy.code, "MODEL_TASK_INTERRUPTED");

    const restored = await tasks.read(crashedId, undefined, signal());
    assert.equal(restored.status, "paused");
    assert.equal(restored.code, "MODEL_TASK_RESUMABLE");

    await tasks.resume(crashedId);
    const completed = await readUntilDone(tasks, crashedId);
    assert.equal(completed.status, "completed");
    assert.equal(completed.result, "The buffered answer");
    assert.equal(upstream.requests, 1);
    await tasks.close();
});

test("resume after close is unavailable and leaves the paused record unchanged", async (t) => {
    const { upstream, storage } = await setup(t, 40);
    const taskId = "task-resume-closed";
    const tasks = new ModelTasks(storage);
    await tasks.ready;
    await tasks.submit(taskId, textRequest);
    await upstream.firstChunk;
    await tasks.close();
    assert.equal((await tasks.read(taskId, undefined, signal())).status, "paused");

    const recordPath = path.join(storage.directory, "private", "task", `${taskId}.json`);
    const before = await readFile(recordPath, "utf8");
    await assert.rejects(tasks.resume(taskId), (error: Error & { code?: string }) => error.code === "MODEL_UNAVAILABLE");
    assert.equal(await readFile(recordPath, "utf8"), before);
    assert.equal(JSON.parse(before).value.snapshot.status, "paused");
    assert.equal(upstream.requests, 1);
});

test("restore skips corrupt task files and invalid task records, restores valid tasks and keeps invalid files unchanged", async (t) => {
    const { storage } = await setup(t, 10);
    const snapshot = { action: "text" as const, model: "mock-text", createdAt: 1, updatedAt: 1, revision: "r1" };
    await storage.save("task", "task-valid", { snapshot: { ...snapshot, taskId: "task-valid", status: "running" }, fingerprint: "fp" }, "models");

    const taskDirectory = path.join(storage.directory, "private", "task");
    const corruptPath = path.join(taskDirectory, "corrupt.json");
    const corruptContent = '{"key":"corrupt","value":"SECRET-CANARY';
    await writeFile(corruptPath, corruptContent);
    const invalidPath = path.join(taskDirectory, "invalid.json");
    const invalidContent = JSON.stringify({ key: "task-invalid", value: { snapshot: null } });
    await writeFile(invalidPath, invalidContent);

    const logged: string[] = [];
    const originalError = logger.error;
    logger.error = (message: string, details?: unknown) => { logged.push(`${message} ${JSON.stringify(details)}`); };
    t.after(() => { logger.error = originalError; });

    const tasks = new ModelTasks(storage);
    try {
        await tasks.ready;
        const valid = await tasks.read("task-valid", undefined, signal());
        assert.equal(valid.status, "interrupted");
        assert.equal(valid.code, "MODEL_TASK_INTERRUPTED");
        assert.equal(logged.some((line) => line.includes("task-invalid")), true, logged.join("\n"));
        assert.equal(logged.some((line) => line.includes("corrupt.json")), true, logged.join("\n"));
        assert.equal(logged.some((line) => line.includes("SECRET-CANARY")), false, logged.join("\n"));
        assert.equal(await readFile(corruptPath, "utf8"), corruptContent);
        assert.equal(await readFile(invalidPath, "utf8"), invalidContent);
    } finally {
        await tasks.close();
    }
});
