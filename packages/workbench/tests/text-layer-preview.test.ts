import assert from "node:assert/strict";
import { test } from "node:test";
import {
    createTextLayerPreviewState,
    reduceTextLayerPreview,
    resolveTextLayerPreviewDimensions,
    resolveTextLayerPreviewSrc,
    shouldAutoRetryTextLayerPreview,
    TEXT_LAYER_PREVIEW_MAX_AUTO_RETRIES,
} from "../src/lib/canvas/text-layer-preview";

test("retains measured dimensions across preview URL changes for the same source", () => {
    let state = createTextLayerPreviewState("image:a");
    assert.equal(resolveTextLayerPreviewDimensions(undefined, undefined, state, "image:a"), undefined);
    state = reduceTextLayerPreview(state, { type: "loaded", identity: "image:a", src: "blob:preview-1", width: 800, height: 500 });
    assert.deepEqual(resolveTextLayerPreviewDimensions(undefined, undefined, state, "image:a"), { width: 800, height: 500 });
    // A later load (preview swap/eviction/retry) keeps the source size and metadata still wins.
    state = reduceTextLayerPreview(state, { type: "loaded", identity: "image:a", src: "blob:preview-2", width: 800, height: 500 });
    assert.deepEqual(resolveTextLayerPreviewDimensions(undefined, undefined, state, "image:a"), { width: 800, height: 500 });
    assert.deepEqual(resolveTextLayerPreviewDimensions(640, 400, state, "image:a"), { width: 640, height: 400 });
    // Switching source resets retained dimensions; stale events are ignored.
    state = reduceTextLayerPreview(state, { type: "loaded", identity: "image:b", src: "blob:preview-3", width: 100, height: 100 });
    assert.equal(state.measurement?.identity, "image:a");
    state = reduceTextLayerPreview(state, { type: "source", identity: "image:b" });
    assert.equal(resolveTextLayerPreviewDimensions(undefined, undefined, state, "image:b"), undefined);
});

test("preview failures recover through retry and original-blob fallback instead of sticking", () => {
    let state = createTextLayerPreviewState("image:a");
    state = reduceTextLayerPreview(state, { type: "failed", identity: "image:a", src: "blob:preview-1" });
    assert.equal(resolveTextLayerPreviewSrc({ identity: "image:a", state, previewUrl: "blob:preview-1", fallbackUrl: "blob:original", resourceUrl: undefined }), "blob:original");
    assert.equal(resolveTextLayerPreviewSrc({ identity: "image:a", state, previewUrl: "blob:preview-1", fallbackUrl: undefined, resourceUrl: undefined }), undefined);
    assert.equal(shouldAutoRetryTextLayerPreview(state, "image:a"), true);
    state = reduceTextLayerPreview(state, { type: "retry", identity: "image:a", auto: true });
    assert.equal(state.failure, null);
    assert.equal(state.retry.nonce, 1);
    assert.equal(state.retry.count, 1);
    assert.equal(resolveTextLayerPreviewSrc({ identity: "image:a", state, previewUrl: "blob:preview-1", fallbackUrl: undefined, resourceUrl: undefined, bypassPreview: true }), undefined);
    for (let count = 1; count < TEXT_LAYER_PREVIEW_MAX_AUTO_RETRIES; count += 1) {
        state = reduceTextLayerPreview(state, { type: "failed", identity: "image:a", src: "blob:original" });
        state = reduceTextLayerPreview(state, { type: "retry", identity: "image:a", auto: true });
    }
    state = reduceTextLayerPreview(state, { type: "failed", identity: "image:a", src: "blob:original" });
    assert.equal(shouldAutoRetryTextLayerPreview(state, "image:a"), false);
    state = reduceTextLayerPreview(state, { type: "retry", identity: "image:a", auto: false });
    assert.equal(state.retry.count, 0);
    assert.equal(state.failure, null);
    state = reduceTextLayerPreview(state, { type: "failed", identity: "image:a", src: "blob:preview-1" });
    state = reduceTextLayerPreview(state, { type: "loaded", identity: "image:a", src: "blob:original", width: 10, height: 10 });
    assert.equal(state.failure, null);
    assert.equal(state.retry.count, 0);
});
