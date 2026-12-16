import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModelCallUpstream } from "@infinite-canvas/shared/model-calls";
import { upstreamUsage } from "../src/services/api/models/upstream-usage";

const entry = (response: unknown): ModelCallUpstream => ({ method: "POST", url: "https://api.minimax.io/v1/images/generations", response });

test("reads MiniMax and OpenAI usage fields from the newest response that reports them", () => {
    assert.deepEqual(upstreamUsage([entry({ usage: { generated_images: 1, total_tokens: 32651, input_tokens: 16235, output_tokens: 16416 } })]), { inputTokens: 16235, outputTokens: 16416 });
    assert.deepEqual(upstreamUsage([entry({ usage: { prompt_tokens: 12, completion_tokens: 7 } })]), { inputTokens: 12, outputTokens: 7 });
    assert.deepEqual(upstreamUsage([entry({ usage: { input_tokens: 5 } })]), { inputTokens: 5 });
    assert.deepEqual(upstreamUsage([entry({ usage: { input_tokens: 1, output_tokens: 2 } }), entry({ usage: { input_tokens: 3, output_tokens: 4 } })]), { inputTokens: 3, outputTokens: 4 });
    assert.deepEqual(upstreamUsage([entry({ usage: { input_tokens: 9, output_tokens: 9 } }), entry({ data: [] })]), { inputTokens: 9, outputTokens: 9 });
});

test("returns undefined when no response reports usable token counts", () => {
    assert.equal(upstreamUsage([]), undefined);
    assert.equal(upstreamUsage([entry(undefined), entry("text"), entry({ data: [] })]), undefined);
    assert.equal(upstreamUsage([entry({ usage: { total_tokens: 100 } })]), undefined);
    assert.equal(upstreamUsage([entry({ usage: { input_tokens: "12", output_tokens: -1 } })]), undefined);
});
