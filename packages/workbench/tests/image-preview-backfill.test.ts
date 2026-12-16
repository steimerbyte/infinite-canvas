import assert from "node:assert/strict";
import { test } from "node:test";
import {
    backfillMissingPreviews,
    schedulePreviewBackfill,
    type PreviewBackfillDeps,
} from "../src/services/image-preview-backfill";

function blob(size = 8, type = "image/png") {
    return new Blob([new Uint8Array(size)], { type });
}

test("backfills only missing previews and counts per-item failures", async () => {
    const loaded: string[] = [];
    const written: string[] = [];
    let createCalls = 0;
    let removeCalls = 0;
    const deps: PreviewBackfillDeps = {
        async listImageKeys() { return ["image:a", "image:b", "image:c", "image:d"]; },
        async listPreviewKeys() { return ["image:b"]; },
        async loadOriginal(key) { loaded.push(key); return blob(); },
        async createPreview() {
            createCalls += 1;
            if (createCalls === 2) throw new Error("decode failed");
            return blob(4, "image/webp");
        },
        async writePreview(key) { written.push(key); },
        yield: async () => {},
    };
    const depsWithRemove = { ...deps, removeItem() { removeCalls += 1; } };

    const result = await backfillMissingPreviews(depsWithRemove);
    assert.deepEqual(loaded, ["image:a", "image:c", "image:d"]);
    assert.deepEqual(written, ["image:a", "image:d"]);
    assert.equal(createCalls, 3);
    assert.deepEqual(result, { created: 2, failed: 1, skipped: 0 });
    assert.equal(removeCalls, 0);
});

test("abort after the first item stops before further reads or writes", async () => {
    const controller = new AbortController();
    const loaded: string[] = [];
    const written: string[] = [];
    const deps: PreviewBackfillDeps = {
        async listImageKeys() { return ["image:a", "image:b", "image:c", "image:d"]; },
        async listPreviewKeys() { return ["image:b"]; },
        async loadOriginal(key) { loaded.push(key); return blob(); },
        async createPreview() { return blob(4, "image/webp"); },
        async writePreview(key) {
            written.push(key);
            controller.abort();
        },
        yield: async () => {},
        signal: controller.signal,
    };

    const result = await backfillMissingPreviews(deps);
    assert.deepEqual(loaded, ["image:a"]);
    assert.deepEqual(written, ["image:a"]);
    assert.deepEqual(result, { created: 1, failed: 0, skipped: 2 });
});

test("schedulePreviewBackfill is single-flight for concurrent calls", async () => {
    const gate = Promise.withResolvers<void>();
    let runs = 0;
    let startCalls = 0;
    const deps = () => {
        runs += 1;
        return {
            async listImageKeys() { await gate.promise; return ["image:a"]; },
            async listPreviewKeys() { return []; },
            async loadOriginal() { return blob(); },
            async createPreview() { return blob(4, "image/webp"); },
            async writePreview() {},
            yield: async () => {},
        } satisfies PreviewBackfillDeps;
    };
    const schedule = (start: () => void) => {
        startCalls += 1;
        start();
        return () => {};
    };

    const first = schedulePreviewBackfill({ deps, schedule, pagehideTarget: null });
    const second = schedulePreviewBackfill({ deps, schedule, pagehideTarget: null });
    assert.equal(first, second);
    gate.resolve();

    const [firstResult, secondResult] = await Promise.all([first, second]);
    assert.equal(runs, 1);
    assert.equal(startCalls, 1);
    assert.deepEqual(firstResult, { created: 1, failed: 0, skipped: 0 });
    assert.deepEqual(secondResult, firstResult);
});
