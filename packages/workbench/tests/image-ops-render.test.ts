import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCubeLut } from "@infinite-canvas/shared/canvas/lut/cube";
import { applyPointOpsToRgba } from "@infinite-canvas/shared/canvas/image-ops/color";
import { ImageExportError } from "@infinite-canvas/shared/canvas/image-ops/export-spec";
import { IMAGE_ADJUST_DEFAULTS, IMAGE_ADJUST_KINDS, IMAGE_ADJUST_RANGES, segmentImageOps } from "@infinite-canvas/shared/canvas/image-ops/params";
import { transformPixelData } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { CanvasLutReference, ImageExportSpec, ImageOp, ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import type { TimerApi } from "../src/lib/canvas/rendering/scheduler";
import {
    RenderWorkerPool,
    type WorkerCancelRequest,
    type WorkerJobRequest,
    type WorkerLike,
    type WorkerResponseMessage,
} from "../src/lib/canvas/rendering/worker-bridge";
import { encodeImageBlob } from "../src/lib/canvas/image-ops/encode";
import { orientedCanvasTransform } from "../src/lib/canvas/image-ops/render";
import { adjustUniformsForOps, hasDuplicateAdjustKinds } from "../src/lib/canvas/image-ops/shader";
import { bakeImageTransform } from "../src/lib/canvas/image-ops/transform-render";
import { IMAGE_OPS_HEAVY_KINDS, IMAGE_OPS_WORKER_TIMEOUTS, OPS_PREVIEW_MAX_EDGE, createLutResolver, opLutKey } from "../src/lib/canvas/image-ops/worker-jobs";

test("canonical segmentation splits adjust runs around LUT ops and maps adjust uniforms", () => {
    const lutRef: CanvasLutReference = { kind: "preset", preset: "warm", name: "Warm" };
    const ops: ImageOp[] = [
        { kind: "saturation", value: 0.4 },
        { kind: "brightness", value: 0.1 },
        { kind: "lut", lut: lutRef, mix: 0.8 },
        { kind: "vignette", value: 0.5 },
        { kind: "temperature", value: -0.2 },
        { kind: "brightness", value: 0 },
    ];
    const segments = segmentImageOps(ops);
    assert.deepEqual(segments, [
        { kind: "adjust", ops: [{ kind: "brightness", value: 0.1 }, { kind: "saturation", value: 0.4 }] },
        { kind: "lut", op: { kind: "lut", lut: lutRef, mix: 0.8 } },
        { kind: "adjust", ops: [{ kind: "temperature", value: -0.2 }, { kind: "vignette", value: 0.5 }] },
    ]);

    const empty = adjustUniformsForOps([]);
    for (const kind of IMAGE_ADJUST_KINDS) assert.equal(empty[kind], IMAGE_ADJUST_DEFAULTS[kind]);
    const values = adjustUniformsForOps([
        { kind: "brightness", value: 0.25 },
        { kind: "sepia", value: 5 },
        { kind: "contrast", value: -3 },
    ]);
    assert.equal(values.brightness, 0.25);
    assert.equal(values.sepia, IMAGE_ADJUST_RANGES.sepia.max);
    assert.equal(values.contrast, IMAGE_ADJUST_RANGES.contrast.min);
    assert.equal(hasDuplicateAdjustKinds([{ kind: "brightness", value: 0.1 }, { kind: "brightness", value: 0.2 }]), true);
    assert.equal(hasDuplicateAdjustKinds(segments[0].kind === "adjust" ? segments[0].ops : []), false);
});

test("orientedCanvasTransform matches shared transformPixelData for all rotation/flip combinations", () => {
    const width = 3;
    const height = 2;
    const source = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const offset = (y * width + x) * 4;
            source[offset] = x * 40 + 10;
            source[offset + 1] = y * 60 + 20;
            source[offset + 2] = (x + 1) * (y + 1) * 17;
            source[offset + 3] = 255;
        }
    }
    for (const rotate of [0, 90, 180, 270] as const) {
        for (const flipH of [false, true]) {
            for (const flipV of [false, true]) {
                const transform: ImageTransform = { rotate, flipH, flipV };
                const expected = transformPixelData(source, width, height, transform);
                const geo = orientedCanvasTransform(width, height, transform);
                assert.equal(geo.width, expected.width);
                assert.equal(geo.height, expected.height);
                const [a, b, c, d, e, f] = geo.matrix;
                const out = new Uint8ClampedArray(expected.data.length);
                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        const sx = x + 0.5;
                        const sy = y + 0.5;
                        const dx = Math.floor(a * sx + c * sy + e);
                        const dy = Math.floor(b * sx + d * sy + f);
                        assert.ok(dx >= 0 && dx < geo.width && dy >= 0 && dy < geo.height, `mapping in bounds for ${JSON.stringify(transform)}`);
                        const sourceOffset = (y * width + x) * 4;
                        const targetOffset = (dy * geo.width + dx) * 4;
                        for (let channel = 0; channel < 4; channel++) out[targetOffset + channel] = source[sourceOffset + channel];
                    }
                }
                assert.deepEqual(Array.from(out), Array.from(expected.data), `transform ${JSON.stringify(transform)}`);
            }
        }
    }
});

test("default adjust stack leaves straight RGBA bytes untouched and preserves alpha", () => {
    const original = new Uint8ClampedArray([0, 12, 255, 77, 128, 64, 32, 0, 250, 1, 2, 255, 9, 8, 7, 128]);
    const buffer = new Uint8ClampedArray(original);
    const defaults = IMAGE_ADJUST_KINDS.map((kind) => ({ kind, value: IMAGE_ADJUST_DEFAULTS[kind] }) as ImageOp);
    applyPointOpsToRgba(buffer, defaults, { width: 2, height: 2 });
    assert.deepEqual(Array.from(buffer), Array.from(original));
});

test("vignette uses pixel-center uv coordinates matching the WebGL vUv convention", () => {
    const width = 4;
    const height = 3;
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    applyPointOpsToRgba(rgba, [{ kind: "vignette", value: 0.75 }], { width, height });
    const strength = 0.75;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const u = (x + 0.5) / width;
            const v = (y + 0.5) / height;
            const dx = (u - 0.5) * 2;
            const dy = (v - 0.5) * 2;
            const radiusSquared = Math.min(1, Math.max(0, (dx * dx + dy * dy) / 2));
            const expected = Math.round(255 * (1 - strength * radiusSquared));
            const offset = (y * width + x) * 4;
            assert.equal(rgba[offset], expected, `r at ${x},${y}`);
            assert.equal(rgba[offset + 1], expected);
            assert.equal(rgba[offset + 2], expected);
            assert.equal(rgba[offset + 3], 255);
        }
    }
});

test("opLutKey and createLutResolver map resolved LUT data by reference identity", () => {
    const identityLut = parseCubeLut("LUT_3D_SIZE 2\n0e0 0e0 0e0\n1e0 0e0 0e0\n0e0 1e0 0e0\n1e0 1e0 0e0\n0e0 0e0 1e0\n1e0 0e0 1e0\n0e0 1e0 1e0\n1e0 1e0 1e0\n");
    const preset: CanvasLutReference = { kind: "preset", preset: "warm", name: "Warm" };
    const file: CanvasLutReference = { kind: "file", key: "lut:abc", name: "look.cube" };
    assert.notEqual(opLutKey(preset), opLutKey(file));
    assert.equal(opLutKey({ ...preset, name: "Renamed" }), opLutKey(preset));
    const resolver = createLutResolver({ [opLutKey(preset)]: identityLut });
    assert.equal(resolver(preset), identityLut);
    assert.equal(resolver(file), undefined);
    assert.equal(createLutResolver(undefined)(preset), undefined);
});

test("encodeImageBlob validates export format and rejects oversized targets without clamping", async () => {
    const source = new Blob(["bytes"], { type: "image/png" });
    await assert.rejects(
        encodeImageBlob(source, { format: "jpeg", scale: { width: 9000, height: 10 } }, { sourceWidth: 100, sourceHeight: 100 }),
        (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_TOO_LARGE",
    );
    await assert.rejects(
        encodeImageBlob(source, { format: "webp", scale: 500 }, { sourceWidth: 100, sourceHeight: 100 }),
        (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_TOO_LARGE",
    );
    await assert.rejects(
        encodeImageBlob(source, { format: "gif" } as unknown as ImageExportSpec, { sourceWidth: 10, sourceHeight: 10 }),
        (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_INVALID_FORMAT",
    );
});

test("encode and transform bake reject pre-aborted signals before DOM/worker access", async () => {
    const controller = new AbortController();
    const reason = new DOMException("cancelled", "AbortError");
    controller.abort(reason);
    const source = new Blob(["bytes"], { type: "image/png" });
    const rotate: ImageTransform = { rotate: 90, flipH: false, flipV: false };
    await assert.rejects(encodeImageBlob(source, { format: "png" }, { signal: controller.signal, sourceWidth: 10, sourceHeight: 10 }), (error: unknown) => error === reason);
    await assert.rejects(bakeImageTransform(source, rotate, { signal: controller.signal }), (error: unknown) => error === reason);
    await assert.rejects(bakeImageTransform(source, { rotate: 0, flipH: false, flipV: false }, { signal: controller.signal }), (error: unknown) => error === reason);
});

test("image-ops worker kinds mirror LUT timeouts and register heavy kinds", () => {
    assert.equal(OPS_PREVIEW_MAX_EDGE, 768);
    assert.deepEqual(IMAGE_OPS_WORKER_TIMEOUTS, { "ops-preview": 15_000, "ops-bake": 180_000, encode: 180_000, "transform-bake": 180_000 });
    assert.deepEqual([...IMAGE_OPS_HEAVY_KINDS].sort(), ["ops-bake", "transform-bake"]);
});

type Posted = { message: unknown; transfer?: Transferable[] };

class FakeWorker implements WorkerLike {
    posted: Posted[] = [];
    terminated = false;
    private listeners = new Map<string, Set<(event: unknown) => void>>();

    postMessage(message: unknown, transfer?: Transferable[]) {
        if (this.terminated) throw new Error("Worker terminated");
        this.posted.push({ message, transfer });
    }

    terminate() {
        this.terminated = true;
    }

    addEventListener(type: string, listener: (event: unknown) => void) {
        let set = this.listeners.get(type);
        if (!set) {
            set = new Set();
            this.listeners.set(type, set);
        }
        set.add(listener);
    }

    removeEventListener(type: string, listener: (event: unknown) => void) {
        this.listeners.get(type)?.delete(listener);
    }

    emit(type: string, event: unknown) {
        for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
    }

    jobMessages(): WorkerJobRequest[] {
        return this.posted.map((entry) => entry.message).filter((message): message is WorkerJobRequest => typeof message === "object" && message !== null && (message as WorkerCancelRequest).kind !== "cancel");
    }

    respond(id: number, result: unknown) {
        const data: WorkerResponseMessage = { id, ok: true, result };
        this.emit("message", { data });
    }
}

function fakeTimers() {
    let nextHandle = 1;
    const pending = new Map<number, { callback: () => void; ms: number }>();
    const scheduled: number[] = [];
    const timers: TimerApi = {
        setTimeout(callback, ms) {
            const handle = nextHandle++;
            pending.set(handle, { callback, ms });
            scheduled.push(ms);
            return handle;
        },
        clearTimeout(handle) {
            pending.delete(handle as number);
        },
    };
    return { timers, scheduled, pendingCount: () => pending.size };
}

function fakeBitmap() {
    return { width: 16, height: 16, closed: 0, close() { this.closed += 1; } } as unknown as ImageBitmap & { closed: number };
}

async function flush() {
    for (let index = 0; index < 6; index++) await Promise.resolve();
}

test("RenderWorkerPool dispatches image-ops kinds with matching timeouts and bitmap transfer", async () => {
    const workers: FakeWorker[] = [];
    const clock = fakeTimers();
    const pool = new RenderWorkerPool({
        maxWorkers: 1,
        workerFactory: () => {
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
        },
        timers: clock.timers,
    });
    try {
        const previewPromise = pool.submit("ops-preview", { sourceKey: "src-1", blob: new Blob(["img"]), ops: [{ kind: "brightness", value: 0.2 }], maxEdge: OPS_PREVIEW_MAX_EDGE });
        const worker = workers[0];
        const previewRequest = worker.jobMessages()[0];
        assert.equal(previewRequest.kind, "ops-preview");
        assert.equal(clock.scheduled.at(-1), 15_000);
        assert.deepEqual(worker.posted[0].transfer, []);
        const previewBitmap = fakeBitmap();
        worker.respond(previewRequest.id, previewBitmap);
        assert.equal(await previewPromise, previewBitmap);

        const bakeBitmap = fakeBitmap();
        const bakePromise = pool.submit("ops-bake", { bitmap: bakeBitmap, ops: [{ kind: "sepia", value: 1 }] });
        const bakeRequest = worker.jobMessages()[1];
        assert.equal(bakeRequest.kind, "ops-bake");
        assert.equal(clock.scheduled.at(-1), 180_000);
        assert.deepEqual(worker.posted[1].transfer, [bakeBitmap]);
        worker.respond(bakeRequest.id, new Blob(["png"]));
        await bakePromise;

        const encodePromise = pool.submit("encode", { blob: new Blob(["x"]), width: 64, height: 32, mimeType: "image/jpeg", quality: 0.9, background: "#ffffff" });
        const encodeRequest = worker.jobMessages()[2];
        assert.equal(encodeRequest.kind, "encode");
        assert.equal(clock.scheduled.at(-1), 180_000);
        assert.deepEqual(worker.posted[2].transfer, []);
        worker.respond(encodeRequest.id, new Blob(["jpg"], { type: "image/jpeg" }));
        assert.equal((await encodePromise).type, "image/jpeg");

        const transformPromise = pool.submit("transform-bake", { blob: new Blob(["x"]), transform: { rotate: 90, flipH: false, flipV: false } });
        const transformRequest = worker.jobMessages()[3];
        assert.equal(transformRequest.kind, "transform-bake");
        assert.equal(clock.scheduled.at(-1), 180_000);
        assert.deepEqual(worker.posted[3].transfer, []);
        const transformResult = { blob: new Blob(["png"]), width: 2, height: 1, mimeType: "image/png" };
        worker.respond(transformRequest.id, transformResult);
        assert.deepEqual(await transformPromise, transformResult);
        assert.equal(clock.pendingCount(), 0);
    } finally {
        pool.terminate();
    }
});

test("ops-bake and transform-bake share the heavy concurrency cap while encode runs in parallel", async () => {
    const workers: FakeWorker[] = [];
    const pool = new RenderWorkerPool({
        maxWorkers: 2,
        heavyConcurrency: 1,
        workerFactory: () => {
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
        },
    });
    try {
        const bake1 = pool.submit("ops-bake", { blob: new Blob(["a"]), ops: [] });
        const bake2 = pool.submit("transform-bake", { blob: new Blob(["b"]), transform: { rotate: 180, flipH: false, flipV: false } });
        const encode = pool.submit("encode", { blob: new Blob(["c"]), width: 10, height: 10, mimeType: "image/png" });
        assert.deepEqual(pool.stats, { workers: 2, active: 2, queued: 1, pending: 3, heavyActive: 1 });
        assert.equal(workers[0].jobMessages()[0].kind, "ops-bake");
        assert.equal(workers[1].jobMessages()[0].kind, "encode");

        workers[1].respond(workers[1].jobMessages()[0].id, new Blob(["encoded"], { type: "image/png" }));
        assert.equal((await encode).type, "image/png");
        await flush();
        assert.equal(workers[0].jobMessages().length, 1, "queued transform-bake waits for the heavy slot");

        workers[0].respond(workers[0].jobMessages()[0].id, new Blob(["baked"]));
        await bake1;
        await flush();
        const transformEntry = workers
            .flatMap((worker) => worker.jobMessages().map((message) => ({ worker, message })))
            .find((entry) => entry.message.kind === "transform-bake");
        assert.ok(transformEntry, "queued transform-bake starts once the heavy slot is free");
        assert.equal(pool.stats.heavyActive, 1);
        transformEntry.worker.respond(transformEntry.message.id, { blob: new Blob(["transformed"]), width: 10, height: 10, mimeType: "image/png" });
        assert.equal((await bake2).width, 10);
        assert.equal(pool.stats.pending, 0);
    } finally {
        pool.terminate();
    }
});
