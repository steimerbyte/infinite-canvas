import assert from "node:assert/strict";
import { test } from "node:test";
import { applyWheelZoom, createRafCoalescer, MAX_VIEWPORT_SCALE, MIN_VIEWPORT_SCALE, type WheelViewport } from "../src/lib/canvas/raf-coalescer";

function createFakeFrames() {
    let nextHandle = 1;
    const callbacks = new Map<number, () => void>();
    const canceled: number[] = [];
    let scheduleCalls = 0;
    return {
        schedule: (callback: () => void) => {
            scheduleCalls++;
            const handle = nextHandle++;
            callbacks.set(handle, callback);
            return handle;
        },
        cancel: (handle: number) => {
            canceled.push(handle);
            callbacks.delete(handle);
        },
        flushFrame() {
            const pending = [...callbacks.values()];
            callbacks.clear();
            for (const callback of pending) callback();
        },
        get scheduleCalls() {
            return scheduleCalls;
        },
        get pendingCount() {
            return callbacks.size;
        },
        canceled,
    };
}

test("5 pushes in one frame commit once with the latest value; a second frame commits again", () => {
    const frames = createFakeFrames();
    const commits: number[] = [];
    const coalescer = createRafCoalescer<number>({ commit: (value) => commits.push(value), schedule: frames.schedule, cancel: frames.cancel });

    for (let value = 1; value <= 5; value++) coalescer.push(value);
    assert.deepEqual(commits, []);
    assert.equal(frames.scheduleCalls, 1);
    assert.equal(frames.pendingCount, 1);
    assert.equal(coalescer.peek(), 5);
    assert.equal(coalescer.isPending(), true);

    frames.flushFrame();
    assert.deepEqual(commits, [5]);
    assert.equal(coalescer.isPending(), false);
    assert.equal(coalescer.peek(), undefined);

    coalescer.push(6);
    coalescer.push(7);
    assert.equal(frames.scheduleCalls, 2);
    frames.flushFrame();
    assert.deepEqual(commits, [5, 7]);
});

test("cancel discards the pending value and its scheduled frame", () => {
    const frames = createFakeFrames();
    const commits: number[] = [];
    const coalescer = createRafCoalescer<number>({ commit: (value) => commits.push(value), schedule: frames.schedule, cancel: frames.cancel });

    coalescer.push(1);
    coalescer.push(2);
    coalescer.cancel();
    assert.equal(coalescer.isPending(), false);
    assert.equal(coalescer.peek(), undefined);
    assert.equal(frames.pendingCount, 0);
    assert.equal(frames.canceled.length, 1);

    frames.flushFrame();
    assert.deepEqual(commits, []);

    coalescer.cancel();
    assert.equal(frames.canceled.length, 1);
});

test("a late frame callback after cancel or flush is ignored", () => {
    const callbacks: (() => void)[] = [];
    const commits: number[] = [];
    const coalescer = createRafCoalescer<number>({
        commit: (value) => commits.push(value),
        schedule: (callback) => {
            callbacks.push(callback);
            return callbacks.length;
        },
        cancel: () => {},
    });

    coalescer.push(1);
    coalescer.cancel();
    callbacks[0]();
    assert.deepEqual(commits, []);

    coalescer.push(2);
    coalescer.flush();
    assert.deepEqual(commits, [2]);
    callbacks[1]?.();
    assert.deepEqual(commits, [2]);
});

test("flush commits immediately, cancels the frame and does not double-commit", () => {
    const frames = createFakeFrames();
    const commits: number[] = [];
    const coalescer = createRafCoalescer<number>({ commit: (value) => commits.push(value), schedule: frames.schedule, cancel: frames.cancel });

    coalescer.flush();
    assert.deepEqual(commits, []);
    assert.equal(frames.scheduleCalls, 0);

    coalescer.push(10);
    coalescer.flush();
    assert.deepEqual(commits, [10]);
    assert.equal(coalescer.isPending(), false);
    assert.equal(frames.pendingCount, 0);
    assert.equal(frames.canceled.length, 1);

    frames.flushFrame();
    assert.deepEqual(commits, [10]);
});

test("identical pending values do not schedule another frame; custom equality is honored", () => {
    const frames = createFakeFrames();
    const commits: number[] = [];
    const coalescer = createRafCoalescer<number>({ commit: (value) => commits.push(value), schedule: frames.schedule, cancel: frames.cancel });

    coalescer.push(1);
    coalescer.push(1);
    coalescer.push(1);
    assert.equal(frames.scheduleCalls, 1);
    frames.flushFrame();
    assert.deepEqual(commits, [1]);

    const viewportCommits: WheelViewport[] = [];
    const viewportCoalescer = createRafCoalescer<WheelViewport>({
        commit: (value) => viewportCommits.push(value),
        schedule: frames.schedule,
        cancel: frames.cancel,
        equals: (a, b) => a.x === b.x && a.y === b.y && a.k === b.k,
    });
    viewportCoalescer.push({ x: 1, y: 2, k: 1 });
    viewportCoalescer.push({ x: 1, y: 2, k: 1 });
    assert.equal(frames.scheduleCalls, 2);
    viewportCoalescer.push({ x: 3, y: 2, k: 1 });
    assert.equal(frames.scheduleCalls, 2);
    frames.flushFrame();
    assert.deepEqual(viewportCommits, [{ x: 3, y: 2, k: 1 }]);
});

test("synchronous schedulers do not leave a stale frame handle", () => {
    let commits = 0;
    const coalescer = createRafCoalescer<number>({
        commit: () => {
            commits++;
        },
        schedule: (callback) => {
            callback();
            return 1;
        },
        cancel: () => {},
    });

    coalescer.push(1);
    assert.equal(commits, 1);
    assert.equal(coalescer.isPending(), false);
    coalescer.push(2);
    assert.equal(commits, 2);
});

test("default scheduler works without requestAnimationFrame (Node)", () => {
    const commits: number[] = [];
    const coalescer = createRafCoalescer<number>({ commit: (value) => commits.push(value) });
    coalescer.push(42);
    coalescer.flush();
    assert.deepEqual(commits, [42]);
    coalescer.push(43);
    coalescer.cancel();
    assert.equal(coalescer.isPending(), false);
});

test("applyWheelZoom preserves the mouse anchor, clamps 0.05..5 and is a no-op when clamped", () => {
    const initial: WheelViewport = { x: 120, y: -40, k: 1 };
    const mouseX = 300;
    const mouseY = 200;
    const zoomed = applyWheelZoom(initial, -100, mouseX, mouseY);
    assert.ok(Math.abs(zoomed.k - 1.1) < 1e-12);
    assert.ok(Math.abs((mouseX - zoomed.x) / zoomed.k - (mouseX - initial.x) / initial.k) < 1e-9);
    assert.ok(Math.abs((mouseY - zoomed.y) / zoomed.k - (mouseY - initial.y) / initial.k) < 1e-9);

    const zoomedOut = applyWheelZoom(initial, 100, mouseX, mouseY);
    assert.ok(Math.abs(zoomedOut.k - 1 / 1.1) < 1e-12);

    const atMax = { x: 0, y: 0, k: MAX_VIEWPORT_SCALE };
    assert.equal(applyWheelZoom(atMax, -100, mouseX, mouseY), atMax);

    const atMin = { x: 0, y: 0, k: MIN_VIEWPORT_SCALE };
    assert.equal(applyWheelZoom(atMin, 100, mouseX, mouseY), atMin);

    const extreme = applyWheelZoom(initial, -10000, mouseX, mouseY);
    assert.equal(extreme.k, MAX_VIEWPORT_SCALE);
    const otherExtreme = applyWheelZoom(initial, 10000, mouseX, mouseY);
    assert.equal(otherExtreme.k, MIN_VIEWPORT_SCALE);
});

test("coalescing wheel events matches sequential application of the same deltas", () => {
    const initial: WheelViewport = { x: 120, y: -40, k: 1 };
    const events = [
        { deltaY: -100, mouseX: 300, mouseY: 200 },
        { deltaY: -35, mouseX: 320, mouseY: 180 },
        { deltaY: 60, mouseX: 280, mouseY: 230 },
        { deltaY: -240, mouseX: 350, mouseY: 150 },
    ];

    let sequential = initial;
    for (const event of events) sequential = applyWheelZoom(sequential, event.deltaY, event.mouseX, event.mouseY);

    const frames = createFakeFrames();
    const commits: WheelViewport[] = [];
    const coalescer = createRafCoalescer<WheelViewport>({ commit: (value) => commits.push(value), schedule: frames.schedule, cancel: frames.cancel });
    let target = initial;
    for (const event of events) {
        const next = applyWheelZoom(target, event.deltaY, event.mouseX, event.mouseY);
        if (next === target) continue;
        target = next;
        coalescer.push(next);
    }
    assert.equal(frames.scheduleCalls, 1);
    assert.deepEqual(commits, []);
    frames.flushFrame();
    assert.equal(commits.length, 1);
    assert.deepEqual(commits[0], sequential);
});

test("wheel events clamped at the zoom limit do not schedule a commit", () => {
    const frames = createFakeFrames();
    const commits: WheelViewport[] = [];
    const coalescer = createRafCoalescer<WheelViewport>({ commit: (value) => commits.push(value), schedule: frames.schedule, cancel: frames.cancel });
    let target: WheelViewport = { x: 10, y: 20, k: MAX_VIEWPORT_SCALE };
    const next = applyWheelZoom(target, -120, 100, 100);
    if (next !== target) {
        target = next;
        coalescer.push(next);
    }
    assert.equal(frames.scheduleCalls, 0);
    assert.equal(target.k, MAX_VIEWPORT_SCALE);
    assert.deepEqual(commits, []);
});
