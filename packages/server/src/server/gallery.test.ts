/**
 * Tests for Item #103 (gallery contract/collector + GET /api/gallery).
 * Item #103 explicitly requires unit and integration tests, which is a deliberate exception to the
 * AGENTS.md rule that automated tests cover only the plugin system and model invocation protocol.
 */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import type { AddressInfo } from "node:net";
import type { CanvasDocument } from "@infinite-canvas/shared/canvas/schema/canvas";
import {
    collectGalleryImages, galleryLibraryAssets, GalleryQueryError, GALLERY_EPOCH, parseGalleryQuery, queryGalleryImages,
    type GalleryImageItem, type GalleryLibraryAsset, type GalleryQuery, type GalleryStorageImage,
} from "@infinite-canvas/shared/gallery";
import type { StorageRecord } from "@infinite-canvas/shared/storage-data";
import { CanvasSession } from "../canvas/session.js";
import { ModelTasks } from "../models/tasks.js";
import { FsStorage } from "../storage/fs-storage.js";
import { AuthService } from "./auth.js";
import { createCanvasHttpApp } from "./http.js";

function canvasNode(input: { id: string; type?: string; title?: string; metadata?: Record<string, unknown> }) {
    return {
        id: input.id,
        type: input.type ?? "image",
        title: input.title ?? input.id,
        position: { x: 0, y: 0 },
        width: 320,
        height: 240,
        ...(input.metadata !== undefined && { metadata: input.metadata }),
    };
}

function imageSlot(id: string, storageKey: string | undefined, overrides: Record<string, unknown> = {}) {
    return {
        id,
        status: "success",
        content: "",
        ...(storageKey !== undefined && { storageKey }),
        naturalWidth: 512,
        naturalHeight: 512,
        bytes: 1000,
        mimeType: "image/png",
        ...overrides,
    };
}

function projectDoc(id: string, options: { title?: string; createdAt?: unknown; updatedAt?: unknown; nodes?: unknown[] } = {}) {
    return {
        schemaVersion: 1 as const,
        id,
        title: options.title ?? id,
        createdAt: options.createdAt ?? "2026-01-01T00:00:00.000Z",
        updatedAt: options.updatedAt ?? "2026-01-01T00:00:00.000Z",
        nodes: options.nodes ?? [],
        connections: [],
    };
}

function projectRecord(key: string, value: unknown, extra: Partial<StorageRecord<CanvasDocument>> = {}): StorageRecord<CanvasDocument> {
    return { key, value: value as CanvasDocument | null, ...extra };
}

function createLog(id: string, options: { createdAt?: unknown; title?: unknown; prompt?: unknown; model?: unknown; images?: unknown[] } = {}) {
    return {
        kind: "image",
        id,
        generationId: "generation-1",
        sessionId: "session-1",
        slots: [],
        createdAt: "createdAt" in options ? options.createdAt : Date.parse("2026-04-05T06:07:08.000Z"),
        title: "title" in options ? options.title : "Create title",
        prompt: "prompt" in options ? options.prompt : "Create prompt",
        time: "2026-04-05 06:07:08",
        model: "model" in options ? options.model : "model-create",
        config: { model: "a", imageModel: "b", quality: "high", size: "1024", count: "1" },
        references: [],
        durationMs: 1,
        successCount: 1,
        failCount: 0,
        imageCount: 1,
        size: "1024",
        quality: "high",
        status: "success",
        images: options.images ?? [],
    };
}

function createRecord(key: string, value: unknown, extra: Partial<StorageRecord<unknown>> = {}): StorageRecord<unknown> {
    return { key, value, ...extra };
}

function makeItem(storageKey: string, overrides: Partial<GalleryImageItem> = {}): GalleryImageItem {
    return {
        id: storageKey,
        storageKey,
        title: "Title",
        prompt: "Prompt",
        model: "model",
        origin: "generated",
        source: "canvas",
        generationType: "generation",
        createdAt: "2026-01-01T00:00:00.000Z",
        width: 100,
        height: 100,
        bytes: 10,
        mimeType: "image/png",
        project: { id: "p1", title: "Project One" },
        node: { id: "n1", title: "Node" },
        ...overrides,
    };
}

function iso(ms: number) {
    return new Date(ms).toISOString();
}

const SEEDED_GALLERY_KEYS = [
    "tombstoned-binary", "orphan-binary", "lib-cover", "lib-uploaded", "lib-generated", "image:weird/key",
    "image:create-only", "image:create-shared", "image:canvas-one", "image:legacy", "image:uploaded", "broken-binary",
];

test("galleryLibraryAssets reads persisted and raw library documents and ignores malformed input", () => {
    const first = { kind: "image", id: "a", data: { storageKey: "image:a" } };
    const second = { kind: "video", id: "b", data: { storageKey: "video:b" } };
    assert.deepEqual(galleryLibraryAssets({ state: { assets: [first, null, 5, "x", second], folders: [] }, version: 0 }), [first, second]);
    assert.deepEqual(galleryLibraryAssets(JSON.stringify({ state: { assets: [first, second] } })), [first, second]);
    assert.deepEqual(galleryLibraryAssets(JSON.stringify(first)), []);
    assert.deepEqual(galleryLibraryAssets("{not json"), []);
    assert.deepEqual(galleryLibraryAssets(null), []);
    assert.deepEqual(galleryLibraryAssets(undefined), []);
    assert.deepEqual(galleryLibraryAssets(42), []);
    assert.deepEqual(galleryLibraryAssets([first]), []);
    assert.deepEqual(galleryLibraryAssets({ state: null }), []);
    assert.deepEqual(galleryLibraryAssets({ state: { assets: "nope" } }), []);
});

test("collectGalleryImages lists generated, uploaded and unknown images from Canvas, Create, library and binaries", () => {
    const project = projectRecord("project-a", projectDoc("project-a", {
        title: "Project A",
        createdAt: "2026-01-10T00:00:00.000Z",
        updatedAt: "2026-06-01T00:00:00.000Z",
        nodes: [
            canvasNode({ id: "gen", title: "Gen", metadata: {
                generationType: "generation", prompt: "gen prompt", model: "gen-model",
                images: [
                    imageSlot("s0", "image:canvas-gen", { naturalWidth: 800, naturalHeight: 600, bytes: 5000, mimeType: "image/png" }),
                    imageSlot("s1", "image:canvas-gen", { naturalWidth: 999, naturalHeight: 888, bytes: 9000, mimeType: "image/bmp" }),
                    imageSlot("s2", "image:failed", { status: "error" }),
                    imageSlot("s3", "image:loading", { status: "loading" }),
                    imageSlot("s4", "   "),
                ],
                storageKey: "image:canvas-gen", naturalWidth: 777, naturalHeight: 666, bytes: 7777, mimeType: "image/jpeg",
            } }),
            canvasNode({ id: "edit", title: "Edit", metadata: {
                generationType: "edit", prompt: "edit prompt", model: "edit-model",
                images: [imageSlot("e0", "image:canvas-edit", { naturalWidth: 512, naturalHeight: 384, bytes: 999, mimeType: "image/webp" })],
            } }),
            canvasNode({ id: "upload", title: "Uploaded", metadata: {
                fileName: "photo.png", prompt: "upload prompt", model: "upload-model",
                storageKey: "image:uploaded-canvas", naturalWidth: 120, naturalHeight: 90, bytes: 12, mimeType: "image/jpeg",
            } }),
            canvasNode({ id: "legacy", title: "Legacy", metadata: {
                images: [imageSlot("l0", "image:legacy-crop")],
            } }),
            canvasNode({ id: "sign", title: "Signature", type: "signature", metadata: {
                storageKey: "image:signature", naturalWidth: 300, naturalHeight: 200, bytes: 33, mimeType: "image/png",
            } }),
            canvasNode({ id: "sketch", title: "Sketch", type: "sketch", metadata: {
                sketch: { underlay: { storageKey: "image:underlay", fileName: "underlay.png", naturalWidth: 640, naturalHeight: 360, bytes: 44, mimeType: "image/png" } },
            } }),
            canvasNode({ id: "plugin", title: "Plugin", type: "acme.plugin", metadata: {
                generationType: "generation", storageKey: "image:plugin-gen",
            } }),
            canvasNode({ id: "plugin-ignored", title: "Plugin ignored", type: "acme.other", metadata: {
                storageKey: "image:plugin-ignored",
            } }),
            canvasNode({ id: "proc", title: "Proc", type: "processing", metadata: {
                mediaKind: "image", storageKey: "image:processing",
            } }),
            canvasNode({ id: "proc-gen", title: "ProcGen", type: "processing", metadata: {
                generationType: "edit", storageKey: "image:processing-gen",
            } }),
            canvasNode({ id: "proc-legacy", title: "ProcLegacy", type: "processing", metadata: {
                images: [imageSlot("pl0", "image:processing-legacy")],
            } }),
            canvasNode({ id: "tl", title: "TextLayer", type: "textLayer", metadata: {
                storageKey: "image:text-layer-ignored",
            } }),
            canvasNode({ id: "bad-gen", title: "Bad", metadata: {
                generationType: "upscale", storageKey: "image:bad-gen-type",
            } }),
            canvasNode({ id: "external-only", title: "External", metadata: {
                generationType: "generation", images: [imageSlot("x0", undefined, { status: "success" })],
            } }),
        ],
    }));
    const records: StorageRecord<unknown>[] = [createRecord("log-create", createLog("log-create", {
        createdAt: Date.parse("2026-02-01T00:00:00.000Z"),
        title: "Create title", prompt: "Create prompt", model: "create-model",
        images: [
            { id: "c1", storageKey: "image:create-only", width: 320, height: 240, bytes: 321, mimeType: "image/jpeg", durationMs: 1 },
            { id: "c2", dataUrl: "https://example.com/external.png", width: 100, height: 100, bytes: 0, mimeType: "image/png", durationMs: 1 },
            { id: "c3", storageKey: "", width: 10, height: 10, bytes: 1, mimeType: "image/png", durationMs: 1 },
        ],
    }))];
    const assets: GalleryLibraryAsset[] = [
        { kind: "image", id: "asset-gen", title: "Asset Generated", source: "Generation", createdAt: "2026-03-01T00:00:00.000Z",
            metadata: { prompt: "asset prompt", model: "asset-model" },
            data: { storageKey: "image:lib-gen", width: 200, height: 150, bytes: 222, mimeType: "image/webp" } },
        { kind: "image", id: "asset-upload", title: "Asset Upload", source: "Upload", createdAt: "2026-03-02T00:00:00.000Z",
            data: { storageKey: "image:lib-upload", width: 10, height: 10, bytes: 1, mimeType: "image/png" } },
        { kind: "image", id: "asset-blank", title: "Asset Blank", data: { storageKey: "image:lib-blank", bytes: 3, mimeType: "image/png" } },
        { kind: "image", id: "asset-ref", title: "Ref", source: "Reference image", data: { storageKey: "image:lib-ref" } },
        { kind: "image", id: "asset-prompt", title: "Prompt cover", source: "Photography",
            metadata: { source: "prompt-library", cover: true }, data: { storageKey: "image:prompt-cover" } },
        { kind: "image", id: "asset-canvas", title: "Canvas asset", source: "Canvas", data: { storageKey: "image:lib-canvas" } },
        { kind: "image", id: "asset-create-page", title: "Create meta", source: "Misc",
            metadata: { source: "create-page" }, data: { storageKey: "image:lib-create-page" } },
        { kind: "image", id: "asset-gen-type", title: "Gen type", source: "Canvas",
            metadata: { generationType: "edit" }, data: { storageKey: "image:lib-gen-type" } },
        { kind: "image", id: "asset-external", title: "External", source: "Generation", data: { url: "https://example.com/x.png" } },
        { kind: "video", id: "asset-video", data: { storageKey: "image:not-image-asset", mimeType: "image/png" } },
        { kind: "image", id: "asset-crop-upload", title: "Crop upload", source: "Upload", data: { storageKey: "image:crop-upload" } },
        { kind: "image", id: "asset-legacy-merge", title: "Legacy lib", source: "Upload",
            data: { storageKey: "image:legacy-crop", width: 444, height: 333, bytes: 444, mimeType: "image/gif" } },
        null, "asset-string", 7,
    ] as unknown as GalleryLibraryAsset[];
    const images: GalleryStorageImage[] = [
        { key: "image:orphan", mimeType: "image/png", bytes: 77, createdAt: "2026-04-01T00:00:00.000Z" },
        { key: "image:orphan", mimeType: "image/png", bytes: 77, createdAt: "2026-03-15T00:00:00.000Z" },
        { storageKey: "image:broken-binary", mimeType: "image/jpeg", bytes: null, createdAt: null },
        { key: "image:pdf", mimeType: "application/pdf", bytes: 10, createdAt: "2026-04-02T00:00:00.000Z" },
        { key: "image:canvas-gen", mimeType: "image/png", bytes: 99999, createdAt: "2026-04-03T00:00:00.000Z" },
    ];
    const items = collectGalleryImages({ projects: [project], imageRecords: records, assets, images });
    const byKey = new Map(items.map((item) => [item.storageKey, item]));
    assert.deepEqual([...byKey.keys()].sort(), [
        "image:bad-gen-type", "image:broken-binary", "image:canvas-edit", "image:canvas-gen", "image:create-only",
        "image:crop-upload", "image:legacy-crop", "image:lib-blank", "image:lib-canvas", "image:lib-create-page",
        "image:lib-gen", "image:lib-gen-type", "image:lib-ref", "image:lib-upload", "image:orphan", "image:plugin-gen",
        "image:processing", "image:processing-gen", "image:processing-legacy", "image:prompt-cover", "image:signature", "image:underlay", "image:uploaded-canvas",
    ]);
    assert.equal(items.length, 23);
    for (const excluded of [
        "image:failed", "image:loading", "image:plugin-ignored", "image:text-layer-ignored", "image:not-image-asset",
        "image:external", "image:pdf", "image:legacy-crop:duplicate", "image:lib-external",
    ]) assert.equal(byKey.has(excluded), false, excluded);

    assert.deepEqual(byKey.get("image:canvas-gen"), {
        id: "image:canvas-gen", storageKey: "image:canvas-gen", title: "Gen", prompt: "gen prompt", model: "gen-model",
        origin: "generated", source: "canvas", generationType: "generation", createdAt: "2026-04-03T00:00:00.000Z",
        width: 800, height: 600, bytes: 5000, mimeType: "image/png",
        project: { id: "project-a", title: "Project A" }, node: { id: "gen", title: "Gen" },
    });
    assert.deepEqual(byKey.get("image:canvas-edit"), {
        id: "image:canvas-edit", storageKey: "image:canvas-edit", title: "Edit", prompt: "edit prompt", model: "edit-model",
        origin: "generated", source: "canvas", generationType: "edit", createdAt: "2026-01-10T00:00:00.000Z",
        width: 512, height: 384, bytes: 999, mimeType: "image/webp",
        project: { id: "project-a", title: "Project A" }, node: { id: "edit", title: "Edit" },
    });
    assert.deepEqual(byKey.get("image:uploaded-canvas"), {
        id: "image:uploaded-canvas", storageKey: "image:uploaded-canvas", title: "Uploaded", prompt: "upload prompt", model: "upload-model",
        origin: "uploaded", source: "canvas", generationType: null, createdAt: "2026-01-10T00:00:00.000Z",
        width: 120, height: 90, bytes: 12, mimeType: "image/jpeg",
        project: { id: "project-a", title: "Project A" }, node: { id: "upload", title: "Uploaded" },
    });
    assert.deepEqual(byKey.get("image:legacy-crop"), {
        id: "image:legacy-crop", storageKey: "image:legacy-crop", title: "Legacy", prompt: null, model: null,
        origin: "uploaded", source: "canvas", generationType: null, createdAt: "2026-01-10T00:00:00.000Z",
        width: 512, height: 512, bytes: 1000, mimeType: "image/png",
        project: { id: "project-a", title: "Project A" }, node: { id: "legacy", title: "Legacy" },
    });
    assert.deepEqual(byKey.get("image:underlay"), {
        id: "image:underlay", storageKey: "image:underlay", title: "Sketch", prompt: null, model: null,
        origin: "uploaded", source: "canvas", generationType: null, createdAt: "2026-01-10T00:00:00.000Z",
        width: 640, height: 360, bytes: 44, mimeType: "image/png",
        project: { id: "project-a", title: "Project A" }, node: { id: "sketch", title: "Sketch" },
    });
    assert.deepEqual(byKey.get("image:signature"), {
        id: "image:signature", storageKey: "image:signature", title: "Signature", prompt: null, model: null,
        origin: "uploaded", source: "canvas", generationType: null, createdAt: "2026-01-10T00:00:00.000Z",
        width: 300, height: 200, bytes: 33, mimeType: "image/png",
        project: { id: "project-a", title: "Project A" }, node: { id: "sign", title: "Signature" },
    });
    assert.equal(byKey.get("image:plugin-gen")?.origin, "generated");
    assert.equal(byKey.get("image:processing")?.origin, "unknown");
    assert.equal(byKey.get("image:processing")?.source, "canvas");
    assert.equal(byKey.get("image:processing-gen")?.origin, "generated");
    assert.equal(byKey.get("image:processing-legacy")?.origin, "unknown");
    assert.equal(byKey.get("image:processing-legacy")?.source, "canvas");
    assert.equal(byKey.get("image:bad-gen-type")?.origin, "unknown");
    assert.equal(byKey.get("image:bad-gen-type")?.generationType, null);
    assert.deepEqual(byKey.get("image:create-only"), {
        id: "image:create-only", storageKey: "image:create-only", title: "Create title", prompt: "Create prompt", model: "create-model",
        origin: "generated", source: "create", generationType: null, createdAt: "2026-02-01T00:00:00.000Z",
        width: 320, height: 240, bytes: 321, mimeType: "image/jpeg", project: null, node: null,
    });
    assert.deepEqual(byKey.get("image:lib-gen"), {
        id: "image:lib-gen", storageKey: "image:lib-gen", title: "Asset Generated", prompt: "asset prompt", model: "asset-model",
        origin: "generated", source: "library", generationType: null, createdAt: "2026-03-01T00:00:00.000Z",
        width: 200, height: 150, bytes: 222, mimeType: "image/webp", project: null, node: null,
    });
    assert.equal(byKey.get("image:lib-upload")?.origin, "uploaded");
    assert.equal(byKey.get("image:lib-blank")?.origin, "uploaded");
    assert.equal(byKey.get("image:lib-blank")?.createdAt, GALLERY_EPOCH);
    assert.deepEqual(byKey.get("image:lib-blank"), {
        id: "image:lib-blank", storageKey: "image:lib-blank", title: "Asset Blank", prompt: null, model: null,
        origin: "uploaded", source: "library", generationType: null, createdAt: GALLERY_EPOCH,
        width: null, height: null, bytes: 3, mimeType: "image/png", project: null, node: null,
    });
    assert.equal(byKey.get("image:lib-ref")?.origin, "uploaded");
    assert.equal(byKey.get("image:crop-upload")?.origin, "uploaded");
    assert.deepEqual(byKey.get("image:prompt-cover"), {
        id: "image:prompt-cover", storageKey: "image:prompt-cover", title: "Prompt cover", prompt: null, model: null,
        origin: "unknown", source: "library", generationType: null, createdAt: GALLERY_EPOCH,
        width: null, height: null, bytes: null, mimeType: null, project: null, node: null,
    });
    assert.equal(byKey.get("image:lib-canvas")?.origin, "unknown");
    assert.equal(byKey.get("image:lib-create-page")?.origin, "generated");
    assert.equal(byKey.get("image:lib-gen-type")?.origin, "generated");
    assert.equal(byKey.get("image:lib-gen-type")?.generationType, "edit");
    assert.deepEqual(byKey.get("image:orphan"), {
        id: "image:orphan", storageKey: "image:orphan", title: null, prompt: null, model: null,
        origin: "unknown", source: "storage", generationType: null, createdAt: "2026-03-15T00:00:00.000Z",
        width: null, height: null, bytes: 77, mimeType: "image/png", project: null, node: null,
    });
    assert.deepEqual(byKey.get("image:broken-binary"), {
        id: "image:broken-binary", storageKey: "image:broken-binary", title: null, prompt: null, model: null,
        origin: "unknown", source: "storage", generationType: null, createdAt: GALLERY_EPOCH,
        width: null, height: null, bytes: null, mimeType: "image/jpeg", project: null, node: null,
    });

    const reversed = collectGalleryImages({
        projects: [project].reverse(),
        imageRecords: [...records].reverse(),
        assets: [...assets].reverse(),
        images: [...images].reverse(),
    });
    assert.deepEqual(reversed, items);
});

test("collectGalleryImages merges duplicates with deterministic source, metadata, dimension and timestamp priorities", () => {
    const projectA = projectRecord("project-a", projectDoc("project-a", {
        title: "Project A", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-06-01T00:00:00.000Z",
        nodes: [
            canvasNode({ id: "node-a", title: "Canvas title", metadata: {
                generationType: "generation", prompt: "canvas prompt", model: "canvas model",
                images: [
                    imageSlot("s1", "image:shared", { naturalWidth: 111, naturalHeight: 222, bytes: 333, mimeType: "image/gif" }),
                    imageSlot("s2", "image:shared", { naturalWidth: 999, naturalHeight: 999, bytes: 999, mimeType: "image/bmp" }),
                ],
                storageKey: "image:shared", naturalWidth: 777, naturalHeight: 777, bytes: 777, mimeType: "image/jpeg",
            } }),
            canvasNode({ id: "node-upload", title: "Upload node", metadata: {
                fileName: "photo.png", prompt: "canvas upload", model: "upload-model",
                storageKey: "image:upload", naturalWidth: 100, naturalHeight: 100, bytes: 10, mimeType: "image/png",
            } }),
        ],
    }));
    const projectB = projectRecord("project-b", projectDoc("project-b", {
        title: "Project B", createdAt: "2026-02-01T00:00:00.000Z",
        nodes: [
            canvasNode({ id: "node-a", title: "B node a", metadata: {
                generationType: "generation", prompt: "B a", model: "m",
                images: [imageSlot("slot-ba", "image:shared", { naturalWidth: 500, naturalHeight: 500, bytes: 500, mimeType: "image/png" })],
            } }),
            canvasNode({ id: "node-z", title: "B node z", metadata: {
                generationType: "edit", prompt: "B z", model: "m",
                images: [imageSlot("slot-bz", "image:shared", { naturalWidth: 400, naturalHeight: 400, bytes: 400, mimeType: "image/png" })],
            } }),
        ],
    }));
    const records = [
        createRecord("rec-b", createLog("rec-b", {
            createdAt: Date.parse("2026-03-02T00:00:00.000Z"), title: "Rec B", prompt: "Rec B prompt", model: "rec-b-model",
            images: [
                { id: "b1", storageKey: "image:shared", width: 10, height: 10, bytes: 10, mimeType: "image/png", durationMs: 1 },
                { id: "b2", storageKey: "image:create-dup", width: 10, height: 10, bytes: 10, mimeType: "image/png", durationMs: 1 },
            ],
        })),
        createRecord("rec-a", createLog("rec-a", {
            createdAt: Date.parse("2026-03-01T00:00:00.000Z"), title: "Rec A", prompt: "Rec A prompt", model: "rec-a-model",
            images: [
                { id: "a1", storageKey: "image:shared", width: 40, height: 40, bytes: 40, mimeType: "image/png", durationMs: 1 },
                { id: "a2", storageKey: "image:create-dup", width: 40, height: 40, bytes: 40, mimeType: "image/png", durationMs: 1 },
            ],
        })),
    ];
    const libraryDup = { kind: "image", id: "asset-lib-dup", title: "Lib dup", source: "Upload",
        data: { storageKey: "image:lib-dup", width: 30, height: 30, bytes: 3, mimeType: "image/png" } };
    const assets: GalleryLibraryAsset[] = [
        { kind: "image", id: "asset-shared", title: "Lib title", source: "Generation", createdAt: "2026-02-15T00:00:00.000Z",
            metadata: { prompt: "lib prompt", model: "lib model" },
            data: { storageKey: "image:shared", width: 800, height: 600, bytes: 800, mimeType: "image/webp" } },
        { kind: "image", id: "asset-upload", title: "Lib upload", source: "Upload",
            data: { storageKey: "image:upload", width: 20, height: 20, bytes: 5, mimeType: "image/jpeg" } },
        libraryDup, { ...libraryDup },
    ];
    const images: GalleryStorageImage[] = [
        { key: "image:shared", mimeType: "image/webp", bytes: 8888, createdAt: "2026-04-01T00:00:00.000Z" },
    ];
    const items = collectGalleryImages({ projects: [projectB, projectA], imageRecords: records, assets, images });
    const byKey = new Map(items.map((item) => [item.storageKey, item]));
    assert.deepEqual([...byKey.keys()].sort(), ["image:create-dup", "image:lib-dup", "image:shared", "image:upload"]);
    assert.deepEqual(byKey.get("image:shared"), {
        id: "image:shared", storageKey: "image:shared", title: "Rec A", prompt: "Rec A prompt", model: "rec-a-model",
        origin: "generated", source: "canvas", generationType: "generation", createdAt: "2026-03-01T00:00:00.000Z",
        width: 111, height: 222, bytes: 333, mimeType: "image/gif",
        project: { id: "project-a", title: "Project A" }, node: { id: "node-a", title: "Canvas title" },
    });
    assert.deepEqual(byKey.get("image:create-dup"), {
        id: "image:create-dup", storageKey: "image:create-dup", title: "Rec A", prompt: "Rec A prompt", model: "rec-a-model",
        origin: "generated", source: "create", generationType: null, createdAt: "2026-03-01T00:00:00.000Z",
        width: 40, height: 40, bytes: 40, mimeType: "image/png", project: null, node: null,
    });
    assert.deepEqual(byKey.get("image:upload"), {
        id: "image:upload", storageKey: "image:upload", title: "Upload node", prompt: "canvas upload", model: "upload-model",
        origin: "uploaded", source: "canvas", generationType: null, createdAt: "2026-01-01T00:00:00.000Z",
        width: 100, height: 100, bytes: 10, mimeType: "image/png",
        project: { id: "project-a", title: "Project A" }, node: { id: "node-upload", title: "Upload node" },
    });
    assert.deepEqual(byKey.get("image:lib-dup"), {
        id: "image:lib-dup", storageKey: "image:lib-dup", title: "Lib dup", prompt: null, model: null,
        origin: "uploaded", source: "library", generationType: null, createdAt: GALLERY_EPOCH,
        width: 30, height: 30, bytes: 3, mimeType: "image/png", project: null, node: null,
    });
    const reversed = collectGalleryImages({
        projects: [projectA, projectB],
        imageRecords: [...records].reverse(),
        assets: [...assets].reverse(),
        images: [...images].reverse(),
    });
    assert.deepEqual(reversed, items);
});

test("collectGalleryImages applies createdAt priority Create > library > binary > Canvas createdAt > updatedAt > epoch", () => {
    const projects = [
        projectRecord("p-shared", projectDoc("p-shared", {
            title: "Shared", createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z",
            nodes: [canvasNode({ id: "n-shared", metadata: { generationType: "generation", storageKey: "image:time-shared" } })],
        })),
        projectRecord("p-library", projectDoc("p-library", {
            title: "Library", createdAt: "2026-05-01T00:00:00.000Z",
            nodes: [canvasNode({ id: "n-library", title: "Canvas time-library", metadata: { generationType: "generation", storageKey: "image:time-library" } })],
        })),
        projectRecord("p-binary", projectDoc("p-binary", {
            title: "Binary", createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
            nodes: [canvasNode({ id: "n-binary", metadata: { generationType: "generation", storageKey: "image:time-binary" } })],
        })),
        projectRecord("p-canvas", projectDoc("p-canvas", {
            title: "Canvas", createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z",
            nodes: [canvasNode({ id: "n-canvas", metadata: { generationType: "generation", storageKey: "image:time-canvas" } })],
        })),
        projectRecord("p-updated", projectDoc("p-updated", {
            title: "Updated", createdAt: "not-a-date", updatedAt: "2026-06-01T00:00:00.000Z",
            nodes: [canvasNode({ id: "n-updated", metadata: { generationType: "generation", storageKey: "image:time-updated" } })],
        })),
        projectRecord("p-epoch", projectDoc("p-epoch", {
            title: "Epoch", createdAt: "", updatedAt: "also bad",
            nodes: [canvasNode({ id: "n-epoch", metadata: { generationType: "generation", storageKey: "image:time-epoch" } })],
        })),
    ];
    const records = [createRecord("rec-time", createLog("rec-time", {
        createdAt: Date.parse("2026-02-01T00:00:00.000Z"), title: "Time create", prompt: "time prompt", model: "time-model",
        images: [{ id: "t1", storageKey: "image:time-shared", width: 10, height: 10, bytes: 1, mimeType: "image/png", durationMs: 1 }],
    }))];
    const assets: GalleryLibraryAsset[] = [
        { kind: "image", id: "asset-shared", title: "Lib time shared", source: "Generation", createdAt: "2026-04-01T00:00:00.000Z",
            data: { storageKey: "image:time-shared", width: 20, height: 20, bytes: 2, mimeType: "image/png" } },
        { kind: "image", id: "asset-library", title: "Lib time", source: "Upload", createdAt: "2026-04-01T00:00:00.000Z",
            data: { storageKey: "image:time-library", width: 20, height: 20, bytes: 2, mimeType: "image/png" } },
    ];
    const images: GalleryStorageImage[] = [
        { key: "image:time-shared", mimeType: "image/png", bytes: 1, createdAt: "2026-03-01T00:00:00.000Z" },
        { key: "image:time-library", mimeType: "image/png", bytes: 2, createdAt: "2026-03-01T00:00:00.000Z" },
        { key: "image:time-binary", mimeType: "image/png", bytes: 3, createdAt: "2026-03-01T00:00:00.000Z" },
    ];
    const items = collectGalleryImages({ projects, imageRecords: records, assets, images });
    const byKey = new Map(items.map((item) => [item.storageKey, item]));
    assert.equal(byKey.get("image:time-shared")?.createdAt, "2026-02-01T00:00:00.000Z");
    assert.equal(byKey.get("image:time-shared")?.title, "Time create");
    assert.equal(byKey.get("image:time-shared")?.source, "canvas");
    assert.equal(byKey.get("image:time-shared")?.origin, "generated");
    assert.equal(byKey.get("image:time-library")?.createdAt, "2026-04-01T00:00:00.000Z");
    assert.equal(byKey.get("image:time-library")?.title, "Canvas time-library");
    assert.equal(byKey.get("image:time-library")?.origin, "generated");
    assert.equal(byKey.get("image:time-binary")?.createdAt, "2026-03-01T00:00:00.000Z");
    assert.equal(byKey.get("image:time-canvas")?.createdAt, "2026-05-01T00:00:00.000Z");
    assert.equal(byKey.get("image:time-updated")?.createdAt, "2026-06-01T00:00:00.000Z");
    assert.equal(byKey.get("image:time-epoch")?.createdAt, GALLERY_EPOCH);
});

test("collectGalleryImages falls back timestamps and skips tombstones, malformed records and invalid assets", () => {
    const projects = [
        projectRecord("updated-fallback", projectDoc("updated-fallback", {
            createdAt: "not-a-date", updatedAt: "2025-03-04T05:06:07.000Z",
            nodes: [canvasNode({ id: "n1", metadata: { generationType: "generation", storageKey: "image:updated-fallback" } })],
        })),
        projectRecord("date-normalized", projectDoc("date-normalized", {
            createdAt: "2026-02-03", updatedAt: "2025-01-01T00:00:00.000Z",
            nodes: [canvasNode({ id: "n2", metadata: { generationType: "edit", storageKey: "image:date-normalized" } })],
        })),
        projectRecord("epoch-fallback", projectDoc("epoch-fallback", {
            createdAt: "", updatedAt: "also bad",
            nodes: [canvasNode({ id: "n3", metadata: { generationType: "generation", storageKey: "image:epoch-fallback" } })],
        })),
        projectRecord("deleted-project", null, { deletedAt: "2026-01-01T00:00:00.000Z" }),
        projectRecord("deleted-with-value", projectDoc("deleted-with-value", {
            nodes: [canvasNode({ id: "n4", metadata: { generationType: "generation", storageKey: "image:deleted-value" } })],
        }), { deletedAt: "2026-01-01T00:00:00.000Z" }),
        projectRecord("malformed-doc", 42),
        projectRecord("malformed-array", []),
        projectRecord("malformed-nodes", { id: "malformed-nodes", title: "x", nodes: "nope" }),
        projectRecord("malformed-nodes-list", {
            id: "malformed-nodes-list", title: "Broken nodes", createdAt: "2026-01-01T00:00:00.000Z",
            nodes: [
                null, 7, { id: "bad-metadata", type: "image", title: "x", metadata: null },
                { id: "bad-images", type: "image", title: "x", metadata: { generationType: "generation", images: "nope" } },
                { id: "bad-slots", type: "image", title: "x", metadata: { generationType: "generation", images: [null, 5, { id: "s", status: "success", storageKey: 7 }] } },
                canvasNode({ id: "valid-among-broken", title: "Still valid", metadata: {
                    generationType: "generation", prompt: "Survives", model: "m",
                    images: [imageSlot("ok", "image:survives")],
                } }),
            ],
        }),
    ];
    const logs = [
        createRecord("deleted-log", null, { deletedAt: "2026-01-01T00:00:00.000Z" }),
        createRecord("deleted-log-value", createLog("deleted-log-value", {
            images: [{ id: "d1", storageKey: "image:deleted-create", width: 10, height: 10, bytes: 1, mimeType: "image/png", durationMs: 1 }],
        }), { deletedAt: "2026-01-01T00:00:00.000Z" }),
        createRecord("malformed-string", "not-an-object"),
        createRecord("malformed-log-images", { createdAt: 123, images: "nope" }),
        createRecord("malformed-log-list", createLog("malformed-log-list", {
            createdAt: "not-a-number",
            title: "", prompt: "   ", model: undefined,
            images: [
                null, 5, { storageKey: 7 }, { storageKey: "   " },
                { id: "sparse", storageKey: "image:sparse", width: 0, height: -5, bytes: 0, mimeType: "", durationMs: 1 },
            ],
        })),
        createRecord("out-of-range-created-at", createLog("out-of-range-created-at", {
            createdAt: 1e20,
            images: [{ id: "x1", storageKey: "image:out-of-range", width: 10, height: 10, bytes: 1, mimeType: "image/png", durationMs: 1 }],
        })),
        createRecord("", createLog("empty-record-key", {
            images: [{ id: "x2", storageKey: "image:missing-record-key", width: 10, height: 10, bytes: 1, mimeType: "image/png", durationMs: 1 }],
        })),
    ];
    const assets = [
        { kind: "image", id: "asset-no-key", title: "No key", data: {} },
        { kind: "image", id: "asset-empty-key", data: { storageKey: "   " } },
        { kind: "video", id: "video", data: { storageKey: "image:video-asset", mimeType: "image/png" } },
        { kind: "image", id: "asset-bad-data", data: null },
        null, "asset-string", 42,
        { kind: "image", id: "asset-valid", title: "Asset with date", source: "Upload", createdAt: "2026-02-02T00:00:00.000Z",
            data: { storageKey: "image:lib-valid", width: 10, height: 10, bytes: 1, mimeType: "image/png" } },
    ] as unknown as GalleryLibraryAsset[];
    const items = collectGalleryImages({ projects, imageRecords: logs, assets, images: [] });
    const byKey = new Map(items.map((item) => [item.storageKey, item]));
    assert.deepEqual([...byKey.keys()].sort(), [
        "image:date-normalized", "image:epoch-fallback", "image:lib-valid", "image:out-of-range",
        "image:sparse", "image:survives", "image:updated-fallback",
    ]);
    assert.equal(byKey.get("image:updated-fallback")?.createdAt, "2025-03-04T05:06:07.000Z");
    assert.equal(byKey.get("image:updated-fallback")?.origin, "generated");
    assert.equal(byKey.get("image:date-normalized")?.createdAt, "2026-02-03T00:00:00.000Z");
    assert.equal(byKey.get("image:epoch-fallback")?.createdAt, GALLERY_EPOCH);
    assert.equal(byKey.get("image:out-of-range")?.createdAt, GALLERY_EPOCH);
    assert.equal(byKey.get("image:sparse")?.createdAt, GALLERY_EPOCH);
    assert.deepEqual(byKey.get("image:sparse"), {
        id: "image:sparse", storageKey: "image:sparse", title: null, prompt: null, model: null,
        origin: "generated", source: "create", generationType: null, createdAt: GALLERY_EPOCH,
        width: null, height: null, bytes: 0, mimeType: null, project: null, node: null,
    });
    assert.deepEqual(byKey.get("image:lib-valid"), {
        id: "image:lib-valid", storageKey: "image:lib-valid", title: "Asset with date", prompt: null, model: null,
        origin: "uploaded", source: "library", generationType: null, createdAt: "2026-02-02T00:00:00.000Z",
        width: 10, height: 10, bytes: 1, mimeType: "image/png", project: null, node: null,
    });
    assert.equal(byKey.get("image:survives")?.title, "Still valid");
    assert.equal(byKey.get("image:survives")?.origin, "generated");
    assert.deepEqual(collectGalleryImages({ projects: [], imageRecords: [] }), []);
});

test("parseGalleryQuery applies defaults and rejects invalid limits, sorts, origins and cursors", () => {
    assert.deepEqual(parseGalleryQuery({}), { limit: 24, cursor: null, q: null, project: null, origin: "all", sort: "newest" });
    assert.deepEqual(parseGalleryQuery({ limit: "60", sort: "oldest", q: "  Fox  ", project: " all ", origin: " generated " }),
        { limit: 60, cursor: null, q: "Fox", project: null, origin: "generated", sort: "oldest" });
    assert.deepEqual(parseGalleryQuery({ project: "", q: "   ", origin: "" }), { limit: 24, cursor: null, q: null, project: null, origin: "all", sort: "newest" });
    assert.equal(parseGalleryQuery({ project: "create" }).project, "create");
    assert.equal(parseGalleryQuery({ project: "unassigned" }).project, "unassigned");
    assert.equal(parseGalleryQuery({ project: " p1 " }).project, "p1");
    assert.equal(parseGalleryQuery({ origin: "all" }).origin, "all");
    assert.equal(parseGalleryQuery({ origin: "uploaded" }).origin, "uploaded");
    assert.equal(parseGalleryQuery({ origin: "unknown" }).origin, "unknown");
    assert.equal(parseGalleryQuery({ limit: 12 }).limit, 12);

    const invalidQueries: unknown[] = [
        { limit: "0" }, { limit: "-1" }, { limit: "61" }, { limit: "24.5" }, { limit: "abc" }, { limit: "" }, { limit: "1e2" }, { limit: " 24" },
        { limit: ["24", "24"] }, { limit: 0 }, { limit: 61 }, { limit: 2.5 }, { limit: Number.NaN }, { limit: null },
        { sort: "newestest" }, { sort: "Newest" }, { sort: "" }, { sort: ["newest"] },
        { q: ["a"] }, { project: ["p1"] }, { q: { nested: "x" } },
        { origin: "sideways" }, { origin: "Generated" }, { origin: ["all"] }, { origin: 5 }, { origin: null }, { origin: {} },
    ];
    for (const raw of invalidQueries) {
        assert.throws(
            () => parseGalleryQuery(raw as Record<string, unknown>),
            (error: unknown) => error instanceof GalleryQueryError && error.code === "GALLERY_INVALID_QUERY",
            JSON.stringify(raw),
        );
    }

    const items = [makeItem("a", { createdAt: iso(1000) }), makeItem("b", { createdAt: iso(2000) })];
    const newestCursor = queryGalleryImages(items, { limit: 1 }).nextCursor;
    assert.ok(newestCursor);
    const parsed = parseGalleryQuery({ cursor: newestCursor });
    assert.equal(parsed.cursor, newestCursor);
    assert.deepEqual(queryGalleryImages(items, parsed).items.map((item) => item.storageKey), ["a"]);

    const encoded = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
    const invalidCursors: unknown[] = [
        "", "!!!", "bm90IGpzb24", encoded({ t: "1", k: "a", s: "newest" }), encoded({ t: 1.5, k: "a", s: "newest" }),
        encoded({ t: 1, k: "", s: "newest" }), encoded({ t: 1, k: "a", s: "sideways" }), encoded({ t: 1, k: "a" }),
        Buffer.from("not json", "utf8").toString("base64url"), Buffer.from("{", "utf8").toString("base64url"),
        ["x"], 5,
    ];
    for (const cursor of invalidCursors) {
        assert.throws(
            () => parseGalleryQuery({ cursor } as Record<string, unknown>),
            (error: unknown) => error instanceof GalleryQueryError && error.code === "GALLERY_INVALID_CURSOR",
            String(cursor),
        );
    }
    assert.throws(
        () => parseGalleryQuery({ cursor: newestCursor, sort: "oldest" }),
        (error: unknown) => error instanceof GalleryQueryError && error.code === "GALLERY_INVALID_CURSOR",
    );
    assert.throws(() => queryGalleryImages(items, { limit: 0 }), (error: unknown) => error instanceof GalleryQueryError && error.code === "GALLERY_INVALID_QUERY");
    assert.throws(() => queryGalleryImages(items, { sort: "sideways" as GalleryQuery["sort"] }), (error: unknown) => error instanceof GalleryQueryError && error.code === "GALLERY_INVALID_QUERY");
    assert.throws(() => queryGalleryImages(items, { origin: "sideways" as GalleryQuery["origin"] }), (error: unknown) => error instanceof GalleryQueryError && error.code === "GALLERY_INVALID_QUERY");
    assert.throws(() => queryGalleryImages(items, { cursor: "bad" }), (error: unknown) => error instanceof GalleryQueryError && error.code === "GALLERY_INVALID_CURSOR");
    assert.throws(() => queryGalleryImages(items, { cursor: newestCursor, sort: "oldest" }), (error: unknown) => error instanceof GalleryQueryError && error.code === "GALLERY_INVALID_CURSOR");
});

test("queryGalleryImages searches title/prompt/project title and filters project, unassigned and origin", () => {
    const items = [
        makeItem("a", { title: "Sunset Fox", prompt: "mountain lake", project: { id: "p1", title: "Travel" }, origin: "generated", createdAt: iso(1000) }),
        makeItem("b", { title: "Cat", prompt: "FOX in snow", project: { id: "p2", title: "Winter" }, origin: "uploaded", createdAt: iso(2000) }),
        makeItem("c", { title: null, prompt: null, project: { id: "p3", title: "Fox Valley" }, origin: "unknown", createdAt: iso(3000) }),
        makeItem("d", { title: "Dog", prompt: "nothing", project: { id: "p1", title: "Travel" }, origin: "unknown", createdAt: iso(4000) }),
        makeItem("e", {
            title: "Create Fox", prompt: "space", source: "create", origin: "generated", generationType: null,
            project: null, node: null, createdAt: iso(5000),
        }),
        makeItem("f", {
            title: "Library Upload", prompt: null, source: "library", origin: "uploaded", generationType: null,
            project: null, node: null, createdAt: iso(6000),
        }),
        makeItem("g", {
            title: "Orphan", prompt: null, source: "storage", origin: "unknown", generationType: null,
            project: null, node: null, createdAt: iso(7000),
        }),
    ];
    const keys = (query: Partial<GalleryQuery>) => queryGalleryImages(items, query).items.map((item) => item.storageKey);
    assert.deepEqual(keys({ q: " fox " }), ["e", "c", "b", "a"]);
    assert.deepEqual(keys({ q: "FOX" }), ["e", "c", "b", "a"]);
    assert.deepEqual(keys({ q: "travel" }), ["d", "a"]);
    assert.deepEqual(keys({ q: "library" }), ["f"]);
    assert.deepEqual(keys({ q: "   " }), ["g", "f", "e", "d", "c", "b", "a"]);
    assert.deepEqual(keys({ project: "p1" }), ["d", "a"]);
    assert.deepEqual(keys({ project: "p2" }), ["b"]);
    assert.deepEqual(keys({ project: "create" }), ["e"]);
    assert.deepEqual(keys({ project: "unassigned" }), ["g", "f", "e"]);
    assert.deepEqual(keys({ project: "all" }), ["g", "f", "e", "d", "c", "b", "a"]);
    assert.deepEqual(keys({ origin: "generated" }), ["e", "a"]);
    assert.deepEqual(keys({ origin: "uploaded" }), ["f", "b"]);
    assert.deepEqual(keys({ origin: "unknown" }), ["g", "d", "c"]);
    assert.deepEqual(keys({ origin: "all" }), ["g", "f", "e", "d", "c", "b", "a"]);
    assert.deepEqual(keys({ project: "unassigned", origin: "uploaded" }), ["f"]);
    assert.deepEqual(keys({ project: "create", q: "space" }), ["e"]);
    assert.deepEqual(keys({ project: "p1", q: "space" }), []);
    assert.deepEqual(keys({ project: "p1", origin: "unknown" }), ["d"]);
    assert.deepEqual(queryGalleryImages(items, { project: "missing" }), { items: [], nextCursor: null, total: 0 });
    assert.deepEqual(queryGalleryImages([], {}), { items: [], nextCursor: null, total: 0 });
});

test("queryGalleryImages sorts newest/oldest with storageKey tie-breaker and paginates without duplicates or gaps", () => {
    const items = [
        makeItem("k-b", { createdAt: iso(2000) }),
        makeItem("k-d", { createdAt: iso(3000) }),
        makeItem("k-f", { createdAt: iso(1000) }),
        makeItem("k-a", { createdAt: iso(2000) }),
        makeItem("k-e", { createdAt: iso(1000) }),
        makeItem("k-c", { createdAt: iso(2000) }),
    ];
    const newest = ["k-d", "k-a", "k-b", "k-c", "k-e", "k-f"];
    const oldest = ["k-e", "k-f", "k-a", "k-b", "k-c", "k-d"];
    assert.deepEqual(queryGalleryImages(items, { sort: "newest" }).items.map((item) => item.storageKey), newest);
    assert.deepEqual(queryGalleryImages(items, { sort: "oldest" }).items.map((item) => item.storageKey), oldest);

    for (const sort of ["newest", "oldest"] as const) {
        const expected = sort === "newest" ? newest : oldest;
        for (const limit of [1, 2, 3, 5]) {
            const collected: string[] = [];
            let cursor: string | null = null;
            let pages = 0;
            do {
                const parsed = parseGalleryQuery({ limit: String(limit), sort, ...(cursor !== null && { cursor }) });
                const page = queryGalleryImages(items, parsed);
                assert.equal(page.total, 6, `${sort}/${limit} total`);
                assert.ok(page.items.length <= limit);
                collected.push(...page.items.map((item) => item.storageKey));
                cursor = page.nextCursor;
                pages += 1;
                assert.ok(pages <= 7, "pagination must terminate");
            } while (cursor !== null);
            assert.deepEqual(collected, expected, `${sort}/${limit}`);
            assert.equal(new Set(collected).size, expected.length, `${sort}/${limit} duplicates`);
        }
    }
    const exactEnd = queryGalleryImages(items, { limit: 3 });
    assert.deepEqual(exactEnd.items.map((item) => item.storageKey), ["k-d", "k-a", "k-b"]);
    assert.ok(exactEnd.nextCursor);
    const lastPage = queryGalleryImages(items, { cursor: exactEnd.nextCursor, limit: 3 });
    assert.deepEqual(lastPage.items.map((item) => item.storageKey), ["k-c", "k-e", "k-f"]);
    assert.equal(lastPage.nextCursor, null);
    assert.equal(lastPage.total, 6);

    const first = queryGalleryImages(items, { limit: 1 });
    assert.deepEqual(first.items.map((item) => item.storageKey), ["k-d"]);
    const withoutFirst = items.filter((item) => item.storageKey !== "k-d");
    const continued = queryGalleryImages(withoutFirst, { limit: 2, cursor: first.nextCursor });
    assert.deepEqual(continued.items.map((item) => item.storageKey), ["k-a", "k-b"]);
    assert.equal(continued.total, 5);

    const beyond = queryGalleryImages([makeItem("newer", { createdAt: iso(4000) })], { cursor: exactEnd.nextCursor });
    assert.deepEqual(beyond, { items: [], nextCursor: null, total: 1 });
});

test("FsStorage.listImageAssets lists only image/* originals, keeps missing binaries and tolerates corrupt metadata", async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-gallery-assets-"));
    const storage = await FsStorage.open(directory);
    t.after(async () => {
        await storage.close();
        await rm(directory, { recursive: true, force: true });
    });
    await storage.saveAsset("images", "alpha", Readable.from(Buffer.from("hello")), "image/png", "test");
    const alphaDate = new Date("2026-02-03T04:05:06.000Z");
    await utimes(path.join(directory, "assets/images/alpha.png"), alphaDate, alphaDate);
    await storage.saveAsset("images", "image:pair", Readable.from(Buffer.from("hello!")), "image/jpeg", "test");
    await storage.saveAsset("images", "upper", Readable.from(Buffer.from("HELLO")), "IMAGE/PNG", "test");
    await storage.saveAsset("images", "doc", Readable.from(Buffer.from("PDF")), "application/pdf", "test");
    await storage.saveAsset("images", "broken", Readable.from(Buffer.from("BRK")), "image/webp", "test");
    await rm(path.join(directory, "assets/images/broken.webp"));
    await storage.saveAsset("previews", "preview-only", Readable.from(Buffer.from("PV")), "image/png", "test");
    await storage.saveAsset("media", "media-only", Readable.from(Buffer.from("MV")), "image/png", "test");
    await writeFile(path.join(directory, "assets/images/corrupt.json"), "{not json");
    await writeFile(path.join(directory, "assets/images/malformed.json"), JSON.stringify([1, 2, 3]));
    await writeFile(path.join(directory, "assets/images/missing-mime.json"), JSON.stringify({ key: "missing-mime", value: {} }));
    await writeFile(path.join(directory, "assets/images/bad-mime.json"), JSON.stringify({ key: "bad-mime", value: { mime: 7 } }));

    const before = await snapshotDirectory(directory);
    const assets = await storage.listImageAssets();
    const after = await snapshotDirectory(directory);
    assert.deepEqual(after, before, "listImageAssets must be read-only");

    const byKey = new Map(assets.map((asset) => [asset.storageKey, asset]));
    assert.deepEqual([...byKey.keys()].sort(), ["alpha", "broken", "image:pair", "upper"]);
    assert.deepEqual(byKey.get("alpha"), { storageKey: "alpha", mimeType: "image/png", bytes: 5, createdAt: "2026-02-03T04:05:06.000Z" });
    assert.equal(byKey.get("image:pair")?.mimeType, "image/jpeg");
    assert.equal(byKey.get("image:pair")?.bytes, 6);
    assert.match(byKey.get("image:pair")?.createdAt ?? "", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.deepEqual(byKey.get("broken"), { storageKey: "broken", mimeType: "image/webp", bytes: null, createdAt: null });
    assert.equal(byKey.get("upper")?.mimeType, "IMAGE/PNG");
    assert.equal(byKey.get("upper")?.bytes, 5);
    assert.equal(byKey.has("doc"), false);
    assert.equal(byKey.has("preview-only"), false);
    assert.equal(byKey.has("media-only"), false);
    assert.equal(byKey.has("corrupt"), false);
    assert.equal(byKey.has("missing-mime"), false);
    assert.equal(byKey.has("bad-mime"), false);
});

async function startApp(t: TestContext, options: { auth?: AuthService } = {}) {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-gallery-"));
    const storage = await FsStorage.open(directory);
    const tasks = new ModelTasks(storage);
    await tasks.ready;
    const app = createCanvasHttpApp({ url: "http://127.0.0.1" }, new CanvasSession(), {
        storage, tasks, ...(options.auth && { auth: options.auth }),
    });
    const server: Server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    t.after(async () => {
        server.closeAllConnections();
        const closed = Promise.withResolvers<void>();
        server.close(() => closed.resolve());
        await closed.promise;
        await tasks.close();
        await storage.close();
        await rm(directory, { recursive: true, force: true });
    });
    return { directory, storage, port, base: `http://127.0.0.1:${port}` };
}

async function seedGallery(storage: FsStorage) {
    await storage.save("projects", "project-one", projectDoc("project-one", {
        title: "Project One", createdAt: "2026-01-02T00:00:00.000Z", updatedAt: "2026-06-01T00:00:00.000Z",
        nodes: [
            canvasNode({ id: "node-gen", title: "Hero", metadata: {
                generationType: "generation", prompt: "A red fox", model: "model-a",
                images: [
                    imageSlot("slot-1", "image:canvas-one", { naturalWidth: 800, naturalHeight: 600, bytes: 5555, mimeType: "image/png" }),
                    imageSlot("slot-2", undefined, { status: "error" }),
                ],
                storageKey: "image:canvas-one", naturalWidth: 800, naturalHeight: 600, bytes: 5555, mimeType: "image/png",
            } }),
            canvasNode({ id: "node-upload", title: "Upload", metadata: {
                prompt: "Upload", storageKey: "image:uploaded", naturalWidth: 100, naturalHeight: 100, bytes: 10, mimeType: "image/png", fileName: "photo.png",
            } }),
            canvasNode({ id: "node-legacy", title: "Crop", metadata: {
                prompt: "crop", images: [imageSlot("slot-legacy", "image:legacy")],
            } }),
        ],
    }), "test");
    await storage.save("projects", "project-two", projectDoc("project-two", {
        title: "Second Project", createdAt: "2026-01-04T00:00:00.000Z", updatedAt: "2026-01-04T00:00:00.000Z",
        nodes: [canvasNode({ id: "node-two", title: "Canvas winner", metadata: {
            generationType: "edit", prompt: "Canvas prompt", model: "model-canvas",
            images: [
                imageSlot("slot-two", "image:create-shared", { naturalWidth: 640, naturalHeight: 480, bytes: 2345, mimeType: "image/png" }),
                imageSlot("slot-weird", "image:weird/key", { naturalWidth: 300, naturalHeight: 200, bytes: 111, mimeType: "image/webp" }),
            ],
        } })],
    }), "test");
    await storage.save("projects", "project-deleted", projectDoc("project-deleted", {
        title: "Deleted Project", createdAt: "2026-01-05T00:00:00.000Z",
        nodes: [
            canvasNode({ id: "node-deleted", metadata: { generationType: "generation", storageKey: "image:deleted" } }),
            canvasNode({ id: "node-tombstoned", metadata: { generationType: "generation", storageKey: "tombstoned-binary" } }),
        ],
    }), "test");
    await storage.deleteProject("project-deleted", {}, "test");
    await storage.save("imageRecords", "log-create", createLog("log-create", {
        createdAt: Date.parse("2026-01-03T00:00:00.000Z"), title: "Create log", prompt: "From create", model: "model-create",
        images: [
            { id: "c1", storageKey: "image:create-only", width: 320, height: 240, bytes: 1234, mimeType: "image/jpeg", durationMs: 1 },
            { id: "c2", storageKey: "image:create-shared", width: 100, height: 100, bytes: 100, mimeType: "image/png", durationMs: 1 },
            { id: "c3", dataUrl: "https://example.com/external.png", width: 100, height: 100, bytes: 0, mimeType: "image/png", durationMs: 1 },
        ],
    }), "test");
    await storage.save("imageRecords", "log-deleted", createLog("log-deleted", {
        images: [{ id: "d1", storageKey: "image:deleted-log", width: 10, height: 10, bytes: 1, mimeType: "image/png", durationMs: 1 }],
    }), "test");
    await storage.save("imageRecords", "log-deleted", null, "test");
    await storage.save("library", "state", {
        state: {
            assets: [
                { kind: "image", id: "asset-lib-generated", title: "Library generated", source: "Generation",
                    createdAt: "2026-01-06T00:00:00.000Z", metadata: { prompt: "Lib prompt", model: "lib-model" },
                    data: { storageKey: "lib-generated", width: 200, height: 100, bytes: 50, mimeType: "image/webp" } },
                { kind: "image", id: "asset-lib-uploaded", title: "Library upload", source: "Upload",
                    createdAt: "2026-01-07T00:00:00.000Z",
                    data: { storageKey: "lib-uploaded", width: 80, height: 60, bytes: 20, mimeType: "image/png" } },
                { kind: "image", id: "asset-upload-merge", title: "Library upload duplicate", source: "Upload",
                    createdAt: "2026-01-01T00:00:00.000Z",
                    data: { storageKey: "image:uploaded", width: 999, height: 999, bytes: 999, mimeType: "image/webp" } },
                { kind: "image", id: "asset-prompt-cover", title: "Prompt cover", source: "Photography",
                    createdAt: "2026-01-08T00:00:00.000Z", metadata: { source: "prompt-library", cover: true },
                    data: { storageKey: "lib-cover", width: 64, height: 64, bytes: 8, mimeType: "image/png" } },
                { kind: "image", id: "asset-external", title: "External", source: "Generation",
                    data: { url: "https://example.com/external.png" } },
                { kind: "video", id: "asset-video", title: "Video", data: { storageKey: "lib-video", mimeType: "image/png" } },
            ],
            folders: [],
        },
        version: 0,
    }, "test");

    const imageDate = (key: string, extension: string, date: string) =>
        utimes(path.join(storage.directory, "assets/images", `${key}.${extension}`), new Date(date), new Date(date));
    await storage.saveAsset("images", "orphan-binary", Readable.from(Buffer.from("ORPHAN")), "image/png", "test");
    await imageDate("orphan-binary", "png", "2026-01-09T00:00:00.000Z");
    await storage.saveAsset("images", "tombstoned-binary", Readable.from(Buffer.from("TOMB")), "image/jpeg", "test");
    await imageDate("tombstoned-binary", "jpg", "2026-01-10T00:00:00.000Z");
    await storage.saveAsset("images", "broken-binary", Readable.from(Buffer.from("BROKEN")), "image/png", "test");
    await rm(path.join(storage.directory, "assets/images/broken-binary.png"));
    await storage.saveAsset("images", "doc-binary", Readable.from(Buffer.from("PDF")), "application/pdf", "test");
    await storage.saveAsset("images", "image:create-shared", Readable.from(Buffer.from("DUPLICATE")), "image/png", "test");
    await storage.saveAsset("previews", "preview-only", Readable.from(Buffer.from("PREVIEW")), "image/png", "test");
    await storage.saveAsset("media", "media-only", Readable.from(Buffer.from("MEDIA")), "image/png", "test");
}

async function snapshotDirectory(directory: string) {
    const entries: Record<string, string> = {};
    async function visit(current: string, prefix: string) {
        for (const child of await readdir(current, { withFileTypes: true })) {
            const relative = prefix ? `${prefix}/${child.name}` : child.name;
            const full = path.join(current, child.name);
            if (child.isDirectory()) await visit(full, relative);
            else entries[relative] = (await readFile(full)).toString("base64");
        }
    }
    await visit(directory, "");
    return entries;
}

test("GET /api/gallery returns authenticated, same-origin JSON across all sources with API URLs and query handling", async (t) => {
    const { directory, storage, base, port } = await startApp(t);
    await seedGallery(storage);
    const before = await snapshotDirectory(directory);

    const full = await fetch(`${base}/api/gallery`, { headers: { accept: "application/json" } });
    assert.equal(full.status, 200);
    assert.equal(full.headers.get("cache-control"), "no-store");
    assert.equal(full.headers.get("x-frame-options"), "DENY");
    const body = await full.json() as { items: Array<GalleryImageItem & { imageUrl: string; previewUrl: string }>; nextCursor: string | null; total: number };
    assert.deepEqual(Object.keys(body).sort(), ["items", "nextCursor", "total"]);
    assert.equal(body.total, 12);
    assert.equal(body.nextCursor, null);
    const expectedOrder = SEEDED_GALLERY_KEYS;
    assert.deepEqual(body.items.map((item) => item.storageKey), expectedOrder);
    const byKey = new Map(body.items.map((item) => [item.storageKey, item]));
    assert.deepEqual(byKey.get("image:create-shared"), {
        id: "image:create-shared", storageKey: "image:create-shared", title: "Create log", prompt: "From create", model: "model-create",
        origin: "generated", source: "canvas", generationType: "edit", createdAt: "2026-01-03T00:00:00.000Z",
        width: 640, height: 480, bytes: 2345, mimeType: "image/png",
        project: { id: "project-two", title: "Second Project" }, node: { id: "node-two", title: "Canvas winner" },
        imageUrl: "/api/assets/images/image%3Acreate-shared", previewUrl: "/api/assets/previews/image%3Acreate-shared",
    });
    assert.deepEqual(byKey.get("image:weird/key"), {
        id: "image:weird/key", storageKey: "image:weird/key", title: "Canvas winner", prompt: "Canvas prompt", model: "model-canvas",
        origin: "generated", source: "canvas", generationType: "edit", createdAt: "2026-01-04T00:00:00.000Z",
        width: 300, height: 200, bytes: 111, mimeType: "image/webp",
        project: { id: "project-two", title: "Second Project" }, node: { id: "node-two", title: "Canvas winner" },
        imageUrl: "/api/assets/images/image%3Aweird%2Fkey", previewUrl: "/api/assets/previews/image%3Aweird%2Fkey",
    });
    assert.deepEqual(byKey.get("image:create-only"), {
        id: "image:create-only", storageKey: "image:create-only", title: "Create log", prompt: "From create", model: "model-create",
        origin: "generated", source: "create", generationType: null, createdAt: "2026-01-03T00:00:00.000Z",
        width: 320, height: 240, bytes: 1234, mimeType: "image/jpeg", project: null, node: null,
        imageUrl: "/api/assets/images/image%3Acreate-only", previewUrl: "/api/assets/previews/image%3Acreate-only",
    });
    assert.deepEqual(byKey.get("image:uploaded"), {
        id: "image:uploaded", storageKey: "image:uploaded", title: "Upload", prompt: "Upload", model: null,
        origin: "uploaded", source: "canvas", generationType: null, createdAt: "2026-01-01T00:00:00.000Z",
        width: 100, height: 100, bytes: 10, mimeType: "image/png",
        project: { id: "project-one", title: "Project One" }, node: { id: "node-upload", title: "Upload" },
        imageUrl: "/api/assets/images/image%3Auploaded", previewUrl: "/api/assets/previews/image%3Auploaded",
    });
    assert.deepEqual(byKey.get("image:legacy"), {
        id: "image:legacy", storageKey: "image:legacy", title: "Crop", prompt: "crop", model: null,
        origin: "unknown", source: "canvas", generationType: null, createdAt: "2026-01-02T00:00:00.000Z",
        width: 512, height: 512, bytes: 1000, mimeType: "image/png",
        project: { id: "project-one", title: "Project One" }, node: { id: "node-legacy", title: "Crop" },
        imageUrl: "/api/assets/images/image%3Alegacy", previewUrl: "/api/assets/previews/image%3Alegacy",
    });
    assert.deepEqual(byKey.get("lib-generated"), {
        id: "lib-generated", storageKey: "lib-generated", title: "Library generated", prompt: "Lib prompt", model: "lib-model",
        origin: "generated", source: "library", generationType: null, createdAt: "2026-01-06T00:00:00.000Z",
        width: 200, height: 100, bytes: 50, mimeType: "image/webp", project: null, node: null,
        imageUrl: "/api/assets/images/lib-generated", previewUrl: "/api/assets/previews/lib-generated",
    });
    assert.deepEqual(byKey.get("lib-cover"), {
        id: "lib-cover", storageKey: "lib-cover", title: "Prompt cover", prompt: null, model: null,
        origin: "unknown", source: "library", generationType: null, createdAt: "2026-01-08T00:00:00.000Z",
        width: 64, height: 64, bytes: 8, mimeType: "image/png", project: null, node: null,
        imageUrl: "/api/assets/images/lib-cover", previewUrl: "/api/assets/previews/lib-cover",
    });
    assert.deepEqual(byKey.get("orphan-binary"), {
        id: "orphan-binary", storageKey: "orphan-binary", title: null, prompt: null, model: null,
        origin: "unknown", source: "storage", generationType: null, createdAt: "2026-01-09T00:00:00.000Z",
        width: null, height: null, bytes: 6, mimeType: "image/png", project: null, node: null,
        imageUrl: "/api/assets/images/orphan-binary", previewUrl: "/api/assets/previews/orphan-binary",
    });
    assert.deepEqual(byKey.get("tombstoned-binary"), {
        id: "tombstoned-binary", storageKey: "tombstoned-binary", title: null, prompt: null, model: null,
        origin: "unknown", source: "storage", generationType: null, createdAt: "2026-01-10T00:00:00.000Z",
        width: null, height: null, bytes: 4, mimeType: "image/jpeg", project: null, node: null,
        imageUrl: "/api/assets/images/tombstoned-binary", previewUrl: "/api/assets/previews/tombstoned-binary",
    });
    assert.deepEqual(byKey.get("broken-binary"), {
        id: "broken-binary", storageKey: "broken-binary", title: null, prompt: null, model: null,
        origin: "unknown", source: "storage", generationType: null, createdAt: GALLERY_EPOCH,
        width: null, height: null, bytes: null, mimeType: "image/png", project: null, node: null,
        imageUrl: "/api/assets/images/broken-binary", previewUrl: "/api/assets/previews/broken-binary",
    });
    for (const excluded of [
        "image:deleted", "image:deleted-log", "lib-video", "asset-upload-merge", "doc-binary", "preview-only", "media-only",
    ]) assert.equal(byKey.has(excluded), false, excluded);

    const listing = async (query: string) => {
        const response = await fetch(`${base}/api/gallery?${query}`);
        assert.equal(response.status, 200, query);
        return await response.json() as { items: Array<{ storageKey: string }>; nextCursor: string | null; total: number };
    };
    const createOnly = await listing("project=create");
    assert.deepEqual(createOnly.items.map((item) => item.storageKey), ["image:create-only"]);
    assert.equal(createOnly.total, 1);
    const projectOne = await listing("project=project-one");
    assert.deepEqual(projectOne.items.map((item) => item.storageKey), ["image:canvas-one", "image:legacy", "image:uploaded"]);
    assert.equal(projectOne.total, 3);
    const projectTwo = await listing("project=project-two");
    assert.deepEqual(projectTwo.items.map((item) => item.storageKey), ["image:weird/key", "image:create-shared"]);
    assert.equal(projectTwo.total, 2);
    const unassigned = await listing("project=unassigned");
    assert.deepEqual(unassigned.items.map((item) => item.storageKey), [
        "tombstoned-binary", "orphan-binary", "lib-cover", "lib-uploaded", "lib-generated", "image:create-only", "broken-binary",
    ]);
    assert.equal(unassigned.total, 7);
    const generated = await listing("origin=generated");
    assert.deepEqual(generated.items.map((item) => item.storageKey), ["lib-generated", "image:weird/key", "image:create-only", "image:create-shared", "image:canvas-one"]);
    assert.equal(generated.total, 5);
    const uploaded = await listing("origin=uploaded");
    assert.deepEqual(uploaded.items.map((item) => item.storageKey), ["lib-uploaded", "image:uploaded"]);
    assert.equal(uploaded.total, 2);
    const unknown = await listing("origin=unknown");
    assert.deepEqual(unknown.items.map((item) => item.storageKey), ["tombstoned-binary", "orphan-binary", "lib-cover", "image:legacy", "broken-binary"]);
    assert.equal(unknown.total, 5);
    const unassignedUploaded = await listing("project=unassigned&origin=uploaded");
    assert.deepEqual(unassignedUploaded.items.map((item) => item.storageKey), ["lib-uploaded"]);
    assert.equal(unassignedUploaded.total, 1);
    const generatedLibrary = await listing("origin=generated&q=library");
    assert.deepEqual(generatedLibrary.items.map((item) => item.storageKey), ["lib-generated"]);
    assert.equal(generatedLibrary.total, 1);
    const search = await listing("q=SECOND");
    assert.deepEqual(search.items.map((item) => item.storageKey), ["image:weird/key", "image:create-shared"]);
    const promptSearch = await listing("q=red%20fox");
    assert.deepEqual(promptSearch.items.map((item) => item.storageKey), ["image:canvas-one"]);
    const librarySearch = await listing("q=library");
    assert.deepEqual(librarySearch.items.map((item) => item.storageKey), ["lib-uploaded", "lib-generated"]);

    const oldest = await listing("sort=oldest&limit=2");
    assert.deepEqual(oldest.items.map((item) => item.storageKey), ["broken-binary", "image:uploaded"]);
    assert.equal(oldest.total, 12);
    assert.ok(oldest.nextCursor);

    const collected: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
        const page = await listing(`limit=1${cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`}`);
        assert.equal(page.total, 12);
        assert.equal(page.items.length, 1);
        collected.push(...page.items.map((item) => item.storageKey));
        cursor = page.nextCursor;
        pages += 1;
        assert.ok(pages <= 13, "pagination must terminate");
    } while (cursor !== null);
    assert.deepEqual(collected, expectedOrder);
    assert.equal(new Set(collected).size, expectedOrder.length);

    const page1 = await listing("limit=1");
    assert.deepEqual(page1.items.map((item) => item.storageKey), ["tombstoned-binary"]);
    assert.ok(page1.nextCursor);
    const page2 = await listing(`limit=1&cursor=${encodeURIComponent(page1.nextCursor)}`);
    assert.deepEqual(page2.items.map((item) => item.storageKey), ["orphan-binary"]);
    assert.equal(page2.total, 12);

    const unknownProject = await listing("project=missing");
    assert.deepEqual(unknownProject, { items: [], nextCursor: null, total: 0 });

    for (const bad of ["limit=0", "limit=61", "limit=24.5", "limit=abc", "sort=sideways", "origin=sideways", "origin=Generated", "origin=all&origin=generated"]) {
        const response = await fetch(`${base}/api/gallery?${bad}`);
        assert.equal(response.status, 400, bad);
        const error = await response.json() as { ok: boolean; error: { code: string; message: string } };
        assert.equal(error.ok, false);
        assert.equal(error.error.code, "GALLERY_INVALID_QUERY", bad);
        assert.equal(typeof error.error.message, "string");
    }
    for (const bad of ["cursor=invalid", `cursor=${encodeURIComponent(page1.nextCursor)}&sort=oldest`]) {
        const response = await fetch(`${base}/api/gallery?${bad}`);
        assert.equal(response.status, 400, bad);
        const error = await response.json() as { ok: boolean; error: { code: string; message: string } };
        assert.equal(error.ok, false);
        assert.equal(error.error.code, "GALLERY_INVALID_CURSOR", bad);
    }

    const ownOrigin = `http://127.0.0.1:${port}`;
    const foreign = await fetch(`${base}/api/gallery`, { headers: { origin: "https://evil.example" } });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.headers.get("access-control-allow-origin"), null);
    assert.equal((await fetch(`${base}/api/gallery`, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
    const sameOrigin = await fetch(`${base}/api/gallery`, { headers: { origin: ownOrigin } });
    assert.equal(sameOrigin.status, 200);
    assert.equal(sameOrigin.headers.get("access-control-allow-origin"), ownOrigin);

    for (const method of ["POST", "PUT", "DELETE"]) {
        const response = await fetch(`${base}/api/gallery`, { method, headers: { origin: ownOrigin, "content-type": "application/json" }, ...(method === "POST" && { body: "{}" }) });
        assert.equal(response.status, 405, method);
        assert.equal(response.headers.get("allow"), "GET");
        const error = await response.json() as { ok: boolean; error: { code: string } };
        assert.equal(error.ok, false);
        assert.equal(error.error.code, "METHOD_NOT_ALLOWED");
    }

    const after = await snapshotDirectory(directory);
    assert.deepEqual(after, before, "gallery requests must not mutate workspace storage");
});

test("GET /api/gallery reads each collection once, serves empty workspaces, and requires authentication", async (t) => {
    const { storage, base } = await startApp(t);
    const empty = await fetch(`${base}/api/gallery`);
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), { items: [], nextCursor: null, total: 0 });

    await seedGallery(storage);
    const originalList = storage.list.bind(storage);
    const listCalls: string[] = [];
    storage.list = async (collection, options) => {
        listCalls.push(collection);
        return originalList(collection, options);
    };
    const originalListImageAssets = storage.listImageAssets.bind(storage);
    let imageAssetCalls = 0;
    storage.listImageAssets = async () => {
        imageAssetCalls += 1;
        return originalListImageAssets();
    };
    const response = await fetch(`${base}/api/gallery?limit=60`);
    assert.equal(response.status, 200);
    const body = await response.json() as { items: unknown[]; total: number };
    assert.equal(body.items.length, 12);
    assert.equal(body.total, 12);
    assert.deepEqual([...listCalls].sort(), ["imageRecords", "projects"]);
    assert.equal(imageAssetCalls, 1);
});

test("GET /api/gallery skips syntactically corrupt record JSON files and returns the intact items", async (t) => {
    const { storage, base } = await startApp(t);
    await seedGallery(storage);
    await writeFile(path.join(storage.directory, "projects/corrupt-project.json"), "{broken");
    await writeFile(path.join(storage.directory, "records/image/corrupt-image-records.json"), "{broken");
    await writeFile(path.join(storage.directory, "assets/images/corrupt-image.json"), "{broken");
    const response = await fetch(`${base}/api/gallery?limit=60`);
    assert.equal(response.status, 200);
    const body = await response.json() as { items: Array<{ storageKey: string }>; nextCursor: string | null; total: number };
    assert.deepEqual(Object.keys(body).sort(), ["items", "nextCursor", "total"]);
    assert.equal(body.total, SEEDED_GALLERY_KEYS.length);
    assert.equal(body.nextCursor, null);
    assert.deepEqual(body.items.map((item) => item.storageKey), SEEDED_GALLERY_KEYS);
    assert.equal(JSON.stringify(body).includes("corrupt"), false);
});

test("GET /api/gallery treats a corrupt asset library state as empty instead of failing", async (t) => {
    const { storage, base } = await startApp(t);
    await seedGallery(storage);
    await writeFile(path.join(storage.directory, "library/state.json"), "{broken");
    const response = await fetch(`${base}/api/gallery?limit=60`);
    assert.equal(response.status, 200);
    const body = await response.json() as { items: Array<{ storageKey: string; title: string | null; origin: string; source: string }>; nextCursor: string | null; total: number };
    assert.equal(body.total, 9);
    assert.equal(body.nextCursor, null);
    assert.deepEqual(body.items.map((item) => item.storageKey), [
        "tombstoned-binary", "orphan-binary", "image:weird/key", "image:create-only", "image:create-shared",
        "image:canvas-one", "image:legacy", "image:uploaded", "broken-binary",
    ]);
    const uploaded = body.items.find((item) => item.storageKey === "image:uploaded");
    assert.equal(uploaded?.title, "Upload");
    assert.equal(uploaded?.origin, "uploaded");
    assert.equal(uploaded?.source, "canvas");
});

test("GET /api/gallery without a session returns 401 JSON and does not leak workspace data", async (t) => {
    const { storage, base } = await startApp(t, { auth: new AuthService({ loopbackBypass: false }) });
    await seedGallery(storage);
    for (const accept of ["application/json", "text/html"]) {
        const response = await fetch(`${base}/api/gallery`, { headers: { accept } });
        assert.equal(response.status, 401, accept);
        const body = await response.json() as { ok: boolean; error: { code: string; message: string } };
        assert.deepEqual(body, { ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required." } });
        assert.equal(JSON.stringify(body).includes("image:canvas-one"), false);
    }
    const post = await fetch(`${base}/api/gallery`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(post.status, 401);
});
