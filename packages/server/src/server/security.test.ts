import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { decodeArchiveInstall, decodeWorkArchive, encodeArchiveInstall, encodeWorkArchive, WORK_ARCHIVE_MAX_COMPRESSED_BYTES, WORK_ARCHIVE_MAX_ENTRIES, WORK_ARCHIVE_MAX_UNCOMPRESSED_BYTES, type WorkArchiveLimits } from "@infinite-canvas/shared/work-archive";
import { PLUGIN_PACKAGE_MAX_BYTES, PLUGIN_UNPACKED_MAX_BYTES } from "@infinite-canvas/shared/plugins";
import { StorageError } from "@infinite-canvas/shared/storage-data";
import { CanvasSession } from "../canvas/session.js";
import { ModelTasks } from "../models/tasks.js";
import { PluginManager } from "../plugins/manager.js";
import { FsStorage } from "../storage/fs-storage.js";
import { createCanvasHttpApp } from "./http.js";

async function startApp(t: TestContext, options: { plugins?: boolean } = {}) {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-security-"));
    const storage = await FsStorage.open(directory);
    const tasks = new ModelTasks(storage);
    await tasks.ready;
    const manager = options.plugins ? new PluginManager(storage, true) : undefined;
    const app = createCanvasHttpApp({ url: "http://127.0.0.1" }, new CanvasSession(), { storage, tasks, ...(manager && { plugins: manager }) });
    const server: Server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    t.after(async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await manager?.close();
        await tasks.close();
        await storage.close();
        await rm(directory, { recursive: true, force: true });
    });
    return { directory, storage, manager, port, base: `http://127.0.0.1:${port}` };
}

const invalidArchive = (decode: () => unknown) => assert.throws(decode, (error: unknown) => error instanceof StorageError && error.code === "STORAGE_INVALID");

test("cross-origin config reads stay CORS-free, framed routes are denied, and storage stays same-origin", async (t) => {
    const { base, port } = await startApp(t);
    const foreign = await fetch(`${base}/config`, { headers: { origin: "https://evil.example" } });
    assert.equal(foreign.status, 200);
    assert.equal(foreign.headers.get("access-control-allow-origin"), null);
    assert.equal(foreign.headers.get("access-control-allow-private-network"), null);
    assert.equal(foreign.headers.get("x-frame-options"), "DENY");
    assert.equal(foreign.headers.get("content-security-policy"), "frame-ancestors 'none'; base-uri 'self'; form-action 'self'");

    const foreignStorage = await fetch(`${base}/api/storage/projects`, { headers: { origin: "https://evil.example" } });
    assert.equal(foreignStorage.status, 403);
    assert.equal(foreignStorage.headers.get("access-control-allow-origin"), null);

    const ownOrigin = `http://127.0.0.1:${port}`;
    const ownStorage = await fetch(`${base}/api/storage/projects`, { headers: { origin: ownOrigin } });
    assert.equal(ownStorage.status, 200);
    assert.equal(ownStorage.headers.get("access-control-allow-origin"), ownOrigin);
    assert.equal(ownStorage.headers.get("x-frame-options"), "DENY");
    assert.deepEqual(await ownStorage.json(), []);
});

test("cross-site browser requests and self-targets are rejected on storage and network routes", async (t) => {
    const { base, port } = await startApp(t);
    const selfTarget = encodeURIComponent(`${base}/api/storage/projects`);
    const withHeaders = (url: string, headers: Record<string, string>) => fetch(url, { headers });
    assert.equal((await withHeaders(`${base}/api/network?url=${selfTarget}`, { "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await withHeaders(`${base}/api/storage/projects`, { "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await withHeaders(`${base}/api/network?url=${selfTarget}`, { "sec-fetch-site": "same-site" })).status, 403);
    assert.equal((await withHeaders(`${base}/api/network?url=${selfTarget}`, { origin: "https://evil.example" })).status, 403);
    assert.equal((await withHeaders(`${base}/api/network?url=${selfTarget}`, { referer: "https://evil.example/page" })).status, 403);
    assert.equal((await withHeaders(`${base}/api/network?url=${selfTarget}`, { origin: base, "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await fetch(`${base}/api/network?url=${encodeURIComponent(`http://localhost:${port}/api/storage/projects`)}`)).status, 400);
    assert.equal((await fetch(`${base}/api/network?url=${encodeURIComponent(`http://[::1]:${port}/api/storage/projects`)}`)).status, 400);
    assert.equal((await withHeaders(`${base}/api/network?url=${selfTarget}`, { origin: base, "sec-fetch-site": "same-origin" })).status, 400);
    const ownStorage = await withHeaders(`${base}/api/storage/projects`, { origin: base, "sec-fetch-site": "same-origin" });
    assert.equal(ownStorage.status, 200);
    assert.deepEqual(await ownStorage.json(), []);
});

test("JSON bodies above the 30 MB limit are rejected with 413 REQUEST_TOO_LARGE", async (t) => {
    const { base } = await startApp(t);
    const body = Buffer.alloc(30 * 1024 * 1024 + 1, 0x20);
    const response = await fetch(`${base}/api/models/task`, { method: "POST", headers: { "content-type": "application/json" }, body });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { ok: false, error: { code: "REQUEST_TOO_LARGE" } });
});

test("work archive decoding enforces compressed, unpacked and entry limits", async () => {
    assert.equal(WORK_ARCHIVE_MAX_COMPRESSED_BYTES, 512 * 1024 * 1024);
    assert.equal(WORK_ARCHIVE_MAX_UNCOMPRESSED_BYTES, 1024 * 1024 * 1024);
    assert.equal(WORK_ARCHIVE_MAX_ENTRIES, 10_000);
    const work = { workId: "work-1", owner: "tester", title: "Work", pluginDomains: [] };
    const archive = { entries: [{ kind: "work" as const, work }], files: [] };
    const workBytes = new Uint8Array(await (await encodeWorkArchive(archive)).arrayBuffer());
    assert.deepEqual(decodeWorkArchive(workBytes), archive);
    assert.equal(decodeWorkArchive(workBytes, { maxEntries: 1 }).entries.length, 1);
    invalidArchive(() => decodeWorkArchive(workBytes, { maxCompressedBytes: workBytes.byteLength - 1 }));
    invalidArchive(() => decodeWorkArchive(workBytes, { maxUncompressedBytes: 16 }));
    invalidArchive(() => decodeWorkArchive(workBytes, { maxEntries: 0 }));

    const install = { target: { kind: "work" as const, work }, files: [] };
    const installBytes = new Uint8Array(await (await encodeArchiveInstall(install)).arrayBuffer());
    assert.deepEqual(decodeArchiveInstall(installBytes), install);
    assert.equal(decodeArchiveInstall(installBytes, { maxEntries: 1 }).files.length, 0);
    const limits: WorkArchiveLimits = { maxCompressedBytes: installBytes.byteLength - 1 };
    invalidArchive(() => decodeArchiveInstall(installBytes, limits));
    invalidArchive(() => decodeArchiveInstall(installBytes, { maxUncompressedBytes: 16 }));
    invalidArchive(() => decodeArchiveInstall(installBytes, { maxEntries: 0 }));

    const invalid = await encodeArchiveInstall(install);
    const truncated = new Uint8Array(await invalid.arrayBuffer()).slice(0, -1);
    invalidArchive(() => decodeArchiveInstall(truncated));
});

test("archive install route reads a raw body and rejects invalid archives as STORAGE_INVALID", async (t) => {
    const { base } = await startApp(t);
    const response = await fetch(`${base}/api/archive/install`, { method: "POST", headers: { "content-type": "application/zip", "x-canvas-client-id": "test-client" }, body: Buffer.from("not a zip archive") });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { ok: false, error: { code: "STORAGE_INVALID", message: new StorageError("STORAGE_INVALID").message } });

    const install = { target: { kind: "work" as const, work: { workId: "installed-work", owner: "tester", title: "Installed", pluginDomains: [] } }, files: [] };
    const bytes = new Uint8Array(await (await encodeArchiveInstall(install)).arrayBuffer());
    const accepted = await fetch(`${base}/api/archive/install`, { method: "POST", headers: { "content-type": "application/octet-stream", "x-canvas-client-id": "test-client" }, body: bytes });
    assert.equal(accepted.status, 200);
    assert.deepEqual(await accepted.json(), { ok: true });
    const works = await fetch(`${base}/api/storage/works`);
    assert.equal(works.status, 200);
    const records: unknown = await works.json();
    assert.ok(Array.isArray(records));
    assert.equal(records.some((record) => typeof record === "object" && record !== null && "key" in record && record.key === "installed-work"), true);
});

test("plugin uploads with oversized gzip output are rejected with 413 PLUGIN_PACKAGE_TOO_LARGE", async (t) => {
    const { base } = await startApp(t, { plugins: true });
    const bomb = gzipSync(Buffer.alloc(PLUGIN_UNPACKED_MAX_BYTES + 1));
    assert.ok(bomb.byteLength < PLUGIN_PACKAGE_MAX_BYTES);
    const response = await fetch(`${base}/api/plugins/package`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bomb });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { code: "PLUGIN_PACKAGE_TOO_LARGE" });
});

test("asset uploads with prototype MIME names fall back to the bin extension", async (t) => {
    const { base, directory } = await startApp(t);
    const upload = await fetch(`${base}/api/assets/images/test`, { method: "PUT", headers: { "content-type": "constructor", "x-canvas-client-id": "security-test" }, body: "payload" });
    assert.equal(upload.status, 200);
    assert.deepEqual(await upload.json(), { key: "test", value: { mime: "constructor" } });
    assert.equal((await stat(path.join(directory, "assets/images/test.bin"))).isFile(), true);
    const download = await fetch(`${base}/api/assets/images/test`);
    assert.equal(download.status, 200);
    assert.equal(download.headers.get("content-type"), "constructor");
    assert.equal(download.headers.get("content-disposition"), "attachment");
    assert.equal(await download.text(), "payload");
});
