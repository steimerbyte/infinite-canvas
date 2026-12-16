import assert from "node:assert/strict";
import { test } from "node:test";
import { ByteLruCache } from "../src/lib/canvas/rendering/lru";
import { DisplaySourceCache } from "../src/lib/canvas/rendering/image-source-cache";
import { getRenderingMetrics, recordRenderingMetric, resetRenderingMetrics } from "../src/lib/canvas/rendering/metrics";
import { DEFAULT_SETTLE_DELAY_MS, RenderScheduler, SettleDebouncer, canUpgradeDuringInteraction, isAbortError, type TimerApi } from "../src/lib/canvas/rendering/scheduler";
import { MAX_DIRECT_ORIGINAL_EDGE, PREVIEW_EDGE, effectiveDpr, selectTier } from "../src/lib/canvas/rendering/tiers";
import { CULL_PADDING_SCREEN, computeViewBounds, isInRect, prefetchBounds } from "../src/lib/canvas/rendering/viewport";

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

async function flush() {
    for (let index = 0; index < 4; index++) await Promise.resolve();
}

test("selectTier covers zoom, DPR cap and natural edge matrix", () => {
    const node = { width: 640, height: 640 };
    const cases: { natural: number; k: number; dpr: number; tier: string; servedEdge: number }[] = [
        { natural: 1024, k: 0.25, dpr: 1, tier: "preview", servedEdge: PREVIEW_EDGE },
        { natural: 1024, k: 1, dpr: 1, tier: "preview", servedEdge: PREVIEW_EDGE },
        { natural: 1024, k: 1, dpr: 2, tier: "original", servedEdge: 1024 },
        { natural: 1024, k: 2, dpr: 1, tier: "original", servedEdge: 1024 },
        { natural: 1024, k: 2, dpr: 2, tier: "original", servedEdge: 1024 },
        { natural: 1024, k: 5, dpr: 2, tier: "original", servedEdge: 1024 },
        { natural: 2048, k: 0.25, dpr: 1, tier: "preview", servedEdge: PREVIEW_EDGE },
        { natural: 2048, k: 1, dpr: 1, tier: "preview", servedEdge: PREVIEW_EDGE },
        { natural: 2048, k: 1, dpr: 2, tier: "original", servedEdge: 2048 },
        { natural: 2048, k: 2, dpr: 1, tier: "original", servedEdge: 2048 },
        { natural: 2048, k: 2, dpr: 2, tier: "original", servedEdge: 2048 },
        { natural: 2048, k: 5, dpr: 2, tier: "original", servedEdge: 2048 },
        { natural: 4096, k: 2, dpr: 2, tier: "original", servedEdge: 4096 },
        { natural: 4096, k: 5, dpr: 2, tier: "original", servedEdge: 4096 },
        { natural: 8000, k: 0.25, dpr: 1, tier: "preview", servedEdge: PREVIEW_EDGE },
        { natural: 8000, k: 2, dpr: 2, tier: "preview", servedEdge: PREVIEW_EDGE },
        { natural: 8000, k: 5, dpr: 2, tier: "preview", servedEdge: PREVIEW_EDGE },
    ];
    for (const item of cases) {
        const result = selectTier({ nodeSize: node, naturalSize: { width: item.natural, height: item.natural }, viewportK: item.k, dpr: item.dpr });
        assert.equal(result.tier, item.tier, `natural=${item.natural} k=${item.k} dpr=${item.dpr}`);
        assert.equal(result.servedEdge, item.servedEdge, `servedEdge natural=${item.natural} k=${item.k} dpr=${item.dpr}`);
        assert.equal(result.neededEdge, 640 * item.k * Math.min(item.dpr, 2));
        assert.equal(result.upgrade, item.tier === "original");
    }
});

test("selectTier uses contain display edge, freeResize max edge, DPR cap and 0.9 threshold", () => {
    assert.equal(effectiveDpr(1), 1);
    assert.equal(effectiveDpr(2), 2);
    assert.equal(effectiveDpr(4), 2);
    assert.equal(effectiveDpr(1.5), 1.5);

    const wide = selectTier({ nodeSize: { width: 640, height: 640 }, naturalSize: { width: 2048, height: 1024 }, viewportK: 5, dpr: 2 });
    assert.equal(wide.displayLong, 640);
    assert.equal(wide.neededEdge, 6400);
    assert.equal(wide.tier, MAX_DIRECT_ORIGINAL_EDGE > 0 && 2048 <= MAX_DIRECT_ORIGINAL_EDGE ? "original" : "preview");

    const contain = selectTier({ nodeSize: { width: 640, height: 320 }, naturalSize: { width: 1024, height: 1024 }, viewportK: 1, dpr: 2 });
    assert.equal(contain.displayLong, 320);
    assert.equal(contain.neededEdge, 640);
    assert.equal(contain.tier, "preview");

    const fill = selectTier({ nodeSize: { width: 640, height: 320 }, naturalSize: { width: 1024, height: 1024 }, viewportK: 1, dpr: 2, freeResize: true });
    assert.equal(fill.displayLong, 640);
    assert.equal(fill.neededEdge, 1280);
    assert.equal(fill.tier, "original");

    const belowThreshold = selectTier({ nodeSize: { width: 853, height: 853 }, naturalSize: { width: 1024, height: 1024 }, viewportK: 1, dpr: 1 });
    assert.equal(belowThreshold.tier, "preview");
    const aboveThreshold = selectTier({ nodeSize: { width: 854, height: 854 }, naturalSize: { width: 1024, height: 1024 }, viewportK: 1, dpr: 1 });
    assert.equal(aboveThreshold.tier, "original");

    assert.equal(selectTier({ nodeSize: { width: 640, height: 640 }, naturalSize: { width: 1024, height: 1024 }, viewportK: 1, dpr: 8 }).neededEdge, 1280);
});

test("selectTier keeps preview for GIF and animated images", () => {
    const gif = selectTier({ nodeSize: { width: 640, height: 640 }, naturalSize: { width: 2048, height: 2048 }, viewportK: 5, dpr: 2, mimeType: "image/gif" });
    assert.equal(gif.tier, "preview");
    assert.equal(gif.reason, "animated");
    const gifParams = selectTier({ nodeSize: { width: 640, height: 640 }, naturalSize: { width: 2048, height: 2048 }, viewportK: 5, dpr: 2, mimeType: "IMAGE/GIF; charset=binary" });
    assert.equal(gifParams.tier, "preview");
    const animatedWebp = selectTier({ nodeSize: { width: 640, height: 640 }, naturalSize: { width: 2048, height: 2048 }, viewportK: 5, dpr: 2, mimeType: "image/webp", animated: true });
    assert.equal(animatedWebp.tier, "preview");
    const staticWebp = selectTier({ nodeSize: { width: 640, height: 640 }, naturalSize: { width: 2048, height: 2048 }, viewportK: 5, dpr: 2, mimeType: "image/webp" });
    assert.equal(staticWebp.tier, "original");
    const tooLarge = selectTier({ nodeSize: { width: 640, height: 640 }, naturalSize: { width: 8000, height: 6000 }, viewportK: 5, dpr: 2 });
    assert.equal(tooLarge.reason, "original-too-large");
});

test("computeViewBounds applies 320 screen-pixel padding at k=0.05 and k=5", () => {
    assert.equal(CULL_PADDING_SCREEN, 320);
    const size = { width: 1000, height: 800 };
    const far = computeViewBounds({ x: 0, y: 0, k: 0.05 }, size, 320);
    assert.deepEqual(far, { left: -6400, top: -6400, right: 26400, bottom: 22400 });
    const close = computeViewBounds({ x: 100, y: -50, k: 5 }, size, 320);
    assert.deepEqual(close, { left: -84, top: -54, right: 244, bottom: 234 });
    assert.ok(isInRect(close, { position: { x: 200, y: 150 }, width: 20, height: 20 }));
    assert.ok(!isInRect(close, { position: { x: 300, y: 150 }, width: 20, height: 20 }));
    assert.ok(isInRect(close, { position: { x: 180, y: 100 }, width: 20, height: 20 }));
    const prefetch = prefetchBounds({ x: 0, y: 0, k: 1 }, size, 0.5);
    assert.deepEqual(prefetch, { left: -400, top: -400, right: 1400, bottom: 1200 });
});

test("ByteLruCache evicts oldest unreferenced entries and respects visibility and byte budget", () => {
    const evicted: string[] = [];
    const cache = new ByteLruCache<string, string>({ maxEntries: 2, onEvict: (value, key) => evicted.push(`${key}:${value}`), now: () => 1 });
    cache.set("a", "A");
    cache.set("b", "B");
    assert.equal(cache.peek("a"), "A");
    cache.touch("a");
    cache.set("c", "C");
    assert.deepEqual(evicted, ["b:B"]);
    assert.equal(cache.size, 2);

    const invisible: string[] = [];
    const visibleCache = new ByteLruCache<string, string>({ maxEntries: 2, onEvict: (_value, key) => invisible.push(key), now: () => 1 });
    visibleCache.set("old", "1");
    visibleCache.set("hidden", "2");
    visibleCache.touch("old");
    visibleCache.touch("hidden", false);
    visibleCache.set("new", "3");
    assert.deepEqual(invisible, ["hidden"]);
    assert.ok(visibleCache.has("old"));

    const byteEvicted: string[] = [];
    const byteCache = new ByteLruCache<string, string>({ maxEntries: 10, maxBytes: 100, onEvict: (_value, key) => byteEvicted.push(key), now: () => 1 });
    byteCache.set("a", "A", { bytes: 60, refs: 1 });
    byteCache.set("b", "B", { bytes: 60, refs: 1 });
    assert.equal(byteCache.size, 2);
    assert.equal(byteCache.bytes, 120);
    byteCache.release("a");
    assert.equal(byteEvicted[0], "a");
    assert.equal(byteCache.size, 1);
    assert.equal(byteCache.bytes, 60);
    assert.equal(byteCache.release("missing"), 0);
});

test("DisplaySourceCache keeps ref-counted entries, evicts unreferenced and revokes each URL once", async () => {
    const revoked: string[] = [];
    const loads: string[] = [];
    let nextUrl = 0;
    const cache = new DisplaySourceCache({
        maxEntries: 2,
        maxBytes: 1024 * 1024,
        loadBlob: async (key) => {
            loads.push(key);
            return new Blob([key]);
        },
        prepareUrl: async () => ({ url: `blob:test-${++nextUrl}`, width: 100, height: 100 }),
        revokeUrl: (url) => revoked.push(url),
    });
    const a = await cache.request("a");
    const b = await cache.request("b");
    assert.equal(loads.length, 2);
    const aAgain = await cache.request("a");
    assert.equal(aAgain.url, a.url);
    assert.equal(loads.length, 2);
    assert.equal(cache.refs("a"), 2);
    cache.release("b");
    const c = await cache.request("c");
    assert.deepEqual(revoked, [b.url]);
    assert.equal(cache.has("b"), false);
    cache.release("a");
    cache.release("a");
    assert.equal(cache.refs("a"), 0);
    cache.release("c");
    cache.invalidate("a");
    assert.deepEqual(revoked.slice().sort(), [a.url, b.url].sort());
    cache.clear();
    assert.deepEqual(revoked.slice().sort(), [a.url, b.url, c.url].sort());
    assert.equal(new Set(revoked).size, 3);
});

test("DisplaySourceCache never evicts a retained entry and evicts on release", async () => {
    const revoked: string[] = [];
    let nextUrl = 0;
    const cache = new DisplaySourceCache({
        maxEntries: 1,
        maxBytes: 1024,
        loadBlob: async () => new Blob(["x"]),
        prepareUrl: async () => ({ url: `blob:retained-${++nextUrl}`, width: 10, height: 10 }),
        revokeUrl: (url) => revoked.push(url),
    });
    const a = await cache.request("a");
    const b = await cache.request("b");
    assert.deepEqual(revoked, []);
    cache.release("a");
    assert.deepEqual(revoked, [a.url]);
    assert.equal(cache.has("b"), true);
    assert.equal(cache.refs("b"), 1);
    cache.release("b");
    assert.equal(cache.has("b"), true);
    cache.clear();
    assert.deepEqual(revoked, [a.url, b.url]);
});

test("RenderScheduler enforces concurrency 2 and priority order", async () => {
    const scheduler = new RenderScheduler({ concurrency: 2 });
    const gates = new Map<string, ReturnType<typeof deferred<string>>>();
    const started: string[] = [];
    let active = 0;
    let maxActive = 0;
    const start = (key: string, priority: "interactive" | "background" = "interactive") => {
        const gate = deferred<string>();
        gates.set(key, gate);
        return scheduler.schedule(
            key,
            async () => {
                started.push(key);
                active += 1;
                maxActive = Math.max(maxActive, active);
                try {
                    return await gate.promise;
                } finally {
                    active -= 1;
                }
            },
            { priority },
        );
    };
    const p1 = start("a");
    const p2 = start("b");
    const p3 = start("c", "background");
    const p4 = start("d", "interactive");
    await flush();
    assert.deepEqual(started, ["a", "b"]);
    assert.equal(scheduler.activeCount, 2);
    assert.equal(scheduler.pending, 2);
    gates.get("a")!.resolve("A");
    assert.equal(await p1, "A");
    await flush();
    assert.deepEqual(started, ["a", "b", "d"]);
    assert.equal(maxActive, 2);
    gates.get("b")!.resolve("B");
    gates.get("d")!.resolve("D");
    await flush();
    assert.deepEqual(started, ["a", "b", "d", "c"]);
    gates.get("c")!.resolve("C");
    assert.deepEqual(await Promise.all([p2, p3, p4]), ["B", "C", "D"]);
    assert.equal(scheduler.activeCount, 0);
});

test("RenderScheduler aborts queued and running tasks and keeps slots until runner settles", async () => {
    const scheduler = new RenderScheduler({ concurrency: 1 });
    const blocker = deferred<void>();
    const blockerPromise = scheduler.schedule("block", async () => blocker.promise);
    let ranQueued = false;
    const queuedController = new AbortController();
    const queued = scheduler.schedule("queued", async () => {
        ranQueued = true;
        return "never";
    }, { signal: queuedController.signal });
    queuedController.abort();
    await assert.rejects(queued, (error) => isAbortError(error));
    blocker.resolve();
    await blockerPromise;
    await flush();
    assert.equal(ranQueued, false);

    let abortedSignal: AbortSignal | undefined;
    const ignoredAbortGate = deferred<void>();
    const runningController = new AbortController();
    const running = scheduler.schedule("running", async (signal) => {
        abortedSignal = signal;
        await ignoredAbortGate.promise;
        return "late";
    }, { signal: runningController.signal });
    const second = scheduler.schedule("second", async () => "second");
    await flush();
    runningController.abort();
    await assert.rejects(running, (error) => isAbortError(error));
    assert.equal(abortedSignal?.aborted, true);
    assert.equal(scheduler.activeCount, 1);
    await flush();
    let secondStarted = false;
    void second.then(() => { secondStarted = true; });
    await flush();
    assert.equal(secondStarted, false);
    ignoredAbortGate.resolve();
    await flush();
    assert.equal(await second, "second");
});

test("SettleDebouncer resets on repeated input and fires once after 140 ms", () => {
    let now = 0;
    let seq = 0;
    const pending = new Map<number, { at: number; callback: () => void }>();
    const fakeTimers: TimerApi = {
        setTimeout: (callback, ms) => {
            const id = ++seq;
            pending.set(id, { at: now + ms, callback });
            return id;
        },
        clearTimeout: (handle) => {
            pending.delete(handle as number);
        },
    };
    const debouncer = new SettleDebouncer(DEFAULT_SETTLE_DELAY_MS, fakeTimers);
    assert.equal(DEFAULT_SETTLE_DELAY_MS, 140);
    const calls: string[] = [];
    const advance = (ms: number) => {
        now += ms;
        for (const [id, entry] of [...pending.entries()].sort((a, b) => a[1].at - b[1].at)) {
            if (entry.at > now) continue;
            if (!pending.has(id)) continue;
            pending.delete(id);
            entry.callback();
        }
    };
    debouncer.schedule("node", () => calls.push("first"));
    advance(100);
    debouncer.schedule("node", () => calls.push("second"));
    advance(139);
    assert.deepEqual(calls, []);
    assert.equal(debouncer.isPending("node"), true);
    advance(1);
    assert.deepEqual(calls, ["second"]);
    assert.equal(debouncer.pendingCount, 0);

    debouncer.schedule("other", () => calls.push("cancelled"));
    debouncer.cancel("other");
    advance(200);
    assert.deepEqual(calls, ["second"]);
    assert.equal(canUpgradeDuringInteraction({ interacting: false, viewportDelta: 0 }), true);
    assert.equal(canUpgradeDuringInteraction({ interacting: true }), false);
    assert.equal(canUpgradeDuringInteraction({ viewportDelta: 0.5 }), false);
});

test("DisplaySourceCache aborts queued loads and revokes URLs prepared after abort", async () => {
    const revoked: string[] = [];
    let loadSignal: AbortSignal | undefined;
    const loadGate = deferred<Blob>();
    const cache = new DisplaySourceCache({
        maxEntries: 4,
        loadBlob: async (_key, signal) => {
            loadSignal = signal;
            return new Promise<Blob>((resolve, reject) => {
                const abort = () => reject(signal.reason);
                signal.addEventListener("abort", abort, { once: true });
                void loadGate.promise.then(resolve, reject);
            });
        },
        prepareUrl: async () => ({ url: "blob:unused", width: 10, height: 10 }),
        revokeUrl: (url) => revoked.push(url),
    });
    const controller = new AbortController();
    const pending = cache.request("aborted", { signal: controller.signal });
    await flush();
    controller.abort();
    await assert.rejects(pending, (error) => isAbortError(error));
    assert.equal(loadSignal?.aborted, true);
    await flush();
    assert.equal(cache.stats.inflight, 0);
    assert.deepEqual(revoked, []);

    const controller2 = new AbortController();
    const lateCache = new DisplaySourceCache({
        maxEntries: 4,
        loadBlob: async () => new Blob(["late"]),
        prepareUrl: async () => {
            controller2.abort();
            return { url: "blob:late", width: 10, height: 10 };
        },
        revokeUrl: (url) => revoked.push(url),
    });
    const late = lateCache.request("late", { signal: controller2.signal });
    await assert.rejects(late, (error) => isAbortError(error));
    await flush();
    assert.ok(revoked.includes("blob:late"));
    assert.equal(lateCache.stats.inflight, 0);
});

test("metrics counters aggregate events when disabled in Node", () => {
    resetRenderingMetrics();
    recordRenderingMetric({ type: "preview-ready", storageKey: "k1" });
    recordRenderingMetric({ type: "upgrade-start", storageKey: "k1" });
    recordRenderingMetric({ type: "upgrade-ready", storageKey: "k1", durationMs: 12 });
    recordRenderingMetric({ type: "upgrade-failed", storageKey: "k2" });
    recordRenderingMetric({ type: "upgrade-evicted", storageKey: "k3" });
    const snapshot = getRenderingMetrics();
    assert.equal(snapshot.enabled, false);
    assert.equal(snapshot.counters.previewReady, 1);
    assert.equal(snapshot.counters.upgradeStart, 1);
    assert.equal(snapshot.counters.upgradeReady, 1);
    assert.equal(snapshot.counters.upgradeFailed, 1);
    assert.equal(snapshot.counters.upgradeEvicted, 1);
    assert.equal(snapshot.lastUpgradeMs, 12);
    assert.deepEqual(snapshot.events, []);
    resetRenderingMetrics();
});
