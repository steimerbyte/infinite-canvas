import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { detectUpscale, mountUpscale, UpscaleError, UpscaleService } from "./upscale.js";
import { createCanvasHttpApp } from "./http.js";
import { CanvasSession } from "../canvas/session.js";
import { ModelTasks } from "../models/tasks.js";
import { FsStorage } from "../storage/fs-storage.js";

const STUB_SOURCE = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const dir = __dirname;
const scenario = JSON.parse(fs.readFileSync(path.join(dir, "scenario.json"), "utf8"));
const argv = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "args.log"), JSON.stringify(argv) + "\\n");
fs.writeFileSync(path.join(dir, "pid.txt"), String(process.pid));
fs.writeFileSync(path.join(dir, "started.txt"), "");
const option = (name) => { const index = argv.indexOf(name); return index >= 0 ? argv[index + 1] : undefined; };
function crc32(buffer) {
  let crc = ~0;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
function makePng(width, height) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((width + 1) * height);
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function makeWebp(width, height) {
  const bits = ((width - 1) | ((height - 1) << 14)) >>> 0;
  const payload = Buffer.alloc(5);
  payload[0] = 0x2f;
  payload.writeUInt32LE(bits, 1);
  const vp8l = Buffer.concat([Buffer.from("VP8L"), Buffer.alloc(4), payload]);
  vp8l.writeUInt32LE(5, 4);
  const pad = Buffer.concat([Buffer.from("JUNK"), Buffer.alloc(4), Buffer.alloc(60)]);
  pad.writeUInt32LE(60, 4);
  const body = Buffer.concat([Buffer.from("WEBP"), vp8l, pad]);
  const header = Buffer.alloc(8);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}
function writeOutput() {
  const input = option("-i");
  const output = option("-o");
  const format = option("-f") || "png";
  const source = fs.readFileSync(input);
  const scale = Number(option("-s") || 4);
  let width = source.readUInt32BE(16) * scale;
  const height = source.readUInt32BE(20) * scale;
  if (scenario.mode === "wrong-size") width += 1;
  fs.writeFileSync(output, format === "webp" ? makeWebp(width, height) : makePng(width, height));
}
function finish() {
  if (scenario.stderr) process.stderr.write(scenario.stderr);
  if (scenario.mode === "vulkan") {
    process.stderr.write("vkCreateInstance failed -9\\nError: Invalid GPU Device\\n");
    process.exit(255);
  }
  if (scenario.mode === "missing-model") {
    process.stderr.write("find_blob_index_by_name output failed\\n");
    writeOutput();
    process.exit(0);
  }
  if (scenario.mode === "stderr-error") {
    process.stderr.write("Error: something failed\\n");
    writeOutput();
    process.exit(0);
  }
  if (scenario.mode === "fail-exit") process.exit(1);
  if (scenario.mode !== "no-output") writeOutput();
  process.exit(0);
}
if (scenario.delayMs) setTimeout(finish, scenario.delayMs);
else finish();
`;

type Fixture = {
    root: string;
    bin: string;
    modelsDir: string;
    argsLog: string;
    pidFile: string;
    startedFile: string;
    setScenario: (scenario: { mode: string; delayMs?: number; stderr?: string }) => Promise<void>;
    resetStub: () => Promise<void>;
    cleanup: () => Promise<void>;
};

function crc32(buffer: Buffer) {
    let crc = ~0;
    for (let index = 0; index < buffer.length; index += 1) {
        crc ^= buffer[index];
        for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return ~crc >>> 0;
}

function makeInputPng(width: number, height: number) {
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;
    ihdr[9] = 0;
    const body = Buffer.concat([Buffer.from("IHDR"), ihdr]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(13);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    const idat = Buffer.alloc(12);
    idat.writeUInt32BE(0, 0);
    idat.write("IDAT", 4, "ascii");
    const iend = Buffer.alloc(12);
    iend.write("IEND", 4, "ascii");
    iend.writeUInt32BE(crc32(Buffer.from("IEND")), 8);
    return Buffer.concat([signature, length, body, crc, idat, iend]);
}

async function createFixture(): Promise<Fixture> {
    const root = await mkdtemp(path.join(os.tmpdir(), "upsc-test-"));
    const binDir = path.join(root, "bin");
    const bin = path.join(binDir, "upscayl-stub");
    const modelsDir = path.join(root, "models");
    await mkdir(binDir, { recursive: true });
    await mkdir(modelsDir, { recursive: true });
    await writeFile(bin, `#!${process.execPath}\n${STUB_SOURCE.slice(STUB_SOURCE.indexOf("\n") + 1)}`);
    await chmod(bin, 0o755);
    await writeFile(path.join(modelsDir, "model-4x.param"), "param-data");
    await writeFile(path.join(modelsDir, "model-4x.bin"), "model-weights");
    await writeFile(path.join(modelsDir, "broken.param"), "param-only");
    await writeFile(path.join(modelsDir, "empty.param"), "");
    await writeFile(path.join(modelsDir, "empty.bin"), "weights");
    const argsLog = path.join(binDir, "args.log");
    const pidFile = path.join(binDir, "pid.txt");
    const startedFile = path.join(binDir, "started.txt");
    return {
        root, bin, modelsDir, argsLog, pidFile, startedFile,
        setScenario: (scenario) => writeFile(path.join(binDir, "scenario.json"), JSON.stringify(scenario)),
        resetStub: async () => {
            for (const file of [argsLog, pidFile, startedFile]) await rm(file, { force: true });
        },
        cleanup: () => rm(root, { recursive: true, force: true }),
    };
}

async function tempResidue() {
    return (await readdir(os.tmpdir())).filter((name) => name.startsWith("ic-upscale-"));
}

async function waitFor(check: () => Promise<boolean>, timeoutMs = 2000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await check()) return true;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return false;
}

function pidAlive(pid: number) {
    try { process.kill(pid, 0); return true; }
    catch { return false; }
}

async function startRouteApp(service: UpscaleService) {
    const app = express();
    mountUpscale(app, service);
    const server: Server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as { port: number };
    return {
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
    };
}

async function postUpscale(url: string, query: string, body: Buffer | string, contentType = "image/png", signal?: AbortSignal) {
    return fetch(`${url}/api/tools/upscale?${query}`, { method: "POST", headers: { "content-type": contentType }, body: body as BodyInit, signal });
}

test("engine detection honors env overrides, normalizes home paths and reports missing binaries", async () => {
    const fixture = await createFixture();
    try {
        const models = await detectUpscale({ binaryPath: path.join(fixture.root, "missing-bin"), modelsDir: fixture.modelsDir, home: fixture.root });
        assert.equal(models.status.engine.available, false);
        assert.equal(models.status.engine.binary, null);
        assert.equal(models.status.engine.reason, "UPSCALE_ENGINE_MISSING");
        assert.deepEqual(models.status.engine.models.map((model) => model.id), ["model-4x"]);

        const homeBinaryDir = path.join(fixture.root, ".local", "bin");
        await mkdir(homeBinaryDir, { recursive: true });
        await writeFile(path.join(homeBinaryDir, "upscayl-bin"), fixture.bin);
        await chmod(path.join(homeBinaryDir, "upscayl-bin"), 0o755);
        const env = { INFINITE_CANVAS_UPSCAYL_BIN: fixture.bin, INFINITE_CANVAS_UPSCAYL_MODELS: fixture.modelsDir };
        const detected = await detectUpscale({ env, home: fixture.root });
        assert.equal(detected.status.engine.available, true);
        assert.equal(detected.binary, fixture.bin);
        assert.equal(detected.status.engine.binary, path.join("~", "bin", "upscayl-stub"));
        assert.equal(detected.status.engine.reason, undefined);
        assert.deepEqual(detected.status.engine.models, [{ id: "model-4x", label: "Model 4x" }]);
        assert.equal(detected.status.limits.maxInputBytes, 25 * 1024 * 1024);
        assert.deepEqual(detected.status.limits.scales, [2, 4]);
        assert.deepEqual(detected.status.limits.formats, ["png", "webp"]);
    } finally {
        await fixture.cleanup();
    }
});

test("model allowlist rejects missing and invalid model names without spawning", async () => {
    const fixture = await createFixture();
    try {
        await fixture.setScenario({ mode: "success" });
        const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir });
        const png = makeInputPng(4, 3);
        await assert.rejects(
            service.run(png, { inputFormat: "png", outputFormat: "png", model: "missing-4x", scale: 2, signal: new AbortController().signal }),
            (error: unknown) => error instanceof UpscaleError && error.code === "MODEL_MISSING",
        );
        await assert.rejects(
            service.run(png, { inputFormat: "png", outputFormat: "png", model: "../model-4x", scale: 2, signal: new AbortController().signal }),
            (error: unknown) => error instanceof UpscaleError && error.code === "MODEL_MISSING",
        );
        await assert.rejects(readFile(fixture.argsLog), (error: NodeJS.ErrnoException) => error.code === "ENOENT");
    } finally {
        await fixture.cleanup();
    }
});

test("HTTP route validates query parameters and content type", async () => {
    const fixture = await createFixture();
    const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir });
    const app = await startRouteApp(service);
    try {
        await fixture.setScenario({ mode: "success" });
        const png = makeInputPng(4, 3);
        const wrongType = await postUpscale(app.url, "model=model-4x&scale=2&format=png", png, "text/plain");
        assert.equal(wrongType.status, 415);
        assert.equal((await wrongType.json() as { code: string }).code, "UNSUPPORTED_FORMAT");

        const mismatch = await postUpscale(app.url, "model=model-4x&scale=2&format=png", Buffer.from("not an image"));
        assert.equal(mismatch.status, 415);
        assert.equal((await mismatch.json() as { code: string }).code, "UNSUPPORTED_FORMAT");

        const badScale = await postUpscale(app.url, "model=model-4x&scale=3&format=png", png);
        assert.equal(badScale.status, 400);
        assert.equal((await badScale.json() as { code: string }).code, "FAILED");

        const badFormat = await postUpscale(app.url, "model=model-4x&scale=2&format=gif", png);
        assert.equal(badFormat.status, 400);
        assert.equal((await badFormat.json() as { code: string }).code, "UNSUPPORTED_FORMAT");

        const badModel = await postUpscale(app.url, "model=../evil&scale=2&format=png", png);
        assert.equal(badModel.status, 400);
        assert.equal((await badModel.json() as { code: string }).code, "MODEL_MISSING");

        const tooLargeEdge = await postUpscale(app.url, "model=model-4x&scale=2&format=png", makeInputPng(8200, 1));
        assert.equal(tooLargeEdge.status, 413);
        assert.equal((await tooLargeEdge.json() as { code: string }).code, "TOO_LARGE");

        const tooLargeOutput = await postUpscale(app.url, "model=model-4x&scale=4&format=png", makeInputPng(1600, 1600));
        assert.equal(tooLargeOutput.status, 413);
        assert.equal((await tooLargeOutput.json() as { code: string }).code, "TOO_LARGE");

        const missingEngine = await startRouteApp(new UpscaleService({ binaryPath: path.join(fixture.root, "missing"), modelsDir: fixture.modelsDir }));
        try {
            const response = await postUpscale(missingEngine.url, "model=model-4x&scale=2&format=png", png);
            assert.equal(response.status, 503);
            assert.equal((await response.json() as { code: string }).code, "UPSCALE_ENGINE_MISSING");
        } finally {
            await missingEngine.close();
        }
        await assert.rejects(readFile(fixture.argsLog), (error: NodeJS.ErrnoException) => error.code === "ENOENT");
    } finally {
        await app.close();
        await fixture.cleanup();
    }
});

test("PNG upscale succeeds with expected args, headers, dimensions and temp cleanup", async () => {
    const fixture = await createFixture();
    const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir });
    const app = await startRouteApp(service);
    try {
        await fixture.setScenario({ mode: "success" });
        const before = await tempResidue();
        const response = await postUpscale(app.url, "model=model-4x&scale=2&format=png", makeInputPng(4, 3));
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("content-type"), "image/png");
        assert.equal(response.headers.get("x-upscale-engine"), "upscayl-ncnn");
        assert.equal(response.headers.get("x-upscale-model"), "model-4x");
        assert.equal(response.headers.get("x-upscale-width"), "8");
        assert.equal(response.headers.get("x-upscale-height"), "6");
        assert.ok(Number(response.headers.get("x-upscale-duration-ms")) >= 0);
        const output = Buffer.from(await response.arrayBuffer());
        assert.equal(output.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
        assert.equal(output.readUInt32BE(16), 8);
        assert.equal(output.readUInt32BE(20), 6);

        const recorded = JSON.parse((await readFile(fixture.argsLog, "utf8")).trim()) as string[];
        assert.equal(recorded[recorded.indexOf("-s") + 1], "2");
        assert.equal(recorded[recorded.indexOf("-m") + 1], fixture.modelsDir);
        assert.equal(recorded[recorded.indexOf("-n") + 1], "model-4x");
        assert.equal(recorded[recorded.indexOf("-f") + 1], "png");
        const inputPath = recorded[recorded.indexOf("-i") + 1];
        const outputPath = recorded[recorded.indexOf("-o") + 1];
        assert.equal(path.basename(path.dirname(inputPath)), path.basename(path.dirname(outputPath)));
        assert.ok(path.basename(path.dirname(inputPath)).startsWith("ic-upscale-"));
        await assert.rejects(readFile(inputPath), (error: NodeJS.ErrnoException) => error.code === "ENOENT");
        assert.deepEqual(await tempResidue(), before);
    } finally {
        await app.close();
        await fixture.cleanup();
    }
});

test("WebP upscale succeeds and validates output format", async () => {
    const fixture = await createFixture();
    const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir });
    const app = await startRouteApp(service);
    try {
        await fixture.setScenario({ mode: "success" });
        const response = await postUpscale(app.url, "model=model-4x&scale=4&format=webp", makeInputPng(4, 3));
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("content-type"), "image/webp");
        assert.equal(response.headers.get("x-upscale-width"), "16");
        assert.equal(response.headers.get("x-upscale-height"), "12");
        const output = Buffer.from(await response.arrayBuffer());
        assert.equal(output.toString("ascii", 0, 4), "RIFF");
        assert.equal(output.toString("ascii", 8, 12), "WEBP");
        const recorded = JSON.parse((await readFile(fixture.argsLog, "utf8")).trim()) as string[];
        assert.equal(recorded[recorded.indexOf("-f") + 1], "webp");
        assert.ok(recorded[recorded.indexOf("-o") + 1].endsWith("output.webp"));
    } finally {
        await app.close();
        await fixture.cleanup();
    }
});

test("invalid Upscayl outcomes map to FAILED, VULKAN_UNAVAILABLE and MODEL_MISSING", async () => {
    const fixture = await createFixture();
    const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir });
    const app = await startRouteApp(service);
    try {
        const cases: { scenario: { mode: string; stderr?: string }; status: number; code: string }[] = [
            { scenario: { mode: "no-output" }, status: 500, code: "FAILED" },
            { scenario: { mode: "vulkan" }, status: 503, code: "VULKAN_UNAVAILABLE" },
            { scenario: { mode: "missing-model" }, status: 422, code: "MODEL_MISSING" },
            { scenario: { mode: "stderr-error" }, status: 500, code: "FAILED" },
            { scenario: { mode: "wrong-size" }, status: 500, code: "FAILED" },
            { scenario: { mode: "fail-exit" }, status: 500, code: "FAILED" },
        ];
        const png = makeInputPng(4, 3);
        for (const item of cases) {
            await fixture.resetStub();
            await fixture.setScenario(item.scenario);
            const response = await postUpscale(app.url, "model=model-4x&scale=2&format=png", png);
            assert.equal(response.status, item.status, item.scenario.mode);
            const body = await response.json() as { code: string; message: string };
            assert.equal(body.code, item.code, item.scenario.mode);
            assert.ok(body.message.length > 0);
        }
        assert.deepEqual(await tempResidue(), []);
    } finally {
        await app.close();
        await fixture.cleanup();
    }
});

test("timeout kills the child process and returns TIMEOUT", async () => {
    const fixture = await createFixture();
    const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir, timeoutMs: 150 });
    const app = await startRouteApp(service);
    try {
        await fixture.setScenario({ mode: "sleep", delayMs: 5000 });
        const started = Date.now();
        const response = await postUpscale(app.url, "model=model-4x&scale=2&format=png", makeInputPng(4, 3));
        assert.equal(response.status, 408);
        assert.equal((await response.json() as { code: string }).code, "TIMEOUT");
        assert.ok(Date.now() - started < 2000);
        const pid = Number(await readFile(fixture.pidFile, "utf8"));
        assert.equal(await waitFor(async () => !pidAlive(pid)), true);
        assert.deepEqual(await tempResidue(), []);
    } finally {
        await app.close();
        await fixture.cleanup();
    }
});

test("one job at a time returns BUSY and releases the slot afterwards", async () => {
    const fixture = await createFixture();
    const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir });
    const app = await startRouteApp(service);
    try {
        await fixture.setScenario({ mode: "sleep", delayMs: 250 });
        const png = makeInputPng(4, 3);
        const first = postUpscale(app.url, "model=model-4x&scale=2&format=png", png);
        assert.equal(await waitFor(async () => {
            try { await readFile(fixture.startedFile); return true; } catch { return false; }
        }), true);
        const second = await postUpscale(app.url, "model=model-4x&scale=2&format=png", png);
        assert.equal(second.status, 503);
        assert.equal((await second.json() as { code: string }).code, "BUSY");
        assert.equal((await first).status, 200);
        const third = await postUpscale(app.url, "model=model-4x&scale=2&format=png", png);
        assert.equal(third.status, 200);
    } finally {
        await app.close();
        await fixture.cleanup();
    }
});

test("aborting the request kills the child, cleans temp files and frees the slot", async () => {
    const fixture = await createFixture();
    const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir });
    const app = await startRouteApp(service);
    try {
        await fixture.setScenario({ mode: "sleep", delayMs: 5000 });
        const png = makeInputPng(4, 3);
        const controller = new AbortController();
        const pending = postUpscale(app.url, "model=model-4x&scale=2&format=png", png, "image/png", controller.signal);
        assert.equal(await waitFor(async () => {
            try { await readFile(fixture.startedFile); return true; } catch { return false; }
        }), true);
        const pid = Number(await readFile(fixture.pidFile, "utf8"));
        controller.abort();
        await assert.rejects(pending);
        assert.equal(await waitFor(async () => !pidAlive(pid)), true);
        assert.equal(await waitFor(async () => (await tempResidue()).length === 0), true);

        await fixture.resetStub();
        await fixture.setScenario({ mode: "success" });
        assert.equal((await postUpscale(app.url, "model=model-4x&scale=2&format=png", png)).status, 200);
    } finally {
        await app.close();
        await fixture.cleanup();
    }
});

test("canvas HTTP app mounts the upscale routes behind the same-origin check", async () => {
    const fixture = await createFixture();
    const storage = await FsStorage.open(path.join(fixture.root, "data"));
    const tasks = new ModelTasks(storage);
    await tasks.ready;
    const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir });
    const app = createCanvasHttpApp({ url: "http://127.0.0.1" }, new CanvasSession(), { storage, tasks, upscale: service });
    const server: Server = createServer(app);
    try {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const { port } = server.address() as { port: number };
        const base = `http://127.0.0.1:${port}`;
        await fixture.setScenario({ mode: "success" });
        const status = await fetch(`${base}/api/tools/upscale/status`);
        assert.equal(status.status, 200);
        assert.equal((await status.json() as { engine: { available: boolean } }).engine.available, true);

        const foreign = await fetch(`${base}/api/tools/upscale?model=model-4x&scale=2&format=png`, {
            method: "POST",
            headers: { "content-type": "image/png", origin: "http://evil.example" },
            body: makeInputPng(4, 3) as BodyInit,
        });
        assert.equal(foreign.status, 403);

        const own = await fetch(`${base}/api/tools/upscale?model=model-4x&scale=2&format=png`, {
            method: "POST",
            headers: { "content-type": "image/png" },
            body: makeInputPng(4, 3) as BodyInit,
        });
        assert.equal(own.status, 200);
        assert.equal(own.headers.get("x-upscale-engine"), "upscayl-ncnn");
        assert.equal(own.headers.get("cache-control"), "no-store");
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await service.close();
        await tasks.close();
        await storage.close();
        await fixture.cleanup();
    }
});

test("status endpoint reports engine and limits, and service close kills active jobs", async () => {
    const fixture = await createFixture();
    const service = new UpscaleService({ binaryPath: fixture.bin, modelsDir: fixture.modelsDir });
    const app = await startRouteApp(service);
    try {
        const statusResponse = await fetch(`${app.url}/api/tools/upscale/status`);
        assert.equal(statusResponse.status, 200);
        const status = await statusResponse.json() as { engine: { available: boolean; models: { id: string }[]; binary: string | null }; limits: { scales: number[]; formats: string[]; timeoutMs: number } };
        assert.equal(status.engine.available, true);
        assert.deepEqual(status.engine.models.map((model) => model.id), ["model-4x"]);
        assert.equal(status.engine.binary, fixture.bin);
        assert.deepEqual(status.limits.scales, [2, 4]);
        assert.deepEqual(status.limits.formats, ["png", "webp"]);
        assert.equal(status.limits.timeoutMs, 120_000);

        await fixture.setScenario({ mode: "sleep", delayMs: 5000 });
        const running = service.run(makeInputPng(4, 3), { inputFormat: "png", outputFormat: "png", model: "model-4x", scale: 2, signal: new AbortController().signal });
        assert.equal(await waitFor(async () => {
            try { await readFile(fixture.startedFile); return true; } catch { return false; }
        }), true);
        const pid = Number(await readFile(fixture.pidFile, "utf8"));
        await service.close();
        await assert.rejects(running, (error: unknown) => error instanceof UpscaleError);
        assert.equal(await waitFor(async () => !pidAlive(pid)), true);
        assert.equal(await waitFor(async () => (await tempResidue()).length === 0), true);
    } finally {
        await app.close();
        await fixture.cleanup();
    }
});
