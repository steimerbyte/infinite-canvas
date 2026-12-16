import assert from "node:assert/strict";
import { test } from "node:test";
import type { LocalModelRequest } from "@infinite-canvas/shared/model-http";
import { createTaskOutbox, TASK_OUTBOX_TTL_MS, type TaskOutboxEntry, type TaskOutboxStore } from "../src/services/api/models/outbox";

function memoryStore(): TaskOutboxStore {
    const rows = new Map<string, unknown>();
    return {
        async getItem<T>(key: string) { return (rows.get(key) as T) ?? null; },
        async setItem<T>(key: string, value: T) { rows.set(key, value); return value; },
        async removeItem(key: string) { rows.delete(key); },
        async keys() { return [...rows.keys()]; },
    };
}

const request: LocalModelRequest = {
    action: "text",
    call: { groupId: "g", model: "m", scriptId: "s", script: "return ''", systemPrompt: "", reasoningEffort: "auto" },
    messages: [{ role: "user", content: "hello" }],
};

test("Outbox keeps an outgoing task request until it is confirmed, and replay returns the stored request", async () => {
    const outbox = createTaskOutbox(memoryStore());
    const entry: TaskOutboxEntry = { taskId: "task-1", at: 1000, target: { page: "canvas", projectId: "p", nodeId: "n" }, request };
    await outbox.put(entry);
    assert.deepEqual(await outbox.get("task-1"), entry);
    await outbox.remove("task-1");
    assert.equal(await outbox.get("task-1"), undefined);
});

test("Outbox prune drops entries older than the retention window and keeps fresh ones", async () => {
    const outbox = createTaskOutbox(memoryStore());
    const now = 10 * TASK_OUTBOX_TTL_MS;
    await outbox.put({ taskId: "old", at: now - TASK_OUTBOX_TTL_MS - 1, request });
    await outbox.put({ taskId: "fresh", at: now - 1000, request });
    await outbox.prune(now);
    assert.equal(await outbox.get("old"), undefined);
    assert.ok(await outbox.get("fresh"));
});
