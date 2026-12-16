import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModelCallFinished, PluginContext, PluginEvents } from "@infinite-canvas/plugin-sdk";
import { createStatistics, saveStatisticsSettings, type StatisticsSettings, dateRange, groupByDay, groupByModel, summarize, type CallRecord } from "../src/lib/statistics";

const record: ModelCallFinished = { id: "one", kind: "image", model: "test-model", channelId: "channel", channelName: "Test Channel", groupId: "group", groupName: "Test Group", startedAt: 1, finishedAt: 101, durationMs: 100, status: "success" };

function fixture(saved: CallRecord[] = [], settings: StatisticsSettings | null = null) {
    const controller = new AbortController();
    const listeners = new Map<string, (event: never) => void>();
    const cleanups: Array<() => void | Promise<void>> = [];
    const state = { saved: structuredClone(saved), settings, fail: false, writes: 0 };
    const ctx = {
        signal: controller.signal,
        storage: {
            async get(key: string) { return structuredClone(key === "settings" ? state.settings : state.saved); },
            async set(key: string, value: CallRecord[] | StatisticsSettings) {
                controller.signal.throwIfAborted();
                if (state.fail) throw new Error("fixture storage unavailable");
                state.writes++;
                if (key === "settings") state.settings = structuredClone(value as StatisticsSettings);
                else state.saved = structuredClone(value as CallRecord[]);
            },
        },
        on(event: string, handler: (value: never) => void) { listeners.set(event, handler); return () => listeners.delete(event); },
        onMessage(event: string, handler: (value: never) => void) { listeners.set(`message:${event}`, handler); return () => listeners.delete(`message:${event}`); },
        emit(event: string, value: unknown) { controller.signal.throwIfAborted(); listeners.get(`message:${event}`)?.(value as never); },
        onDispose(cleanup: () => void | Promise<void>) { cleanups.push(cleanup); },
    } as unknown as PluginContext;
    return {
        ctx, state,
        emit<K extends keyof PluginEvents>(event: K, value: PluginEvents[K]) { listeners.get(event)?.(value as never); },
        async close() { controller.abort(); for (const cleanup of cleanups) await cleanup(); listeners.clear(); },
    };
}

test("Success rate excludes cancelled and unknown results, duration only counts finished calls, unknown tokens do not count as known usage", () => {
    const records: CallRecord[] = [record, { ...record, id: "failed", status: "failed", durationMs: 300, usage: { inputTokens: 12 } }, { ...record, id: "cancelled", status: "cancelled" }, { ...record, id: "running", status: "running" }, { ...record, id: "unknown", status: "interrupted" }];
    const totals = summarize(records);
    assert.equal(totals.total, 5);
    assert.equal(totals.successRate, 0.5);
    assert.equal(totals.averageMs, 200);
    assert.equal(totals.inputTokens, 12);
    assert.equal(totals.usageCount, 1);
    assert.equal(totals.inputUsageCount, 1);
    assert.equal(totals.outputUsageCount, 0);
    assert.equal(summarize([]).successRate, null);
    assert.equal(summarize([]).averageMs, null);
    assert.equal(groupByModel([record, { ...record, id: "two", channelId: "other" }]).length, 2);
});

test("Start and finish merge into the same record, duplicate finishes are not double-counted; unfinished records become unknown after refresh", async () => {
    const host = fixture([{ ...record, id: "previous", status: "running", durationMs: undefined }]);
    const stats = await createStatistics(host.ctx);
    assert.equal(stats.getSnapshot().records[0].status, "interrupted");
    host.emit("model.call.started", record);
    host.emit("model.call.finished", record);
    host.emit("model.call.finished", { ...record, status: "failed" });
    await stats.save();
    assert.equal(stats.getSnapshot().records.length, 2);
    assert.equal(stats.getSnapshot().records[0].status, "success");
    assert.equal(host.state.saved[0].status, "success");
    await host.close();
    host.emit("model.call.started", { ...record, id: "after-stop" });
    assert.equal(stats.getSnapshot().records.length, 2);
});

test("Clearing does not restore in-flight records, calls whose start was not observed are not counted, and records are not truncated by pagination", async () => {
    const host = fixture();
    const stats = await createStatistics(host.ctx);
    host.emit("model.call.finished", record);
    assert.equal(stats.getSnapshot().records.length, 0);
    host.emit("model.call.started", record);
    await stats.clear();
    host.emit("model.call.finished", record);
    assert.equal(stats.getSnapshot().records.length, 0);
    for (let index = 0; index < 45; index++) {
        const event = { ...record, id: String(index) };
        host.emit("model.call.started", event);
        host.emit("model.call.finished", event);
    }
    await host.close();
    assert.equal(host.state.saved.length, 45);
});

test("Save failure keeps in-memory records and allows retry without re-executing the model call", async (t) => {
    t.mock.method(console, "error", () => {});
    const host = fixture();
    const stats = await createStatistics(host.ctx);
    host.state.fail = true;
    host.emit("model.call.started", record);
    host.emit("model.call.finished", record);
    await stats.save();
    assert.equal(stats.getSnapshot().storageError, true);
    assert.equal(stats.getSnapshot().records[0].status, "success");
    host.state.fail = false;
    await stats.save();
    assert.equal(stats.getSnapshot().storageError, false);
    assert.equal(host.state.saved.length, 1);
    await host.close();
});


test("Filtering by local date includes the end day; daily summary and P95 use the same valid records", () => {
    const start = new Date(2026, 2, 7).getTime();
    const end = new Date(2026, 2, 9).getTime();
    assert.deepEqual(dateRange("custom", "2026-03-09", "2026-03-07", "2026-03-08"), { start, end });
    assert.equal(dateRange("week", "2026-03-13", "", "").start, start);
    const records = Array.from({ length: 20 }, (_, i) => ({ ...record, id: String(i), startedAt: end - 1, durationMs: i + 1 }));
    const groups = groupByDay([...records, { ...record, startedAt: start, status: "interrupted" }]);
    assert.deepEqual(groups.map((group) => [group.date, group.total, group.p95Ms]), [["2026-03-08", 20, 19], ["2026-03-07", 1, null]]);
});


test("Plugin settings persist after reopen, pausing only affects new calls, save failure preserves previous settings", async () => {
    const host = fixture();
    const stats = await createStatistics(host.ctx);
    host.emit("model.call.started", record);
    const settings: StatisticsSettings = { defaultPeriod: "month", recordingEnabled: false, capturePayloads: true, showInSidebar: false };
    await saveStatisticsSettings(host.ctx, settings);
    host.emit("model.call.started", { ...record, id: "paused" });
    host.emit("model.call.finished", record);
    assert.equal(stats.getSnapshot().records.length, 1);
    assert.equal(stats.getSnapshot().records[0].status, "success");
    assert.deepEqual(host.state.settings, settings);
    host.state.fail = true;
    await assert.rejects(saveStatisticsSettings(host.ctx, { defaultPeriod: "all", recordingEnabled: true, capturePayloads: true, showInSidebar: false }));
    assert.deepEqual(stats.getSnapshot().settings, settings);
    host.state.fail = false;
    await host.close();
    const reopened = fixture(host.state.saved, host.state.settings);
    const restored = await createStatistics(reopened.ctx);
    assert.deepEqual(restored.getSnapshot().settings, settings);
    await saveStatisticsSettings(reopened.ctx, { ...settings, recordingEnabled: true });
    reopened.emit("model.call.started", { ...record, id: "resumed" });
    assert.equal(restored.getSnapshot().records.length, 2);
    await reopened.close();
});

test("Request and response summaries are saved by default; when disabled only metadata is kept", async () => {
    const host = fixture();
    const stats = await createStatistics(host.ctx);
    const detailed = { ...record, request: { prompt: "Test prompt", messages: [{ role: "user", content: "Hello" }], tools: ["generate_image"] }, response: { text: "Generation complete" } };
    const upstream = [{ method: "POST", url: "https://model.invalid/v1/videos", body: { size: "1280x720" }, status: 400, response: { error: { message: "Only 720p is supported" } } }];
    host.emit("model.call.started", detailed);
    host.emit("model.call.finished", { ...detailed, upstream });
    assert.deepEqual(stats.getSnapshot().records[0].upstream, upstream);
    assert.equal(stats.getSnapshot().records[0].request?.prompt, "Test prompt");
    assert.equal(stats.getSnapshot().records[0].request?.tools?.[0], "generate_image");
    assert.equal(stats.getSnapshot().records[0].response?.text, "Generation complete");
    await saveStatisticsSettings(host.ctx, { defaultPeriod: "today", recordingEnabled: true, capturePayloads: false, showInSidebar: false });
    const hidden = { ...record, id: "hidden", request: { prompt: "Do not save" }, response: { text: "Do not save" } };
    host.emit("model.call.started", hidden);
    host.emit("model.call.finished", { ...hidden, upstream });
    const saved = stats.getSnapshot().records.find((item) => item.id === "hidden")!;
    assert.equal(saved.request, undefined);
    assert.equal(saved.response, undefined);
    assert.equal(saved.upstream, undefined);
    await host.close();
});

test("Saving settings alone while disabled does not start recording; enabling reads saved results", async () => {
    const host = fixture([record]);
    const settings: StatisticsSettings = { defaultPeriod: "week", recordingEnabled: false, capturePayloads: true, showInSidebar: false };
    await saveStatisticsSettings(host.ctx, settings);
    host.emit("model.call.started", { ...record, id: "disabled" });
    assert.deepEqual(host.state.saved, [record]);
    assert.equal(host.state.writes, 1);
    const stats = await createStatistics(host.ctx);
    assert.deepEqual(stats.getSnapshot().settings, settings);
    host.emit("model.call.started", { ...record, id: "paused" });
    assert.equal(stats.getSnapshot().records.length, 1);
    await host.close();
});

test("Video queries merge into the generation record: no new row during polling, final result updates status and total duration", async () => {
    const host = fixture();
    const stats = await createStatistics(host.ctx);
    const submit: ModelCallFinished = { ...record, id: "video", kind: "video", startedAt: 1000, finishedAt: 1200, durationMs: 200, response: { video: { taskId: "task-1", completed: false } }, upstream: [{ method: "POST", url: "https://model.invalid/v1/videos" }] };
    host.emit("model.call.started", submit);
    host.emit("model.call.finished", submit);
    assert.equal(stats.getSnapshot().records[0].status, "running");
    const query: ModelCallFinished = { ...record, id: "q1", kind: "video-query", startedAt: 3000, finishedAt: 3100, durationMs: 100, request: { taskId: "task-1" }, response: { taskStatus: "pending" }, upstream: [{ method: "GET", url: "https://model.invalid/v1/videos/task-1" }] };
    host.emit("model.call.started", query);
    host.emit("model.call.finished", query);
    host.emit("model.call.finished", { ...query, id: "q2", finishedAt: 9000, response: { taskStatus: "completed" } });
    const [saved] = stats.getSnapshot().records;
    assert.equal(stats.getSnapshot().records.length, 1);
    assert.equal(saved.status, "success");
    assert.equal(saved.durationMs, 8000);
    assert.equal(saved.response?.taskStatus, "completed");
    assert.equal(saved.upstream?.length, 2);
    await host.close();
});
