import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { createServer, request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { once } from "node:events";
import { mkdir, mkdtemp, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { FsStorage } from "../storage/fs-storage.js";
import { Readable } from "node:stream";
import { mountStorage } from "./storage.js";

const content = Buffer.from("0123456789abcdefghij");
const mimes: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    avif: "image/avif",
    svg: "image/svg+xml",
    other: "application/pdf",
};

function request(port: number, method: string, url: string, headers: Record<string, string> = {}) {
    const { promise, resolve, reject } = Promise.withResolvers<{ status: number; headers: IncomingHttpHeaders; body: Buffer }>();
    const req = httpRequest({ host: "127.0.0.1", port, method, path: url, headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
    return promise;
}

test("asset delivery headers, conditional, ranges, disposition and caching", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "canvas-asset-"));
    const file = path.join(dir, "asset.bin");
    await writeFile(file, content);
    const info = await stat(file);
    const etag = `"${info.size.toString(16)}-${Math.trunc(info.mtimeMs).toString(16)}"`;
    const lastModified = new Date(Math.trunc(info.mtimeMs)).toUTCString();
    const storage = {
        openAsset: async (_collection: string, key: string) => {
            if (key === "missing") return null;
            return { handle: await open(file, "r"), mime: mimes[key] ?? "application/octet-stream" };
        },
    } as unknown as FsStorage;
    const app = express();
    mountStorage(app, storage);
    const server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    try {
        const full = await request(port, "GET", "/api/assets/previews/png");
        assert.equal(full.status, 200);
        assert.equal(full.headers["content-type"], "image/png");
        assert.equal(full.headers["cache-control"], "private, max-age=31536000, immutable");
        assert.equal(full.headers.etag, etag);
        assert.equal(full.headers["last-modified"], lastModified);
        assert.equal(full.headers["accept-ranges"], "bytes");
        assert.equal(full.headers["x-content-type-options"], "nosniff");
        assert.equal(full.headers["content-disposition"], undefined);
        assert.equal(full.headers["content-length"], String(content.length));
        assert.deepEqual(full.body, content);

        const head = await request(port, "HEAD", "/api/assets/media/webp", { range: "bytes=0-1" });
        assert.equal(head.status, 200);
        assert.equal(head.headers["content-length"], String(content.length));
        assert.equal(head.headers.etag, etag);
        assert.equal(head.body.length, 0);

        for (const match of [etag, `W/${etag}`, `"other", ${etag}`, "*"]) {
            const cached = await request(port, "GET", "/api/assets/previews/png", { "if-none-match": match });
            assert.equal(cached.status, 304, match);
            assert.equal(cached.body.length, 0);
            assert.equal(cached.headers["content-length"], undefined);
            assert.equal(cached.headers.etag, etag);
            assert.equal(cached.headers["cache-control"], "private, max-age=31536000, immutable");
            assert.equal(cached.headers["content-type"], "image/png");
        }
        const stale = await request(port, "GET", "/api/assets/previews/png", { "if-none-match": '"stale"' });
        assert.equal(stale.status, 200);
        assert.deepEqual(stale.body, content);

        const partial = await request(port, "GET", "/api/assets/previews/png", { range: "bytes=0-3" });
        assert.equal(partial.status, 206);
        assert.equal(partial.headers["content-range"], `bytes 0-3/${content.length}`);
        assert.equal(partial.headers["content-length"], "4");
        assert.equal(partial.headers["accept-ranges"], "bytes");
        assert.equal(partial.headers.etag, etag);
        assert.deepEqual(partial.body, Buffer.from("0123"));

        const openEnded = await request(port, "GET", "/api/assets/previews/png", { range: "bytes=5-" });
        assert.equal(openEnded.status, 206);
        assert.equal(openEnded.headers["content-range"], `bytes 5-${content.length - 1}/${content.length}`);
        assert.deepEqual(openEnded.body, content.subarray(5));

        const suffix = await request(port, "GET", "/api/assets/previews/png", { range: "bytes=-4" });
        assert.equal(suffix.status, 206);
        assert.equal(suffix.headers["content-range"], `bytes ${content.length - 4}-${content.length - 1}/${content.length}`);
        assert.equal(suffix.headers["content-length"], "4");
        assert.deepEqual(suffix.body, Buffer.from("ghij"));

        for (const range of [`bytes=0-${content.length}`, "bytes=4-2", "bytes=0-1,4-5", "bytes=abc", `bytes=${content.length}-`, "bytes=-0", "bytes=0-0,2-2"]) {
            const rejected = await request(port, "GET", "/api/assets/previews/png", { range });
            assert.equal(rejected.status, 416, range);
            assert.equal(rejected.headers["content-range"], `bytes */${content.length}`);
            assert.equal(rejected.body.length, 0);
        }

        const svg = await request(port, "GET", "/api/assets/images/svg");
        assert.equal(svg.status, 200);
        assert.equal(svg.headers["content-type"], "image/svg+xml");
        assert.equal(svg.headers["content-disposition"], "attachment");
        assert.equal(svg.headers["cache-control"], "private, max-age=31536000, immutable");

        const other = await request(port, "GET", "/api/assets/plugin-files:demo/other");
        assert.equal(other.status, 200);
        assert.equal(other.headers["content-disposition"], "attachment");
        assert.equal(other.headers["cache-control"], "private, no-store");

        const pluginRaster = await request(port, "GET", "/api/assets/plugin-files:demo/png");
        assert.equal(pluginRaster.status, 200);
        assert.equal(pluginRaster.headers["content-disposition"], undefined);
        assert.equal(pluginRaster.headers["cache-control"], "private, no-store");

        for (const mime of ["png", "jpg", "webp", "gif", "avif"]) {
            const raster = await request(port, "GET", `/api/assets/images/${mime}`);
            assert.equal(raster.status, 200);
            assert.equal(raster.headers["content-disposition"], undefined, mime);
        }

        const missing = await request(port, "GET", "/api/assets/images/missing");
        assert.equal(missing.status, 404);
    } finally {
        const closed = Promise.withResolvers<void>();
        server.close(() => closed.resolve());
        await closed.promise;
        await rm(dir, { recursive: true, force: true });
    }
});

test("list skips corrupt JSON records without modifying them while cleanup and reference inspection stay strict", async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-corrupt-records-"));
    const storage = await FsStorage.open(directory);
    t.after(async () => { await storage.close(); await rm(directory, { recursive: true, force: true }); });

    const document = { schemaVersion: 1 as const, id: "valid-project", title: "Valid project", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", nodes: [], connections: [] };
    await storage.save("projects", "valid-project", document, "test");
    await storage.saveAsset("images", "image:keep", Readable.from(Buffer.from("asset-bytes")), "image/png", "test");

    const corruptProjectPath = path.join(directory, "projects", "corrupt.json");
    const corruptProject = '{"key":"corrupt","value":{"secret":"SECRET-CANARY"';
    await writeFile(corruptProjectPath, corruptProject);
    await mkdir(path.join(directory, "private", "jobs"), { recursive: true });
    const corruptJobPath = path.join(directory, "private", "jobs", "corrupt.json");
    await writeFile(corruptJobPath, "{not-json");

    const projects = await storage.list("projects");
    assert.deepEqual(projects.map((record) => record.key), ["valid-project"]);
    assert.equal(await readFile(corruptProjectPath, "utf8"), corruptProject);
    assert.deepEqual(await storage.list("jobs"), []);
    assert.equal(await readFile(corruptJobPath, "utf8"), "{not-json");

    await assert.rejects(storage.cleanup());
    await assert.rejects(storage.scanOrphans());
    await assert.rejects(storage.inspectReferences({ collection: "images", key: "image:keep" }));
    assert.equal(await readFile(corruptProjectPath, "utf8"), corruptProject);
    const kept = await storage.openAsset("images", "image:keep");
    assert.ok(kept);
    await kept.handle.close();
});
