// Deliberate exception to the AGENTS.md test rule: Item #103 explicitly requires gallery UI tests
// (URL state, adapter query/response contracts, and pure lightbox/format helpers).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
    buildGalleryApiSearch,
    GALLERY_ORIGIN_ALL,
    GALLERY_PROJECT_ALL,
    GALLERY_PROJECT_CREATE,
    GALLERY_PROJECT_UNASSIGNED,
    hasActiveGalleryFilters,
    parseHomeSearch,
    updateHomeSearch,
} from "../src/services/gallery/url-state";
import {
    formatGalleryDate,
    formatGalleryDimensions,
    formatGalleryFileSize,
    formatGalleryMime,
    galleryDownloadFilename,
    galleryEmptyState,
    galleryErrorMessage,
    galleryItemPromptExcerpt,
    galleryItemTitle,
    galleryMetaRows,
    galleryOriginLabel,
    gallerySourceDetail,
    galleryThumbnailFit,
    mergeGalleryPages,
    resolveGallerySelection,
    stepGalleryIndex,
} from "../src/services/gallery/format";
import { createHttpGallery, GalleryHttpError } from "../src/services/gallery/http";
import { GalleryAssetError } from "../src/services/gallery/runtime";
import { createBrowserGallery } from "../src/services/gallery/browser";
import { collectGalleryImages, galleryLibraryAssets, GalleryQueryError, GALLERY_EPOCH, queryGalleryImages } from "@infinite-canvas/shared/gallery";
import { assetLibraryKey } from "@infinite-canvas/shared/sync-records";
import { createMemoryCollection } from "./helpers/storage";

type GalleryFixture = {
    id: string;
    storageKey: string;
    title: string | null;
    prompt: string | null;
    model: string | null;
    origin: "generated" | "uploaded" | "unknown";
    source: "canvas" | "create" | "library" | "storage";
    generationType: "generation" | "edit" | null;
    createdAt: string;
    width: number | null;
    height: number | null;
    bytes: number | null;
    mimeType: string | null;
    project: { id: string; title: string } | null;
    node: { id: string; title: string | null } | null;
    imageUrl?: string;
    previewUrl?: string;
};

function makeItem(overrides: Partial<GalleryFixture> = {}): GalleryFixture {
    return {
        id: "image:abc12345",
        storageKey: "image:abc12345",
        title: "Sunset over the bay",
        prompt: "A warm sunset over a quiet bay",
        model: "model-image-1",
        origin: "generated",
        source: "create",
        generationType: "generation",
        createdAt: "2026-03-15T06:07:08.000Z",
        width: 1024,
        height: 768,
        bytes: 2048,
        mimeType: "image/png",
        project: null,
        node: null,
        imageUrl: "/api/assets/images/image%3Aabc12345",
        previewUrl: "/api/assets/previews/image%3Aabc12345",
        ...overrides,
    };
}

type FetchCall = { url: string; init?: RequestInit };

async function withMockFetch<T>(
    handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
    run: (calls: FetchCall[]) => Promise<T>,
): Promise<T> {
    const original = globalThis.fetch;
    const calls: FetchCall[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        calls.push({ url, init });
        return handler(url, init);
    }) as typeof fetch;
    try {
        return await run(calls);
    } finally {
        globalThis.fetch = original;
    }
}

function abortError(): Error {
    const error = new Error("aborted");
    error.name = "AbortError";
    return error;
}

// ---------------------------------------------------------------------------
// URL state
// ---------------------------------------------------------------------------

test("home search defaults omit owned params and keep unknown params", () => {
    assert.deepEqual(parseHomeSearch(""), { mode: "create", query: "", project: "all", origin: "all", sort: "newest" });
    assert.deepEqual(parseHomeSearch("view=gallery&q=%20%20cats%20%26%20dogs%20%20&project=create&origin=uploaded&sort=oldest&utm_source=mail"), {
        mode: "gallery",
        query: "cats & dogs",
        project: "create",
        origin: "uploaded",
        sort: "oldest",
    });
    assert.deepEqual(parseHomeSearch("view=nope&origin=weird&sort=random&project="), {
        mode: "create",
        query: "",
        project: "all",
        origin: "all",
        sort: "newest",
    });
    // Unknown is visible under All; the UI does not offer a separate unknown filter.
    assert.equal(parseHomeSearch("view=gallery&origin=unknown").origin, "all");
});

test("updating home search preserves unknown params and normalizes defaults", () => {
    const gallery = updateHomeSearch("utm=keep&view=create&q=stale&project=create&origin=uploaded&sort=oldest", { mode: "gallery" });
    assert.equal(gallery.get("view"), "gallery");
    assert.equal(gallery.get("q"), "stale");
    assert.equal(gallery.get("project"), "create");
    assert.equal(gallery.get("origin"), "uploaded");
    assert.equal(gallery.get("sort"), "oldest");
    assert.equal(gallery.get("utm"), "keep");

    const withFilters = updateHomeSearch("unknown=1", { mode: "gallery", query: "  dogs  ", project: " unassigned ", origin: "generated", sort: "oldest" });
    assert.equal(withFilters.get("view"), "gallery");
    assert.equal(withFilters.get("q"), "dogs");
    assert.equal(withFilters.get("project"), "unassigned");
    assert.equal(withFilters.get("origin"), "generated");
    assert.equal(withFilters.get("sort"), "oldest");
    assert.equal(withFilters.get("unknown"), "1");

    const cleared = updateHomeSearch(withFilters, { query: "", project: GALLERY_PROJECT_ALL, origin: GALLERY_ORIGIN_ALL, sort: "newest" });
    assert.equal(cleared.get("view"), "gallery");
    assert.equal(cleared.get("q"), null);
    assert.equal(cleared.get("project"), null);
    assert.equal(cleared.get("origin"), null);
    assert.equal(cleared.get("sort"), null);
    assert.equal(cleared.get("unknown"), "1");

    const backToCreate = updateHomeSearch(cleared, { mode: "create" });
    assert.equal(backToCreate.get("view"), null);
    assert.equal(backToCreate.get("unknown"), "1");

    // Round-trip deep links stay stable.
    const state = parseHomeSearch("view=canvas");
    assert.deepEqual(parseHomeSearch(updateHomeSearch("", state)), state);
    assert.deepEqual(parseHomeSearch(updateHomeSearch("", { query: "  spaced  " })), {
        mode: "create",
        query: "spaced",
        project: "all",
        origin: "all",
        sort: "newest",
    });
});

test("active gallery filters cover search, project, and origin but not sort", () => {
    assert.equal(hasActiveGalleryFilters({ query: "", project: "all", origin: "all" }), false);
    assert.equal(hasActiveGalleryFilters({ query: "  ", project: "all", origin: "all" }), false);
    assert.equal(hasActiveGalleryFilters({ query: "cats", project: "all", origin: "all" }), true);
    assert.equal(hasActiveGalleryFilters({ query: "", project: GALLERY_PROJECT_CREATE, origin: "all" }), true);
    assert.equal(hasActiveGalleryFilters({ query: "", project: GALLERY_PROJECT_UNASSIGNED, origin: "all" }), true);
    assert.equal(hasActiveGalleryFilters({ query: "", project: "project-1", origin: "all" }), true);
    assert.equal(hasActiveGalleryFilters({ query: "", project: "all", origin: "uploaded" }), true);
    assert.equal(hasActiveGalleryFilters({ query: "", project: "all", origin: "generated" }), true);
});

test("gallery API search omits defaults and encodes values", () => {
    assert.equal(buildGalleryApiSearch({ limit: 24 }), "limit=24");
    assert.equal(buildGalleryApiSearch({ limit: 24, cursor: null, q: "  ", project: "all", origin: "all", sort: "newest" }), "limit=24");

    const params = new URLSearchParams(buildGalleryApiSearch({
        limit: 10,
        cursor: "cur/+=",
        q: "  cat & dog / ü  ",
        project: "unassigned",
        origin: "uploaded",
        sort: "oldest",
    }));
    assert.equal(params.get("limit"), "10");
    assert.equal(params.get("cursor"), "cur/+=");
    assert.equal(params.get("q"), "cat & dog / ü");
    assert.equal(params.get("project"), "unassigned");
    assert.equal(params.get("origin"), "uploaded");
    assert.equal(params.get("sort"), "oldest");

    const encoded = buildGalleryApiSearch({ limit: 24, q: "cat & dog / ü" });
    assert.ok(!encoded.includes(" "));
    assert.equal(new URLSearchParams(encoded).get("q"), "cat & dog / ü");
    assert.equal(new URLSearchParams(buildGalleryApiSearch({ limit: 24, project: GALLERY_PROJECT_CREATE, origin: "generated" })).get("project"), "create");
    assert.equal(new URLSearchParams(buildGalleryApiSearch({ limit: 24, project: "p/1", origin: "unknown" })).get("origin"), "unknown");
});

// ---------------------------------------------------------------------------
// Formatting and lightbox helpers
// ---------------------------------------------------------------------------

test("format helpers are deterministic and safe for filenames", () => {
    assert.equal(formatGalleryDate("2026-03-15T23:30:00.000Z"), "Mar 15, 2026");
    assert.equal(formatGalleryDate("2026-01-01T00:00:00.000Z"), "Jan 1, 2026");
    assert.equal(formatGalleryDate("1970-01-01T00:00:00.000Z"), "Unknown date");
    assert.equal(formatGalleryDate("not-a-date"), "");
    assert.equal(formatGalleryDate(null), "");

    assert.equal(formatGalleryDimensions(1024, 768), "1024 × 768");
    assert.equal(formatGalleryDimensions(1023.6, 767.4), "1024 × 767");
    assert.equal(formatGalleryDimensions(0, 768), "");
    assert.equal(formatGalleryDimensions(null, 768), "");

    assert.equal(formatGalleryFileSize(512), "512 B");
    assert.equal(formatGalleryFileSize(2048), "2.0 KB");
    assert.equal(formatGalleryFileSize(15 * 1024), "15 KB");
    assert.equal(formatGalleryFileSize(0), "");
    assert.equal(formatGalleryFileSize(undefined), "");

    assert.equal(formatGalleryMime("image/png"), "PNG");
    assert.equal(formatGalleryMime("IMAGE/WEBP"), "WEBP");
    assert.equal(formatGalleryMime("image/svg+xml"), "SVG");
    assert.equal(formatGalleryMime("image/x-custom"), "X-CUSTOM");
    assert.equal(formatGalleryMime(null), "");
});

test("download filenames strip unsafe storage-key characters and derive extensions", () => {
    assert.equal(galleryDownloadFilename({ storageKey: "image:Abc12345", mimeType: "image/png" }), "generated-abc12345.png");
    assert.equal(galleryDownloadFilename({ storageKey: "k-1", mimeType: "image/jpeg" }, "image/webp"), "generated-k-1.webp");
    assert.equal(galleryDownloadFilename({ storageKey: "image:../../evil name", mimeType: "image/png" }).includes(".."), false);
    assert.equal(galleryDownloadFilename({ storageKey: "image:../../evil name", mimeType: "image/png" }).includes("/"), false);
    assert.match(galleryDownloadFilename({ storageKey: "../../..", mimeType: "application/octet-stream" }), /^generated-[a-z0-9_-]+\.png$/);
    assert.match(galleryDownloadFilename({ storageKey: "k-custom", mimeType: "image/x-custom" }), /^generated-k-custom\.xcustom$/);
});

test("origin and source labels reflect generated, uploaded, and unknown items", () => {
    assert.equal(galleryOriginLabel({ origin: "generated", generationType: "generation" }), "Generated");
    assert.equal(galleryOriginLabel({ origin: "generated", generationType: "edit" }), "Generated · Edit");
    assert.equal(galleryOriginLabel({ origin: "generated", generationType: null }), "Generated");
    assert.equal(galleryOriginLabel({ origin: "uploaded", generationType: null }), "Uploaded");
    assert.equal(galleryOriginLabel({ origin: "unknown", generationType: null }), "Unknown");

    const project = { id: "p1", title: "Spring campaign" };
    assert.equal(gallerySourceDetail({ origin: "generated", generationType: "generation", source: "create", project }), "Generated");
    assert.equal(gallerySourceDetail({ origin: "generated", generationType: "generation", source: "create", project: null }), "Generated · Create");
    assert.equal(gallerySourceDetail({ origin: "uploaded", generationType: null, source: "library", project: null }), "Uploaded · Asset library");
    assert.equal(gallerySourceDetail({ origin: "unknown", generationType: null, source: "storage", project: null }), "Unknown · Image storage");
    assert.equal(gallerySourceDetail({ origin: "generated", generationType: "edit", source: "canvas", project: null }), "Generated · Edit");
});

test("lightbox metadata rows include project and node only when linked", () => {
    const linked = makeItem({
        origin: "generated",
        source: "canvas",
        generationType: "edit",
        project: { id: "p1", title: "Spring campaign" },
        node: { id: "node-1", title: "Hero shot" },
    });
    const rows = galleryMetaRows(linked);
    assert.deepEqual(rows.map((row) => row.label), ["Source", "Project", "Node", "Model", "Dimensions", "Format", "Size", "Created"]);
    assert.deepEqual(rows, [
        { label: "Source", value: "Generated · Edit" },
        { label: "Project", value: "Spring campaign" },
        { label: "Node", value: "Hero shot" },
        { label: "Model", value: "model-image-1" },
        { label: "Dimensions", value: "1024 × 768" },
        { label: "Format", value: "PNG" },
        { label: "Size", value: "2.0 KB" },
        { label: "Created", value: "Mar 15, 2026" },
    ]);

    const upload = makeItem({
        title: "Uploaded logo",
        prompt: null,
        model: null,
        origin: "uploaded",
        source: "library",
        generationType: null,
        project: null,
        node: null,
        width: null,
        height: null,
        bytes: null,
        mimeType: null,
        createdAt: "1970-01-01T00:00:00.000Z",
    });
    assert.deepEqual(galleryMetaRows(upload), [
        { label: "Source", value: "Uploaded · Asset library" },
        { label: "Created", value: "Unknown date" },
    ]);

    const nodeWithoutTitle = makeItem({ project: null, node: { id: "orphan-node", title: null }, source: "canvas" });
    assert.ok(galleryMetaRows(nodeWithoutTitle).some((row) => row.label === "Node" && row.value === "orphan-node"));
    assert.equal(galleryMetaRows(makeItem({ project: { id: "p1", title: "" } })).find((row) => row.label === "Project")?.value, "Untitled canvas");
});

test("titles, excerpts, fit, and navigation bounds behave at edges", () => {
    assert.equal(galleryItemTitle({ title: "  Hero  ", prompt: "x" }), "Hero");
    assert.equal(galleryItemTitle({ title: null, prompt: "\n Second line\nThird" }), "Second line");
    assert.equal(galleryItemTitle({ title: " ", prompt: "" }), "Generated image");
    assert.equal(galleryItemPromptExcerpt({ title: "Hero", prompt: "Hero" }), "");
    assert.equal(galleryItemPromptExcerpt({ title: "Hero", prompt: " Other prompt " }), "Other prompt");
    assert.equal(galleryItemPromptExcerpt({ title: null, prompt: "Prompt only" }), "");

    assert.equal(galleryThumbnailFit(1024, 768), "cover");
    assert.equal(galleryThumbnailFit(768, 1024), "contain");
    assert.equal(galleryThumbnailFit(2560, 1024), "contain");
    assert.equal(galleryThumbnailFit(1600, 1000), "cover");
    assert.equal(galleryThumbnailFit(null, null), "cover");

    assert.equal(stepGalleryIndex(0, -1, 3), 0);
    assert.equal(stepGalleryIndex(0, 1, 3), 1);
    assert.equal(stepGalleryIndex(1, 1, 3), 2);
    assert.equal(stepGalleryIndex(2, 1, 3), 2);
    assert.equal(stepGalleryIndex(1, -1, 3), 0);
    assert.equal(stepGalleryIndex(0, 1, 1), 0);
    assert.equal(stepGalleryIndex(0, 1, 0), -1);
    assert.equal(stepGalleryIndex(Number.NaN, 1, 3), 0);

    const first = makeItem({ id: "a", storageKey: "a" });
    const second = makeItem({ id: "b", storageKey: "b" });
    assert.equal(resolveGallerySelection([first, second], "b"), 1);
    assert.equal(resolveGallerySelection([first, second], "missing"), -1);
    assert.equal(resolveGallerySelection([first, second], null), -1);

    const duplicated = makeItem({ id: "a2", storageKey: "a" });
    const merged = mergeGalleryPages([
        { items: [first, second] },
        { items: [duplicated, makeItem({ id: "c", storageKey: "c" })] },
    ]);
    assert.deepEqual(merged.map((item) => item.id), ["a", "b", "c"]);
    assert.deepEqual(mergeGalleryPages([]), []);
    assert.deepEqual(mergeGalleryPages(undefined), []);
});

test("empty-state decision and gallery errors are user-readable", () => {
    assert.equal(galleryEmptyState({ total: 0, itemCount: 0, hasFilters: false }), "empty");
    assert.equal(galleryEmptyState({ total: 0, itemCount: 0, hasFilters: true }), "no-match");
    assert.equal(galleryEmptyState({ total: 4, itemCount: 0, hasFilters: true }), "grid");
    assert.equal(galleryEmptyState({ total: 0, itemCount: 2, hasFilters: false }), "grid");

    assert.equal(galleryErrorMessage(new Error("Sign in required")), "Sign in required");
    assert.match(galleryErrorMessage(new Error("")), /could not be loaded/i);
    assert.match(galleryErrorMessage(abortError()), /could not be loaded/i);
    assert.match(galleryErrorMessage(null), /could not be loaded/i);
});

// ---------------------------------------------------------------------------
// HTTP adapter
// ---------------------------------------------------------------------------

test("http gallery requests limit=24 by default with same-origin credentials and parses pages", async () => {
    const responseItem = makeItem({ origin: "uploaded", source: "library", project: null, node: null });
    const pages = [
        { items: [responseItem], nextCursor: "cursor-1", total: 2 },
        { items: [makeItem({ id: "image:def", storageKey: "image:def", source: "storage", origin: "unknown", imageUrl: "/api/assets/images/image%3Adef", previewUrl: "/api/assets/previews/image%3Adef" })], nextCursor: null, total: 2 },
    ];
    let call = 0;
    await withMockFetch(() => {
        const page = pages[call] ?? pages[pages.length - 1];
        call += 1;
        return new Response(JSON.stringify(page), { status: 200, headers: { "content-type": "application/json" } });
    }, async (calls) => {
        const adapter = createHttpGallery();
        const controller = new AbortController();
        const first = await adapter.list({}, controller.signal);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].url, "/api/gallery?limit=24");
        assert.equal(calls[0].init?.credentials, "same-origin");
        assert.equal(calls[0].init?.signal, controller.signal);
        assert.equal(first.items[0].origin, "uploaded");
        assert.equal(first.items[0].source, "library");
        assert.equal(first.nextCursor, "cursor-1");
        assert.equal(first.total, 2);

        const second = await adapter.list({ cursor: "cursor-1" });
        assert.equal(calls[1].url, "/api/gallery?limit=24&cursor=cursor-1");
        assert.equal(second.nextCursor, null);
        assert.equal(second.items[0].source, "storage");
    });
});

test("http gallery serializes filters, cursor, sort, and omits server defaults", async () => {
    await withMockFetch(() => new Response(JSON.stringify({ items: [], nextCursor: null, total: 0 }), { status: 200 }), async (calls) => {
        const adapter = createHttpGallery();
        await adapter.list({ limit: 24, cursor: null, q: "  ", project: "all", origin: "all", sort: "newest" });
        await adapter.list({ limit: 10, cursor: "cur/1+", q: "cat & dog / ü", project: "unassigned", origin: "uploaded", sort: "oldest" });
        assert.equal(calls[0].url, "/api/gallery?limit=24");
        assert.ok(!calls[1].url.includes(" "));
        const parsed = new URL(calls[1].url, "http://localhost");
        assert.equal(parsed.pathname, "/api/gallery");
        assert.equal(parsed.searchParams.get("limit"), "10");
        assert.equal(parsed.searchParams.get("cursor"), "cur/1+");
        assert.equal(parsed.searchParams.get("q"), "cat & dog / ü");
        assert.equal(parsed.searchParams.get("project"), "unassigned");
        assert.equal(parsed.searchParams.get("origin"), "uploaded");
        assert.equal(parsed.searchParams.get("sort"), "oldest");
    });
});

test("http gallery maps auth, query, server, and network failures to readable errors", async () => {
    const adapter = createHttpGallery();
    const statusCase = async (status: number, body: unknown) => {
        await withMockFetch(() => new Response(body === undefined ? "" : JSON.stringify(body), { status }), async () => {
            await assert.rejects(adapter.list(), (error: unknown) => {
                assert.ok(error instanceof GalleryHttpError);
                assert.equal(error.status, status);
                return true;
            });
        });
    };

    await withMockFetch(() => new Response(JSON.stringify({ ok: false, error: { code: "UNAUTHORIZED", message: "Sign in." } }), { status: 401 }), async () => {
        await assert.rejects(adapter.list(), (error: unknown) => {
            assert.ok(error instanceof GalleryHttpError);
            assert.equal(error.status, 401);
            assert.match(error.message, /session|sign in/i);
            return true;
        });
    });
    await withMockFetch(() => new Response(JSON.stringify({ ok: false, error: { code: "GALLERY_INVALID_CURSOR", message: "The cursor is invalid." } }), { status: 400 }), async () => {
        await assert.rejects(adapter.list(), (error: unknown) => {
            assert.ok(error instanceof GalleryHttpError);
            assert.equal(error.status, 400);
            assert.equal(error.code, "GALLERY_INVALID_CURSOR");
            assert.equal(error.message, "The cursor is invalid.");
            return true;
        });
    });
    await statusCase(500, { ok: false, error: { code: "INTERNAL", message: "stack trace" } });
    await withMockFetch(() => new Response(JSON.stringify({ ok: false, error: { code: "INTERNAL", message: "stack trace" } }), { status: 500 }), async () => {
        await assert.rejects(adapter.list(), (error: unknown) => {
            assert.ok(error instanceof GalleryHttpError);
            assert.match(error.message, /unavailable/i);
            assert.doesNotMatch(error.message, /stack trace/);
            return true;
        });
    });
    await withMockFetch(() => new Response("not json", { status: 200 }), async () => {
        await assert.rejects(adapter.list(), (error: unknown) => {
            assert.ok(error instanceof GalleryHttpError);
            assert.equal(error.code, "GALLERY_INVALID_RESPONSE");
            return true;
        });
    });
    await withMockFetch(() => new Response(JSON.stringify({ items: [makeItem()], nextCursor: null, total: -1 }), { status: 200 }), async () => {
        await assert.rejects(adapter.list(), (error: unknown) => {
            assert.ok(error instanceof GalleryHttpError);
            assert.equal(error.code, "GALLERY_INVALID_RESPONSE");
            return true;
        });
    });
    await withMockFetch(() => { throw new TypeError("fetch failed"); }, async () => {
        await assert.rejects(adapter.list(), (error: unknown) => {
            assert.ok(error instanceof GalleryHttpError);
            assert.equal(error.status, 0);
            assert.match(error.message, /reach|could not/i);
            return true;
        });
    });
    await withMockFetch(() => { throw abortError(); }, async () => {
        const controller = new AbortController();
        controller.abort();
        await assert.rejects(adapter.list({}, controller.signal), (error: unknown) => {
            assert.ok(error instanceof Error);
            assert.equal(error.name, "AbortError");
            assert.equal(error instanceof GalleryHttpError, false);
            return true;
        });
    });
});

test("http gallery thumbnail falls back from preview to original and never swallows aborts", async () => {
    const item = makeItem();
    await withMockFetch(async (url) => {
        if (url === item.previewUrl) return new Response("missing", { status: 404 });
        return new Response(new Blob(["ORIGINAL"], { type: "image/png" }), { status: 200 });
    }, async (calls) => {
        const adapter = createHttpGallery();
        const blob = await adapter.readThumbnail(item);
        assert.equal(await blob.text(), "ORIGINAL");
        assert.deepEqual(calls.map((call) => call.url), [item.previewUrl, item.imageUrl]);
    });

    await withMockFetch(async () => new Response(new Blob(["PREVIEW"], { type: "image/webp" }), { status: 200 }), async (calls) => {
        const adapter = createHttpGallery();
        const blob = await adapter.readThumbnail(item);
        assert.equal(await blob.text(), "PREVIEW");
        assert.deepEqual(calls.map((call) => call.url), [item.previewUrl]);
    });

    await withMockFetch(async () => { throw abortError(); }, async (calls) => {
        const adapter = createHttpGallery();
        const controller = new AbortController();
        controller.abort();
        await assert.rejects(adapter.readThumbnail(item, controller.signal), (error: unknown) => {
            assert.ok(error instanceof Error);
            assert.equal(error.name, "AbortError");
            return true;
        });
        assert.equal(calls.length, 1);
    });

    await withMockFetch(async () => new Response("gone", { status: 410 }), async () => {
        const adapter = createHttpGallery();
        await assert.rejects(adapter.readOriginal(item), (error: unknown) => {
            assert.ok(error instanceof GalleryAssetError);
            return true;
        });
    });
});

// ---------------------------------------------------------------------------
// Browser adapter (pure web)
// ---------------------------------------------------------------------------

function blobOf(label: string, type = "image/png"): Blob {
    return new Blob([label], { type });
}

function canvasProject(id: string, title: string, createdAt: string, nodes: unknown[]) {
    return { schemaVersion: 1, id, title, createdAt, updatedAt: createdAt, nodes, connections: [] };
}

function canvasImageNode(id: string, title: string, metadata: Record<string, unknown>) {
    return { id, type: "image", title, position: { x: 0, y: 0 }, width: 100, height: 100, metadata };
}

function seedGalleryStorage() {
    const projects = new Map<string, unknown>();
    const imageRecords = new Map<string, unknown>();
    const state = new Map<string, unknown>();
    const images = new Map<string, unknown>();
    const previews = new Map<string, unknown>();

    projects.set("p1", canvasProject("p1", "Spring campaign", "2026-03-10T10:00:00.000Z", [
        canvasImageNode("n1", "Hero shot", {
            generationType: "generation",
            prompt: "Lighthouse at dawn",
            model: "model-a",
            images: [{ id: "s1", status: "success", storageKey: "k-gen", naturalWidth: 1024, naturalHeight: 768, bytes: 123456, mimeType: "image/png", content: "" }],
        }),
        canvasImageNode("n2", "Edited hero", {
            generationType: "edit",
            prompt: "Lighthouse at dusk",
            model: "model-b",
            images: [{ id: "s2", status: "success", storageKey: "k-edit", naturalWidth: 512, naturalHeight: 512, bytes: 5000, mimeType: "image/webp", content: "" }],
        }),
        // Legacy crop node without generationType/fileName: included as canvas + unknown origin.
        canvasImageNode("n3", "Legacy crop", {
            images: [{ id: "s3", status: "success", storageKey: "k-legacy", naturalWidth: 64, naturalHeight: 64, bytes: 100, mimeType: "image/png", content: "" }],
        }),
        canvasImageNode("n4", "Shared shot", {
            generationType: "generation",
            prompt: "Canvas prompt",
            model: "canvas-model",
            images: [{ id: "s4", status: "success", storageKey: "k-dup", naturalWidth: 900, naturalHeight: 600, bytes: 3000, mimeType: "image/png", content: "" }],
        }),
    ]));
    projects.set("p-bad", { id: "p-bad", title: "Broken doc" });
    projects.set("p-tombstone", null);

    imageRecords.set("log-create", {
        title: "Create cat",
        prompt: "A cat on a windowsill",
        model: "model-c",
        createdAt: Date.parse("2026-03-12T12:00:00.000Z"),
        images: [
            { storageKey: "k-create", width: 800, height: 600, bytes: 2048, mimeType: "image/png" },
            { dataUrl: "data:image/png;base64,AAAA" },
        ],
    });
    // Same storageKey also appears in a Canvas node: canvas metadata/source wins, still one item.
    imageRecords.set("log-dup", {
        createdAt: Date.parse("2026-03-13T00:00:00.000Z"),
        images: [{ storageKey: "k-dup" }],
    });
    imageRecords.set("log-tombstone", null);
    imageRecords.set("log-bad", 42);
    imageRecords.set("log-no-images", { title: "No images" });

    const library = {
        state: {
            assets: [
                {
                    id: "a-upload", kind: "image", title: "Uploaded logo", coverUrl: "", source: "Upload",
                    createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z",
                    data: { storageKey: "k-upload", width: 640, height: 480, bytes: 4096, mimeType: "image/png" },
                },
                {
                    id: "a-gen", kind: "image", title: "Library gen", coverUrl: "", source: "Generation",
                    createdAt: "2026-03-01T00:00:00.000Z", updatedAt: "2026-03-01T00:00:00.000Z",
                    metadata: { prompt: "Library prompt", model: "model-lib" },
                    generationType: "generation",
                    data: { storageKey: "k-libgen", width: 256, height: 256, bytes: 1024, mimeType: "image/png" },
                },
                {
                    id: "a-dup", kind: "image", title: "Uploaded copy of hero", coverUrl: "", source: "Upload",
                    createdAt: "2026-03-10T10:00:00.000Z", updatedAt: "2026-03-10T10:00:00.000Z",
                    data: { storageKey: "k-gen", width: 10, height: 10, bytes: 1, mimeType: "image/png" },
                },
                {
                    id: "a-missing", kind: "image", title: "Lost upload", coverUrl: "", source: "Import",
                    createdAt: "2026-02-15T00:00:00.000Z", updatedAt: "2026-02-15T00:00:00.000Z",
                    data: { storageKey: "k-missing", width: 300, height: 200, bytes: 999, mimeType: "image/png" },
                },
                {
                    id: "a-prompt", kind: "image", title: "Prompt cover", coverUrl: "", source: "Prompt library",
                    createdAt: "2026-01-05T00:00:00.000Z", updatedAt: "2026-01-05T00:00:00.000Z",
                    metadata: { source: "prompt-library" },
                    data: { storageKey: "k-prompt", width: 50, height: 50, bytes: 50, mimeType: "image/png" },
                },
                {
                    id: "a-url", kind: "image", title: "Remote only", coverUrl: "", source: "Upload",
                    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
                    data: { dataUrl: "https://example.test/x.png", width: 10, height: 10, bytes: 10, mimeType: "image/png" },
                },
                {
                    id: "a-text", kind: "text", title: "Text asset", coverUrl: "", source: "Import",
                    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
                    data: { content: "hello" },
                },
                "not-an-object",
            ],
        },
        version: 0,
    };
    state.set(assetLibraryKey, JSON.stringify(library));

    images.set("k-gen", blobOf("ORIGINAL-k-gen"));
    images.set("k-edit", blobOf("ORIGINAL-k-edit", "image/webp"));
    images.set("k-legacy", blobOf("ORIGINAL-k-legacy"));
    images.set("k-dup", blobOf("ORIGINAL-k-dup"));
    images.set("k-create", blobOf("ORIGINAL-k-create"));
    images.set("k-upload", blobOf("ORIGINAL-k-upload"));
    images.set("k-libgen", blobOf("ORIGINAL-k-libgen"));
    images.set("k-prompt", blobOf("ORIGINAL-k-prompt"));
    images.set("k-orphan", blobOf("ORPHAN-JPG", "image/jpeg"));
    images.set("k-orphan2", blobOf("ORPHAN-WEBP", "image/webp"));
    images.set("k-text", blobOf("NOT-IMAGE", "text/plain"));
    images.set("k-empty-type", blobOf("NO-TYPE", ""));
    images.set("k-junk", "not-a-blob");

    previews.set("k-gen", blobOf("PREVIEW-k-gen", "image/webp"));
    previews.set("k-preview-only", blobOf("PREVIEW-ONLY"));

    const storage = {
        projects: createMemoryCollection(projects),
        imageRecords: createMemoryCollection(imageRecords),
        state: createMemoryCollection(state),
        images: createMemoryCollection(images),
        previews: createMemoryCollection(previews),
    };
    return { storage, projects, imageRecords, state, images };
}

test("browser gallery includes generated, uploaded, project-less, legacy, and orphaned images with dedup", async () => {
    const { storage } = seedGalleryStorage();
    const adapter = createBrowserGallery(storage);
    const page = await adapter.list({ limit: 60 });
    assert.equal(page.total, 11);
    assert.equal(page.nextCursor, null);
    assert.equal(page.items.length, 11);
    const byKey = new Map(page.items.map((item) => [item.storageKey, item]));
    assert.equal(byKey.size, 11);
    assert.deepEqual([...byKey.keys()].sort(), [
        "k-create", "k-dup", "k-edit", "k-gen", "k-legacy", "k-libgen",
        "k-missing", "k-orphan", "k-orphan2", "k-prompt", "k-upload",
    ]);

    const hero = byKey.get("k-gen");
    assert.ok(hero);
    assert.equal(hero.id, "k-gen");
    assert.equal(hero.title, "Hero shot");
    assert.equal(hero.prompt, "Lighthouse at dawn");
    assert.equal(hero.model, "model-a");
    assert.equal(hero.origin, "generated");
    assert.equal(hero.source, "canvas");
    assert.equal(hero.generationType, "generation");
    assert.deepEqual(hero.project, { id: "p1", title: "Spring campaign" });
    assert.deepEqual(hero.node, { id: "n1", title: "Hero shot" });
    assert.equal(hero.width, 1024);
    assert.equal(hero.height, 768);
    assert.equal(hero.bytes, 123456);
    assert.equal(hero.mimeType, "image/png");
    assert.equal(hero.createdAt, "2026-03-10T10:00:00.000Z");

    const edited = byKey.get("k-edit");
    assert.ok(edited);
    assert.equal(edited.origin, "generated");
    assert.equal(edited.generationType, "edit");
    assert.equal(edited.mimeType, "image/webp");

    const legacy = byKey.get("k-legacy");
    assert.ok(legacy);
    assert.equal(legacy.source, "canvas");
    assert.equal(legacy.origin, "unknown");
    assert.equal(legacy.prompt, null);
    assert.equal(legacy.model, null);
    assert.deepEqual(legacy.project, { id: "p1", title: "Spring campaign" });
    assert.deepEqual(legacy.node, { id: "n3", title: "Legacy crop" });

    const shared = byKey.get("k-dup");
    assert.ok(shared);
    assert.equal(shared.source, "canvas");
    assert.equal(shared.origin, "generated");
    assert.equal(shared.title, "Shared shot");
    assert.equal(shared.prompt, "Canvas prompt");
    assert.equal(shared.model, "canvas-model");
    assert.deepEqual(shared.project, { id: "p1", title: "Spring campaign" });
    assert.deepEqual(shared.node, { id: "n4", title: "Shared shot" });
    assert.equal(shared.createdAt, "2026-03-13T00:00:00.000Z");

    const created = byKey.get("k-create");
    assert.ok(created);
    assert.equal(created.source, "create");
    assert.equal(created.origin, "generated");
    assert.equal(created.generationType, null);
    assert.equal(created.project, null);
    assert.equal(created.node, null);
    assert.equal(created.title, "Create cat");
    assert.equal(created.prompt, "A cat on a windowsill");
    assert.equal(created.model, "model-c");
    assert.equal(created.createdAt, "2026-03-12T12:00:00.000Z");
    assert.equal(created.width, 800);
    assert.equal(created.height, 600);
    assert.equal(created.bytes, 2048);

    const uploaded = byKey.get("k-upload");
    assert.ok(uploaded);
    assert.equal(uploaded.source, "library");
    assert.equal(uploaded.origin, "uploaded");
    assert.equal(uploaded.project, null);
    assert.equal(uploaded.node, null);
    assert.equal(uploaded.title, "Uploaded logo");
    assert.equal(uploaded.createdAt, "2026-02-01T00:00:00.000Z");
    assert.equal(uploaded.width, 640);
    assert.equal(uploaded.height, 480);
    assert.equal(uploaded.bytes, 4096);

    const libraryGenerated = byKey.get("k-libgen");
    assert.ok(libraryGenerated);
    assert.equal(libraryGenerated.source, "library");
    assert.equal(libraryGenerated.origin, "generated");
    assert.equal(libraryGenerated.generationType, "generation");
    assert.equal(libraryGenerated.title, "Library gen");
    assert.equal(libraryGenerated.prompt, "Library prompt");
    assert.equal(libraryGenerated.model, "model-lib");

    const promptCover = byKey.get("k-prompt");
    assert.ok(promptCover);
    assert.equal(promptCover.source, "library");
    assert.equal(promptCover.origin, "unknown");

    const missing = byKey.get("k-missing");
    assert.ok(missing);
    assert.equal(missing.source, "library");
    assert.equal(missing.origin, "uploaded");
    assert.equal(missing.title, "Lost upload");

    const orphan = byKey.get("k-orphan");
    assert.ok(orphan);
    assert.equal(orphan.source, "storage");
    assert.equal(orphan.origin, "unknown");
    assert.equal(orphan.project, null);
    assert.equal(orphan.node, null);
    assert.equal(orphan.title, null);
    assert.equal(orphan.prompt, null);
    assert.equal(orphan.model, null);
    assert.equal(orphan.width, null);
    assert.equal(orphan.height, null);
    assert.equal(orphan.mimeType, "image/jpeg");
    assert.equal(orphan.bytes, blobOf("ORPHAN-JPG", "image/jpeg").size);
    assert.equal(orphan.createdAt, GALLERY_EPOCH);
});

test("browser gallery filters by origin, project, search, and matches the shared collector", async () => {
    const { storage, projects, imageRecords, state, images } = seedGalleryStorage();
    const adapter = createBrowserGallery(storage);
    const keys = async (query: Parameters<typeof adapter.list>[0]) => (await adapter.list(query)).items.map((item) => item.storageKey).sort();

    assert.deepEqual(await keys({ origin: "generated", limit: 60 }), ["k-create", "k-dup", "k-edit", "k-gen", "k-libgen"]);
    assert.deepEqual(await keys({ origin: "uploaded", limit: 60 }), ["k-missing", "k-upload"]);
    assert.deepEqual(await keys({ origin: "unknown", limit: 60 }), ["k-legacy", "k-orphan", "k-orphan2", "k-prompt"]);
    assert.deepEqual(await keys({ origin: "all", limit: 60 }), await keys({ limit: 60 }));

    assert.deepEqual(await keys({ project: "create", limit: 60 }), ["k-create"]);
    assert.deepEqual(await keys({ project: "unassigned", limit: 60 }), [
        "k-create", "k-libgen", "k-missing", "k-orphan", "k-orphan2", "k-prompt", "k-upload",
    ]);
    assert.deepEqual(await keys({ project: "p1", limit: 60 }), ["k-dup", "k-edit", "k-gen", "k-legacy"]);
    assert.deepEqual(await keys({ project: "does-not-exist", limit: 60 }), []);

    assert.deepEqual(await keys({ q: "lighthouse", limit: 60 }), ["k-edit", "k-gen"]);
    assert.deepEqual(await keys({ q: "SPRING", limit: 60 }), ["k-dup", "k-edit", "k-gen", "k-legacy"]);
    assert.deepEqual(await keys({ q: "cat", limit: 60 }), ["k-create"]);
    assert.deepEqual(await keys({ q: "lighthouse", origin: "generated", project: "p1", limit: 60 }), ["k-edit", "k-gen"]);
    assert.deepEqual(await keys({ q: "no-such-image", limit: 60 }), []);

    // Parity: every filter combination produces the same items/total as collectGalleryImages + queryGalleryImages.
    const rawProjects = [...projects.entries()].map(([key, value]) => ({ key, value: value as Record<string, unknown> | null }));
    const rawRecords = [...imageRecords.entries()].map(([key, value]) => ({ key, value }));
    const rawAssets = galleryLibraryAssets(state.get(assetLibraryKey));
    const rawImages = [...images.entries()]
        .filter(([, value]) => value instanceof Blob && value.type.startsWith("image/"))
        .map(([key, value]) => ({ key, mimeType: (value as Blob).type, bytes: (value as Blob).size, createdAt: null }));
    const sharedItems = collectGalleryImages({
        projects: rawProjects as Parameters<typeof collectGalleryImages>[0]["projects"],
        imageRecords: rawRecords,
        assets: rawAssets,
        images: rawImages,
    });
    for (const query of [
        { limit: 60 },
        { origin: "generated", limit: 60 },
        { origin: "uploaded", project: "unassigned", sort: "oldest", limit: 3 },
        { q: "lighthouse", origin: "generated", limit: 60 },
        { project: "unassigned", limit: 4 },
    ] as const) {
        assert.deepEqual(await adapter.list(query), queryGalleryImages(sharedItems, query));
    }
});

test("browser gallery paginates with cursors across all items and binds cursors to the sort order", async () => {
    const { storage } = seedGalleryStorage();
    const adapter = createBrowserGallery(storage);
    const full = await adapter.list({ limit: 60 });
    const fullKeys = full.items.map((item) => item.storageKey);

    const collected: string[] = [];
    let cursor: string | null = null;
    let firstCursor: string | null = null;
    let pages = 0;
    do {
        const page = await adapter.list({ limit: 2, cursor });
        pages += 1;
        assert.equal(page.total, 11);
        assert.ok(page.items.length > 0 && page.items.length <= 2);
        collected.push(...page.items.map((item) => item.storageKey));
        cursor = page.nextCursor;
        firstCursor ??= cursor;
    } while (cursor !== null && pages < 10);
    assert.equal(pages, 6);
    assert.equal(cursor, null);
    assert.deepEqual(collected, fullKeys);

    const oldest = await adapter.list({ limit: 60, sort: "oldest" });
    const oldestCollected: string[] = [];
    let oldestCursor: string | null = null;
    do {
        const page = await adapter.list({ limit: 3, cursor: oldestCursor, sort: "oldest" });
        oldestCollected.push(...page.items.map((item) => item.storageKey));
        oldestCursor = page.nextCursor;
    } while (oldestCursor !== null);
    assert.deepEqual(oldestCollected, oldest.items.map((item) => item.storageKey));
    assert.notDeepEqual(oldestCollected, fullKeys);

    assert.ok(firstCursor);
    await assert.rejects(adapter.list({ limit: 2, cursor: firstCursor, sort: "oldest" }), (error: unknown) => {
        assert.ok(error instanceof GalleryQueryError);
        assert.equal(error.code, "GALLERY_INVALID_CURSOR");
        return true;
    });
    await assert.rejects(adapter.list({ limit: 0 }), (error: unknown) => {
        assert.ok(error instanceof GalleryQueryError);
        assert.equal(error.code, "GALLERY_INVALID_QUERY");
        return true;
    });
});

test("browser gallery reads previews first, falls back to originals, and reports broken assets", async () => {
    const { storage } = seedGalleryStorage();
    const adapter = createBrowserGallery(storage);
    const page = await adapter.list({ limit: 60 });
    const byKey = new Map(page.items.map((item) => [item.storageKey, item]));
    const needs = (key: string) => {
        const item = byKey.get(key);
        assert.ok(item, `missing fixture ${key}`);
        return item;
    };

    const preview = await adapter.readThumbnail(needs("k-gen"));
    assert.equal(await preview.text(), "PREVIEW-k-gen");

    const originalFallback = await adapter.readThumbnail(needs("k-edit"));
    assert.equal(await originalFallback.text(), "ORIGINAL-k-edit");

    const original = await adapter.readOriginal(needs("k-gen"));
    assert.equal(await original.text(), "ORIGINAL-k-gen");

    await assert.rejects(adapter.readOriginal(needs("k-missing")), (error: unknown) => error instanceof GalleryAssetError);
    await assert.rejects(adapter.readThumbnail(needs("k-missing")), (error: unknown) => error instanceof GalleryAssetError);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(adapter.list({}, controller.signal), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.name, "AbortError");
        return true;
    });
});

test("browser gallery handles empty storage and corrupt asset-library JSON without crashing", async () => {
    const empty = createBrowserGallery({
        projects: createMemoryCollection(),
        imageRecords: createMemoryCollection(),
        state: createMemoryCollection(),
        images: createMemoryCollection(),
        previews: createMemoryCollection(),
    });
    assert.deepEqual(await empty.list(), { items: [], nextCursor: null, total: 0 });

    const state = new Map<string, unknown>([[assetLibraryKey, "{not valid json"]]);
    const images = new Map<string, unknown>([["k-orphan", blobOf("ORPHAN", "image/png")]]);
    const corrupt = createBrowserGallery({
        projects: createMemoryCollection(),
        imageRecords: createMemoryCollection(),
        state: createMemoryCollection(state),
        images: createMemoryCollection(images),
        previews: createMemoryCollection(),
    });
    const page = await corrupt.list();
    assert.deepEqual(page.items.map((item) => item.storageKey), ["k-orphan"]);
    assert.equal(page.items[0].origin, "unknown");
    assert.equal(page.items[0].source, "storage");
});
