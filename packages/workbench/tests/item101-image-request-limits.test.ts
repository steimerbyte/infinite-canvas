import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { builtinCallScripts } from "@infinite-canvas/model-runtime/call-scripts/builtin";
import { ModelExecutionError } from "@infinite-canvas/shared/model-http";
import {
    IMAGE_REQUEST_MAX_DIMENSION,
    IMAGE_REQUEST_MIN_DIMENSION,
    normalizeReferenceImages,
    resolveImageRequestSize,
    type ImageRequestNormalizeDeps,
} from "../src/lib/image-request-limits";
import type { ReferenceImage } from "../src/types/image";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function crc32(bytes: Uint8Array) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array) {
    const chunk = new Uint8Array(12 + data.length);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, data.length);
    for (let index = 0; index < 4; index += 1) chunk[4 + index] = type.charCodeAt(index);
    chunk.set(data, 8);
    view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
    return chunk;
}

/** Minimal valid RGB PNG encoder used to build real image fixtures without a canvas. */
function encodePng(width: number, height: number, rgb: [number, number, number] = [255, 0, 0]) {
    const ihdr = new Uint8Array(13);
    const ihdrView = new DataView(ihdr.buffer);
    ihdrView.setUint32(0, width);
    ihdrView.setUint32(4, height);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const rowLength = width * 3 + 1;
    const raw = new Uint8Array(rowLength * height);
    for (let y = 0; y < height; y += 1) {
        const offset = y * rowLength;
        for (let x = 0; x < width; x += 1) {
            raw[offset + 1 + x * 3] = rgb[0];
            raw[offset + 2 + x * 3] = rgb[1];
            raw[offset + 3 + x * 3] = rgb[2];
        }
    }
    const chunks = [
        Uint8Array.from(PNG_SIGNATURE),
        pngChunk("IHDR", ihdr),
        pngChunk("IDAT", deflateSync(raw)),
        pngChunk("IEND", new Uint8Array()),
    ];
    const png = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
        png.set(chunk, offset);
        offset += chunk.length;
    }
    return png;
}

function pngDimensions(bytes: Uint8Array) {
    if (bytes.length < 24) throw new Error("PNG too short");
    for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
        if (bytes[index] !== PNG_SIGNATURE[index]) throw new Error("Invalid PNG signature");
    }
    if (String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") throw new Error("Missing IHDR");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
}

function toBlob(bytes: Uint8Array) {
    return new Blob([bytes], { type: "image/png" });
}

function toDataUrl(bytes: Uint8Array) {
    return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
}

function dataUrlBytes(dataUrl: string) {
    const match = /^data:image\/png;base64,(.+)$/.exec(dataUrl);
    if (!match) throw new Error(`Expected PNG data URL, got ${dataUrl.slice(0, 40)}`);
    return new Uint8Array(Buffer.from(match[1], "base64"));
}

type ResizeCall = { width: number; height: number };

function pngDeps(blobs: Map<string, Blob>, resizes: ResizeCall[] = []): ImageRequestNormalizeDeps {
    return {
        async loadBlob(reference) {
            if (reference.storageKey) return blobs.get(reference.storageKey);
            const url = reference.url || reference.dataUrl;
            if (!url) return undefined;
            if (!url.startsWith("data:image/png;base64,")) return undefined;
            return toBlob(dataUrlBytes(url));
        },
        async measure(blob) {
            return pngDimensions(new Uint8Array(await blob.arrayBuffer()));
        },
        async resize(_blob, width, height) {
            resizes.push({ width, height });
            return toBlob(encodePng(width, height, [0, 0, 255]));
        },
        async toDataUrl(blob) {
            return toDataUrl(new Uint8Array(await blob.arrayBuffer()));
        },
    };
}

function storedReference(id: string, storageKey: string): ReferenceImage {
    return { id, name: `${id}.png`, type: "image/png", storageKey };
}

function validFixture(index: number) {
    const sizes: [number, number][] = [[128, 128], [300, 200], [256, 256], [200, 320], [640, 480], [512, 512], [192, 128]];
    const [width, height] = sizes[index % sizes.length];
    return { width, height, bytes: encodePng(width, height, [index * 20, 100, 150]) };
}

function eightReferences() {
    const blobs = new Map<string, Blob>();
    const originals: Uint8Array[] = [];
    const references: ReferenceImage[] = [];
    for (let index = 0; index < 7; index += 1) {
        const fixture = validFixture(index);
        originals.push(fixture.bytes);
        if (index === 0) {
            references.push({ id: `ref-${index}`, name: `ref-${index}.png`, type: "image/png", dataUrl: toDataUrl(fixture.bytes) });
        } else {
            const key = `image:valid-${index}`;
            blobs.set(key, toBlob(fixture.bytes));
            references.push(storedReference(`ref-${index}`, key));
        }
    }
    const small = encodePng(248, 91, [255, 0, 0]);
    originals.push(small);
    blobs.set("image:small-7", toBlob(small));
    references.push(storedReference("ref-7", "image:small-7"));
    return { references, blobs, originals };
}

async function collectImages(value: unknown, output: Uint8Array[]) {
    if (typeof value === "string") {
        if (value.startsWith("data:image/")) output.push(dataUrlBytes(value));
        return;
    }
    if (value instanceof Blob) {
        output.push(new Uint8Array(await value.arrayBuffer()));
        return;
    }
    if (value instanceof FormData) {
        const items = value.getAll("image[]");
        for (const item of items.length ? items : value.getAll("image")) {
            if (item instanceof Blob) output.push(new Uint8Array(await item.arrayBuffer()));
        }
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value) await collectImages(item, output);
        return;
    }
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        const inline = record.inlineData as { mimeType?: string; data?: string } | undefined;
        if (inline && typeof inline.data === "string") {
            output.push(new Uint8Array(Buffer.from(inline.data, "base64")));
            return;
        }
        for (const item of Object.values(record)) await collectImages(item, output);
    }
}

test("image request size rules cover 90/91/127/128 px bounds, orientations, upscaling and downscaling", () => {
    assert.deepEqual(resolveImageRequestSize(90, 90), { action: "resize", width: 128, height: 128 });
    assert.deepEqual(resolveImageRequestSize(248, 91), { action: "resize", width: 349, height: 128 });
    assert.deepEqual(resolveImageRequestSize(91, 248), { action: "resize", width: 128, height: 349 });
    assert.deepEqual(resolveImageRequestSize(90, 200), { action: "resize", width: 128, height: 284 });
    assert.deepEqual(resolveImageRequestSize(200, 90), { action: "resize", width: 284, height: 128 });
    assert.deepEqual(resolveImageRequestSize(91, 91), { action: "resize", width: 128, height: 128 });
    assert.deepEqual(resolveImageRequestSize(127, 127), { action: "resize", width: 128, height: 128 });
    assert.deepEqual(resolveImageRequestSize(127, 200), { action: "resize", width: 128, height: 202 });
    assert.deepEqual(resolveImageRequestSize(200, 127), { action: "resize", width: 202, height: 128 });
    assert.deepEqual(resolveImageRequestSize(128, 128), { action: "keep", width: 128, height: 128 });
    assert.deepEqual(resolveImageRequestSize(128, 8192), { action: "keep", width: 128, height: 8192 });
    assert.deepEqual(resolveImageRequestSize(8192, 128), { action: "keep", width: 8192, height: 128 });
    assert.deepEqual(resolveImageRequestSize(8192, 8192), { action: "keep", width: 8192, height: 8192 });
    assert.deepEqual(resolveImageRequestSize(8200, 130), { action: "resize", width: 8192, height: 130 });
    assert.deepEqual(resolveImageRequestSize(10000, 10000), { action: "resize", width: 8192, height: 8192 });
    assert.deepEqual(resolveImageRequestSize(100, 6400), { action: "resize", width: 128, height: 8192 });
    assert.deepEqual(resolveImageRequestSize(1, 64), { action: "resize", width: 128, height: 8192 });
    assert.deepEqual(resolveImageRequestSize(1, 65), { action: "invalid", width: 1, height: 65 });
    assert.deepEqual(resolveImageRequestSize(248, 3), { action: "invalid", width: 248, height: 3 });
    assert.deepEqual(resolveImageRequestSize(100, 8192), { action: "invalid", width: 100, height: 8192 });
    assert.deepEqual(resolveImageRequestSize(0, 128), { action: "invalid", width: 0, height: 128 });
    assert.deepEqual(resolveImageRequestSize(128.5, 128), { action: "invalid", width: 128.5, height: 128 });

    for (const [width, height] of [[90, 90], [248, 91], [91, 248], [127, 200], [8200, 130], [10000, 10000], [100, 6400]]) {
        const decision = resolveImageRequestSize(width, height);
        assert.equal(decision.action, "resize");
        if (decision.action !== "resize") throw new Error("unreachable");
        assert.ok(decision.width >= IMAGE_REQUEST_MIN_DIMENSION && decision.width <= IMAGE_REQUEST_MAX_DIMENSION);
        assert.ok(decision.height >= IMAGE_REQUEST_MIN_DIMENSION && decision.height <= IMAGE_REQUEST_MAX_DIMENSION);
    }
});

test("normalization scales undersized fixtures to 128 px on the short side and keeps 128 px images untouched", async () => {
    const cases: { width: number; height: number; expected: { width: number; height: number } | null }[] = [
        { width: 90, height: 90, expected: { width: 128, height: 128 } },
        { width: 90, height: 200, expected: { width: 128, height: 284 } },
        { width: 200, height: 91, expected: { width: 281, height: 128 } },
        { width: 248, height: 91, expected: { width: 349, height: 128 } },
        { width: 91, height: 248, expected: { width: 128, height: 349 } },
        { width: 127, height: 127, expected: { width: 128, height: 128 } },
        { width: 127, height: 200, expected: { width: 128, height: 202 } },
        { width: 200, height: 127, expected: { width: 202, height: 128 } },
        { width: 128, height: 128, expected: null },
    ];
    const blobs = new Map<string, Blob>();
    const references = cases.map((item, index) => {
        const key = `image:case-${index}`;
        const bytes = encodePng(item.width, item.height, [index * 25, 60, 200]);
        blobs.set(key, toBlob(bytes));
        return storedReference(`case-${index}`, key);
    });
    const resizes: ResizeCall[] = [];
    const normalized = await normalizeReferenceImages(references, pngDeps(blobs, resizes));
    assert.equal(resizes.length, cases.filter((item) => item.expected).length);
    for (const [index, item] of cases.entries()) {
        const result = normalized[index];
        if (!item.expected) {
            assert.strictEqual(result, references[index]);
            assert.equal(result.storageKey, `image:case-${index}`);
            continue;
        }
        assert.equal(result.storageKey, undefined);
        assert.equal(result.url, result.dataUrl);
        assert.deepEqual(pngDimensions(dataUrlBytes(result.url!)), item.expected);
    }
});

test("248x91 image[7] is normalized while seven valid images stay byte-identical through the OpenAI multipart payload", async () => {
    const { references, blobs, originals } = eightReferences();
    const resizes: ResizeCall[] = [];
    const normalized = await normalizeReferenceImages(references, pngDeps(blobs, resizes));
    assert.equal(resizes.length, 1);
    assert.deepEqual(resizes[0], { width: 349, height: 128 });
    for (let index = 0; index < 7; index += 1) assert.strictEqual(normalized[index], references[index]);
    assert.equal(normalized[7].storageKey, undefined);
    assert.deepEqual(pngDimensions(dataUrlBytes(normalized[7].url!)), { width: 349, height: 128 });

    const sources = await Promise.all(normalized.map(async (reference) => {
        if (reference.storageKey) {
            const bytes = new Uint8Array(await blobs.get(reference.storageKey)!.arrayBuffer());
            return toDataUrl(bytes);
        }
        return reference.url || reference.dataUrl!;
    }));
    const script = builtinCallScripts.find((item) => item.id === "openai-image");
    assert.ok(script);
    const calls: unknown[] = [];
    const main = new Function(script.source + "\nreturn main;")() as (params: Record<string, unknown>) => Promise<unknown>;
    await main({
        model: "gpt-image-1",
        prompt: "edit image 8",
        images: sources,
        apiKey: "test-key",
        options: { size: "1024x1024", count: 1 },
        utils: {
            http: { url: (path: string) => `https://provider.example/v1${path}` },
            toBlob: async (source: string) => toBlob(dataUrlBytes(source)),
            request: async (config: { data: unknown }) => {
                calls.push(config.data);
                return { data: [{ b64_json: "AA==" }] };
            },
        },
    });
    const images: Uint8Array[] = [];
    await collectImages(calls, images);
    assert.equal(images.length, 8);
    for (const [index, bytes] of images.entries()) {
        const dimensions = pngDimensions(bytes);
        assert.ok(dimensions.width >= IMAGE_REQUEST_MIN_DIMENSION && dimensions.width <= IMAGE_REQUEST_MAX_DIMENSION);
        assert.ok(dimensions.height >= IMAGE_REQUEST_MIN_DIMENSION && dimensions.height <= IMAGE_REQUEST_MAX_DIMENSION);
        if (index === 7) assert.deepEqual(dimensions, { width: 349, height: 128 });
        else assert.deepEqual(Buffer.from(bytes), Buffer.from(originals[index]));
    }
});

const expectedImageScriptIds = ["openai-image", "openai-chat-image", "openai-responses-image", "gemini-image", "agnes-image", "grok-image"];

function scriptResponseFor(id: string) {
    switch (id) {
        case "openai-image": return { data: [{ b64_json: "AA==" }] };
        case "openai-chat-image": return { choices: [{ finish_reason: "stop", message: { content: "Done", images: [{ type: "image_url", image_url: { url: "https://cdn.example/out.png" } }] } }] };
        case "openai-responses-image": return { status: "completed", output: [{ type: "image_generation_call", status: "completed", result: "AA==" }] };
        case "gemini-image": return { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "AA==" } }] } }] };
        case "agnes-image": return { data: [{ url: "https://cdn.example/out.png" }] };
        case "grok-image": return { data: [{ url: "https://cdn.example/out.png" }] };
        default: throw new Error(`unexpected image script: ${id}`);
    }
}

type ScriptSourceHost = {
    toBlob: (source: string) => Promise<Blob>;
    toDataUrl: (source: string) => Promise<string>;
};

async function runImageScript(id: string, sources: string[], host: ScriptSourceHost) {
    const script = builtinCallScripts.find((item) => item.id === id);
    assert.ok(script, `missing built-in image script ${id}`);
    const calls: unknown[] = [];
    const main = new Function(script.source + "\nreturn main;")() as (params: Record<string, unknown>) => Promise<unknown>;
    await main({
        model: id === "openai-image" ? "gpt-image-1" : "test-model",
        baseUrl: "https://provider.example/v1",
        prompt: "Test prompt",
        images: sources,
        apiKey: "test-key",
        options: { size: "1024x1024", ratio: "1:1", resolution: "1K", quality: "high", count: 1 },
        utils: {
            http: {
                url: (path: string) => `https://provider.example/v1${path}`,
                post: async (path: string, body: unknown) => {
                    calls.push({ path, body });
                    return scriptResponseFor(id);
                },
            },
            request: async (config: { url: string; data?: unknown }) => {
                calls.push({ url: config.url, data: config.data });
                return scriptResponseFor(id);
            },
            toBlob: async (source: string | Blob) => source instanceof Blob ? source : host.toBlob(source),
            toDataUrl: async (source: string | Blob) => source instanceof Blob ? toDataUrl(new Uint8Array(await source.arrayBuffer())) : host.toDataUrl(source),
            markdownImages: async () => [],
        },
    });
    const images: Uint8Array[] = [];
    await collectImages(calls, images);
    return images;
}

function assertNormalizedPayload(images: Uint8Array[], originals: Uint8Array[], label: string) {
    assert.equal(images.length, 8, `${label} should send 8 reference images`);
    for (const [index, bytes] of images.entries()) {
        const dimensions = pngDimensions(bytes);
        assert.ok(dimensions.width >= IMAGE_REQUEST_MIN_DIMENSION && dimensions.width <= IMAGE_REQUEST_MAX_DIMENSION, `${label}[${index}] width`);
        assert.ok(dimensions.height >= IMAGE_REQUEST_MIN_DIMENSION && dimensions.height <= IMAGE_REQUEST_MAX_DIMENSION, `${label}[${index}] height`);
        if (index === 7) assert.deepEqual(dimensions, { width: 349, height: 128 }, `${label} image[7]`);
        else assert.deepEqual(Buffer.from(bytes), Buffer.from(originals[index]), `${label} image[${index}] stays byte-identical`);
    }
}

test("every built-in image call script receives the normalized images as browser data URLs", async () => {
    const scripts = builtinCallScripts.filter((item) => item.capability === "image");
    assert.deepEqual(scripts.map((item) => item.id).sort(), [...expectedImageScriptIds].sort());
    const { references, blobs, originals } = eightReferences();
    const normalized = await normalizeReferenceImages(references, pngDeps(blobs));
    const sources = await Promise.all(normalized.map(async (reference) => {
        if (reference.storageKey) return toDataUrl(new Uint8Array(await blobs.get(reference.storageKey)!.arrayBuffer()));
        return reference.url || reference.dataUrl!;
    }));
    const browserHost: ScriptSourceHost = {
        toBlob: async (source) => toBlob(dataUrlBytes(source)),
        toDataUrl: async (source) => source.startsWith("data:") ? source : toDataUrl(dataUrlBytes(source)),
    };
    for (const id of expectedImageScriptIds) {
        const images = await runImageScript(id, sources, browserHost);
        assertNormalizedPayload(images, originals, id);
    }
});

test("local-mode asset:// reference sources are converted to image data by every built-in image script", async () => {
    const { references, blobs, originals } = eightReferences();
    const normalized = await normalizeReferenceImages(references, pngDeps(blobs));
    const assets = new Map<string, Uint8Array>();
    const sources = await Promise.all(normalized.map(async (reference, index) => {
        const bytes = reference.storageKey
            ? new Uint8Array(await blobs.get(reference.storageKey)!.arrayBuffer())
            : dataUrlBytes(reference.url || reference.dataUrl!);
        const source = `asset://images/ref-${index}`;
        assets.set(source, bytes);
        return source;
    }));
    const assetHost: ScriptSourceHost = {
        toBlob: async (source) => {
            const bytes = assets.get(source);
            if (!bytes) throw new Error(`unexpected asset source: ${source}`);
            return toBlob(bytes);
        },
        toDataUrl: async (source) => {
            if (source.startsWith("data:")) return source;
            const bytes = assets.get(source);
            if (!bytes) throw new Error(`unexpected asset source: ${source}`);
            return toDataUrl(bytes);
        },
    };
    for (const id of expectedImageScriptIds) {
        const images = await runImageScript(id, sources, assetHost);
        assertNormalizedPayload(images, originals, `${id} (asset://)`);
    }
});

test("references without a local source stay unchanged so remote links and missing references keep existing behavior", async () => {
    const remote: ReferenceImage = { id: "remote", name: "remote.png", type: "image/png", url: "https://cdn.example/remote.png" };
    const missing: ReferenceImage = { id: "missing", name: "missing.png", type: "image/png" };
    const deps = { ...pngDeps(new Map()), loadBlob: async () => undefined };
    const result = await normalizeReferenceImages([remote, missing], deps);
    assert.strictEqual(result[0], remote);
    assert.strictEqual(result[1], missing);
});

test("unreadable references fail before any resize or provider request with an actionable error", async () => {
    const resizeCalls: ResizeCall[] = [];
    const deps = pngDeps(new Map(), resizeCalls);
    const corrupt: ReferenceImage = { id: "bad", name: "bad.png", type: "image/png", dataUrl: "data:image/png;base64,AAAA" };
    await assert.rejects(
        normalizeReferenceImages([corrupt], { ...deps, loadBlob: async () => toBlob(new Uint8Array([1, 2, 3])) }),
        (error: unknown) => {
            assert.ok(error instanceof ModelExecutionError);
            assert.equal(error.code, "MODEL_IMAGE_UNREADABLE");
            assert.match(error.message, /Reference image 1 \(image\[0\]\)/);
            assert.match(error.message, /128-8192 px/);
            assert.match(error.message, /Resize or replace/);
            return true;
        },
    );
    await assert.rejects(
        normalizeReferenceImages([corrupt], { ...deps, loadBlob: async () => { throw new Error("read failed"); } }),
        (error: unknown) => error instanceof ModelExecutionError && error.code === "MODEL_IMAGE_UNREADABLE",
    );
    assert.equal(resizeCalls.length, 0);

    const abortError = new DOMException("Aborted", "AbortError");
    await assert.rejects(
        normalizeReferenceImages([corrupt], { ...deps, loadBlob: async () => { throw abortError; } }),
        (error: unknown) => error === abortError,
    );
    const controller = new AbortController();
    controller.abort(abortError);
    await assert.rejects(
        normalizeReferenceImages([corrupt], deps, { signal: controller.signal }),
        (error: unknown) => error === abortError,
    );
});

test("extreme aspect ratios reject image[7] with actual dimensions and the allowed range", async () => {
    for (const [width, height] of [[248, 3], [100, 8192]] as const) {
        const blobs = new Map<string, Blob>();
        const references: ReferenceImage[] = [];
        for (let index = 0; index < 7; index += 1) {
            const fixture = validFixture(index);
            const key = `image:ok-${index}`;
            blobs.set(key, toBlob(fixture.bytes));
            references.push(storedReference(`ok-${index}`, key));
        }
        blobs.set("image:extreme", toBlob(encodePng(width, height)));
        references.push(storedReference("extreme", "image:extreme"));
        const resizes: ResizeCall[] = [];
        await assert.rejects(
            normalizeReferenceImages(references, pngDeps(blobs, resizes)),
            (error: unknown) => {
                assert.ok(error instanceof ModelExecutionError);
                assert.equal(error.code, "MODEL_IMAGE_SIZE_INVALID");
                assert.ok(error.message.includes(`Reference image 8 (image[7]) is ${width}x${height} px`));
                assert.match(error.message, /128-8192 px/);
                assert.match(error.message, /Resize or replace/);
                return true;
            },
        );
        assert.equal(resizes.length, 0);
    }
});
