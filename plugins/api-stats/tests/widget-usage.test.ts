import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModelCallFinished } from "@infinite-canvas/plugin-sdk";
import type { CallRecord } from "../src/lib/statistics";
import { recordUsage, statusWidgetData } from "../src/lib/widget";

const today = "2026-12-15";
const base: ModelCallFinished = { id: "one", kind: "image", model: "test-model", startedAt: 1, finishedAt: 101, durationMs: 100, status: "success" };
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

test("usage of a record comes from the host value first and from the newest upstream response otherwise", () => {
    const upstream = [{ method: "POST", url: "https://api.minimax.io/v1/images/generations", response: { usage: { generated_images: 1, total_tokens: 32651, input_tokens: 16235, output_tokens: 16416 } } }];
    assert.deepEqual(recordUsage({ ...base, upstream }), { inputTokens: 16235, outputTokens: 16416 });
    assert.deepEqual(recordUsage({ ...base, usage: { inputTokens: 1, outputTokens: 2 }, upstream }), { inputTokens: 1, outputTokens: 2 });
    assert.deepEqual(recordUsage({ ...base, upstream: [{ method: "POST", url: "u", response: { usage: { prompt_tokens: 12, completion_tokens: 7 } } }] }), { inputTokens: 12, outputTokens: 7 });
    assert.deepEqual(recordUsage({ ...base, upstream: [{ method: "POST", url: "u", response: { usage: { input_tokens: 1, output_tokens: 2 } } }, { method: "POST", url: "u", response: { usage: { input_tokens: 3, output_tokens: 4 } } }] }), { inputTokens: 3, outputTokens: 4 });
    assert.equal(recordUsage(base), undefined);
    assert.equal(recordUsage({ ...base, upstream: [{ method: "POST", url: "u", response: { usage: { total_tokens: 10 } } }] }), undefined);
});

test("the widget sums tokens from upstream responses when the record has no usage", () => {
    const records: CallRecord[] = [
        { ...base, id: "image", startedAt: at(15, 10), response: { images: 1 }, upstream: [{ method: "POST", url: "u", response: { usage: { input_tokens: 16235, output_tokens: 16416 } } }] },
        { ...base, id: "text", kind: "text", startedAt: at(15, 11), response: { text: "hi" } },
    ];
    const data = statusWidgetData(records, "today", today);
    assert.equal(data.today.tokens, 32651);
    assert.equal(data.images, 1);
    assert.equal(data.totals.inputTokens, 16235);
    assert.equal(data.totals.outputTokens, 16416);
    assert.equal(statusWidgetData([{ ...base, id: "none", startedAt: at(15, 10) }], "today", today).today.tokens, null);
});
