import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModelCallFinished } from "@infinite-canvas/plugin-sdk";
import type { CallRecord } from "../src/lib/statistics";
import { recentCallLimit, statusWidgetData } from "../src/lib/widget";

const today = "2026-12-15";
const base: ModelCallFinished = { id: "one", kind: "image", model: "test-model", channelId: "channel", channelName: "Test Channel", groupId: "group", groupName: "Test Group", startedAt: 1, finishedAt: 101, durationMs: 100, status: "success" };
/** Local time, so the day boundaries used by the widget do not depend on the test runner's time zone. */
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

test("The pill counts only today's calls, tokens and failures, and unknown usage is not reported as zero", () => {
    const records: CallRecord[] = [
        { ...base, id: "today-ok", startedAt: at(15, 10), usage: { inputTokens: 10, outputTokens: 5 } },
        { ...base, id: "today-failed", startedAt: at(15, 11), status: "failed", durationMs: 300, usage: { inputTokens: 2 } },
        { ...base, id: "yesterday", startedAt: at(14, 10), usage: { inputTokens: 100, outputTokens: 100 } },
    ];
    const data = statusWidgetData(records, "month", today);
    assert.deepEqual(data.today, { calls: 2, failed: 1, tokens: 17 });
    assert.equal(data.totals.total, 3);
    assert.equal(data.totals.successRate, 2 / 3);
    assert.equal(data.totals.averageMs, 500 / 3);
    assert.equal(statusWidgetData([{ ...base, id: "no-usage", startedAt: at(15, 10) }], "today", today).today.tokens, null);
});

test("The panel follows the configured period and lists the newest calls first, limited to the recent count", () => {
    const records: CallRecord[] = Array.from({ length: 7 }, (_, index) => ({ ...base, id: `call-${index}`, startedAt: at(15, 8 + index) }));
    const old: CallRecord = { ...base, id: "old", startedAt: at(1, 12) };
    assert.equal(statusWidgetData(records, "today", today).totals.total, 7);
    assert.equal(statusWidgetData([...records, old], "all", today).totals.total, 8);
    const data = statusWidgetData([...records, old], "week", today);
    assert.equal(data.totals.total, 7);
    assert.equal(data.models.length, 1);
    assert.equal(data.models[0].model, "test-model");
    assert.equal(data.recent.length, recentCallLimit);
    assert.deepEqual(data.recent.map((record) => record.id), ["call-6", "call-5", "call-4", "call-3", "call-2"]);
});

test("The panel counts the images reported by image calls in the selected period", () => {
    const records: CallRecord[] = [
        { ...base, id: "two-images", startedAt: at(15, 10), response: { images: 2 } },
        { ...base, id: "text", kind: "text", startedAt: at(15, 11), response: { text: "hi" } },
        { ...base, id: "old", startedAt: at(1, 12), response: { images: 5 } },
    ];
    assert.equal(statusWidgetData(records, "today", today).images, 2);
    assert.equal(statusWidgetData(records, "all", today).images, 7);
    assert.equal(statusWidgetData([{ ...base, id: "none", startedAt: at(15, 10) }], "today", today).images, 0);
});
