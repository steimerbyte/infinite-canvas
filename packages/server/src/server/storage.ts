import express, { type Express, type Request, type Response } from "express";
import type { FileHandle } from "node:fs/promises";
import { z } from "zod";
import type { WebSocket } from "ws";
import { pluginSyncSnapshotSchema } from "@infinite-canvas/shared/sync-data";
import type { ArchiveThread } from "@infinite-canvas/shared/chat";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { archiveResourceSchema, decodeArchiveInstall, WORK_ARCHIVE_MAX_COMPRESSED_BYTES } from "@infinite-canvas/shared/work-archive";
import { chatSyncRecordSchema, projectDeletionSchema, StorageError, storageWriteSchema, workSyncRecordSchema } from "@infinite-canvas/shared/storage-data";
import { publicStorageCollections, type FsStorage } from "../storage/fs-storage.js";
import { requestSignal } from "./request-signal.js";

const syncWriteSchema = z.object({ expected: z.string().regex(/^[a-f0-9]{64}$/).nullable(), next: pluginSyncSnapshotSchema, clientId: z.string() }).strict();
const workSyncWriteSchema = syncWriteSchema.extend({ next: workSyncRecordSchema });
const chatSyncWriteSchema = syncWriteSchema.extend({ next: chatSyncRecordSchema });
const chatDeletionSchema = z.object({ next: chatSyncRecordSchema, clientId: z.string() }).strict();

const rasterMimes: Record<string, true> = { "image/png": true, "image/jpeg": true, "image/webp": true, "image/gif": true, "image/avif": true };
const immutableAssetCollections: Record<string, true> = { images: true, previews: true, media: true };

function etagMatches(header: string | string[] | undefined, etag: string) {
    if (!header) return false;
    const value = Array.isArray(header) ? header.join(",") : header;
    return value.split(",").some((part) => {
        const candidate = part.trim();
        return candidate === "*" || candidate.replace(/^W\//, "") === etag;
    });
}

function parseByteRange(header: string, total: number): { start: number; end: number } | null {
    const match = /^bytes=(.*)$/i.exec(header.trim());
    if (!match) return null;
    const spec = match[1].trim();
    if (!spec || spec.includes(",")) return null;
    const range = /^(\d*)-(\d*)$/.exec(spec);
    if (!range) return null;
    const [, first, last] = range;
    if (first === "" && last === "") return null;
    if (first === "") {
        const suffix = Number(last);
        if (!Number.isSafeInteger(suffix) || suffix <= 0 || total === 0) return null;
        return { start: Math.max(0, total - suffix), end: total - 1 };
    }
    const start = Number(first);
    if (!Number.isSafeInteger(start) || start >= total) return null;
    if (last === "") return { start, end: total - 1 };
    const end = Number(last);
    if (!Number.isSafeInteger(end) || end < start || end >= total) return null;
    return { start, end };
}

async function sendAsset(req: Request, res: Response, asset: { handle: FileHandle; mime: string }, collection?: string) {
    try {
        if (res.destroyed) return;
        const info = await asset.handle.stat();
        const total = info.size;
        const mtime = Math.trunc(info.mtimeMs);
        const etag = `"${total.toString(16)}-${mtime.toString(16)}"`;
        const mime = asset.mime.split(";")[0].trim().toLowerCase();
        res.setHeader("Content-Type", asset.mime);
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", collection && Object.hasOwn(immutableAssetCollections, collection) ? "private, max-age=31536000, immutable" : "private, no-store");
        res.setHeader("ETag", etag);
        res.setHeader("Last-Modified", new Date(mtime).toUTCString());
        res.setHeader("Accept-Ranges", "bytes");
        if (!Object.hasOwn(rasterMimes, mime)) res.setHeader("Content-Disposition", "attachment");
        if (etagMatches(req.headers["if-none-match"], etag)) {
            res.status(304).end();
            return;
        }
        const rangeHeader = req.headers.range;
        if (req.method === "GET" && typeof rangeHeader === "string") {
            const range = parseByteRange(rangeHeader, total);
            if (!range) {
                res.status(416);
                res.setHeader("Content-Range", `bytes */${total}`);
                res.end();
                return;
            }
            res.status(206);
            res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${total}`);
            res.setHeader("Content-Length", String(range.end - range.start + 1));
            await pipeline(asset.handle.createReadStream({ start: range.start, end: range.end }), res);
            return;
        }
        res.setHeader("Content-Length", String(total));
        if (req.method === "HEAD") {
            res.end();
            return;
        }
        await pipeline(asset.handle.createReadStream({ start: 0 }), res);
    } catch (error) {
        if (!res.destroyed) throw error;
    } finally { await asset.handle.close(); }
}

function requireClientId(req: Request) {
    const clientId = req.get("x-canvas-client-id");
    if (typeof clientId !== "string") throw new StorageError("STORAGE_INVALID");
    return clientId;
}

function assetCollection(collection: string) {
    if (!["images", "previews", "media"].includes(collection) && !collection.startsWith("plugin-files:")) throw new StorageError("STORAGE_INVALID");
    return collection;
}

export function mountStorage(app: Express, storage: FsStorage) {
    app.post("/api/archive/install", express.raw({ type: () => true, limit: WORK_ARCHIVE_MAX_COMPRESSED_BYTES }), async (req, res) => {
        const clientId = requireClientId(req);
        const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const install = decodeArchiveInstall(bytes);
        await storage.installArchive(install, clientId);
        res.json({ ok: true });
    });
    app.get("/api/storage-inspection", async (req, res) => {
        res.json(await storage.inspectUsage());
    });
    app.get("/api/storage-inspection/references", async (req, res) => {
        const parsed = archiveResourceSchema.safeParse(req.query);
        if (!parsed.success) throw new StorageError("STORAGE_INVALID");
        const signal = requestSignal(res);
        try {
            const references = await storage.inspectReferences(parsed.data, signal);
            if (!signal.aborted) res.json(references);
        } catch (error) {
            if (!signal.aborted) throw error;
        }
    });
    app.get("/api/storage-inspection/images/:key/preview", async (req, res) => {
        const preview = await storage.inspectImagePreview(req.params.key);
        res.setHeader("Cache-Control", "private, no-store");
        if (!preview) return void res.status(204).end();
        await sendAsset(req, res, preview);
    });
    app.post("/api/storage-inspection/cleanup", async (_req, res) => {
        res.json(await storage.cleanup());
    });
    app.post("/api/storage-inspection/open-folder", (_req, res) => {
        const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
        spawn(command, [storage.directory], { detached: true, stdio: "ignore" }).unref();
        res.status(204).end();
    });
    app.get("/api/storage-inspection/:collection", async (req, res) => {
        res.json(await storage.inspectEntries(req.params.collection));
    });
    app.use("/api/storage/:collection", (req, res, next) => {
        if (!publicStorageCollections.some((name) => name === req.params.collection) && !req.params.collection.startsWith("plugin:") && !req.params.collection.startsWith("plugin-files:")) throw new StorageError("STORAGE_INVALID");
        next();
    });
    app.get("/api/storage/:collection", async (req, res) => {
        res.json(await storage.list(req.params.collection));
    });
    app.get("/api/storage/:collection/:key", async (req, res) => {
        res.json(await storage.read(req.params.collection, req.params.key));
    });
    app.patch("/api/storage/library/state", express.json({ limit: "30mb" }), async (req, res) => {
        const clientId = requireClientId(req);
        await storage.editAssetLibrary(req.body, clientId);
        res.status(204).end();
    });
    app.post("/api/storage/works/:key", express.json({ limit: "30mb" }), async (req, res) => {
        const parsed = storageWriteSchema.safeParse(req.body);
        if (!parsed.success) throw new StorageError("STORAGE_INVALID");
        res.json(await storage.createWork(req.params.key, parsed.data.value, parsed.data.clientId));
    });
    app.post("/api/storage/works/:key/sync", express.json({ limit: "30mb" }), async (req, res) => {
        const parsed = workSyncWriteSchema.safeParse(req.body);
        if (!parsed.success) throw new StorageError("STORAGE_INVALID");
        const { expected, next, clientId } = parsed.data;
        res.json(await storage.compareWorkSync(req.params.key, expected, next, clientId));
    });
    app.post("/api/storage/chats/:key/sync", express.json({ limit: "30mb" }), async (req, res) => {
        const parsed = chatSyncWriteSchema.safeParse(req.body);
        if (!parsed.success) throw new StorageError("STORAGE_INVALID");
        const { expected, next, clientId } = parsed.data;
        res.json(Boolean(await storage.writeChat(req.params.key, next, clientId, expected)));
    });
    app.post("/api/storage/chats/:key/delete", express.json({ limit: "30mb" }), async (req, res) => {
        const parsed = chatDeletionSchema.safeParse(req.body);
        if (!parsed.success || parsed.data.next.thread !== null) throw new StorageError("STORAGE_INVALID");
        res.json(await storage.writeChat(req.params.key, parsed.data.next, parsed.data.clientId));
    });
    app.post("/api/storage/:collection/:domainId/sync", express.json({ limit: "30mb" }), async (req, res) => {
        const parsed = syncWriteSchema.safeParse(req.body);
        if (!req.params.collection.startsWith("plugin:") || !parsed.success) throw new StorageError("STORAGE_INVALID");
        const { expected, next, clientId } = parsed.data;
        res.json(await storage.comparePluginSyncData(req.params.collection.slice("plugin:".length), req.params.domainId, expected, next, clientId));
    });
    app.put("/api/storage/:collection/:key", express.json({ limit: "30mb" }), async (req, res) => {
        const parsed = storageWriteSchema.extend({ deletion: projectDeletionSchema.optional() }).safeParse(req.body);
        if (!parsed.success) throw new StorageError("STORAGE_INVALID");
        const { value, clientId, deletion } = parsed.data;
        if (deletion && (req.params.collection !== "projects" || value !== null)) throw new StorageError("STORAGE_INVALID");
        const record = deletion ? await storage.deleteProject(req.params.key, deletion, clientId)
            : await storage.save(req.params.collection, req.params.key, value, clientId);
        if (req.params.collection === "chats" && value !== null && req.get("prefer") === "return=minimal") {
            res.set("x-canvas-updated-at", (record.value as ArchiveThread).updatedAt).status(204).end();
        } else if (!deletion && value !== null && req.get("prefer") === "return=minimal") {
            res.status(204).end();
        } else res.json(record);
    });
    app.delete("/api/storage/:collection/:key", async (req, res) => {
        const clientId = requireClientId(req);
        res.json(await storage.save(req.params.collection, req.params.key, null, clientId));
    });
    app.get("/api/assets/:collection/:key", async (req, res) => {
        const asset = await storage.openAsset(assetCollection(req.params.collection), req.params.key);
        if (!asset) return void res.sendStatus(404);
        await sendAsset(req, res, asset, req.params.collection);
    });
    app.put("/api/assets/:collection/:key", async (req, res) => {
        const clientId = requireClientId(req);
        const mime = req.headers["content-type"] ?? "application/octet-stream";
        await storage.saveAsset(assetCollection(req.params.collection), req.params.key, req, mime, clientId);
        res.json({ key: req.params.key, value: { mime } });
    });
    app.delete("/api/assets/:collection/:key", async (req, res) => {
        const clientId = requireClientId(req);
        await storage.removeAsset(assetCollection(req.params.collection), req.params.key, clientId);
        res.status(204).end();
    });
}

export function watchStorage(socket: WebSocket, storage: FsStorage) {
    socket.send(JSON.stringify({ type: "ready", data: {} }));
    const unsubscribe = storage.subscribe((event) => {
        if (publicStorageCollections.some((name) => name === event.collection) || event.collection.startsWith("plugin:") || event.collection.startsWith("plugin-files:")) socket.send(JSON.stringify({ type: "change", data: event }));
    });
    socket.on("close", unsubscribe);
}
