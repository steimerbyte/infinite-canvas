import type { CanvasDocument } from "./canvas/schema/canvas.js";
import type { StorageRecord } from "./storage-data.js";

/**
 * Item #103 gallery contract (pure data/logic; shared by the server route and the browser adapter).
 *
 * Scope (owner update): the gallery lists every generated and uploaded image in the workspace, including
 * old/orphaned projects, project-less assets/uploads and unlinked binary originals. Previews/thumbnails
 * and non-image binaries are never items.
 *
 * Sources:
 * - `projects` live records (`value !== null` and no `deletedAt`): image nodes (top-level key plus successful
 *   `metadata.images[]` slots), processing outputs with `mediaKind: "image"`, signature nodes, sketch underlays
 *   and plugin nodes that explicitly carry image media or a valid `generationType`.
 * - `imageRecords` live Create logs: `images[]` entries with a non-empty `storageKey` (external dataUrl/http
 *   results without a `storageKey` stay excluded).
 * - Asset library `state.assets` (persisted at `library/state`; the browser stores the same JSON document
 *   under `infinite-canvas:asset_store`): image assets with a non-empty `data.storageKey`.
 * - `images` binary originals: only entries whose MIME type starts with `image/`. The server helper
 *   `FsStorage.listImageAssets()` supplies keys, MIME types, byte sizes and mtime; the browser passes
 *   `{ key, mimeType, bytes }` from `storage.images.iterate`. Preview keys are not read.
 *
 * Deduplication and merge:
 * - One item per `storageKey` across all sources. `source` is the primary metadata location in the order
 *   canvas > create > library > storage. `origin` is the strongest evidence in the order
 *   generated > uploaded > unknown.
 * - `origin: "generated"` means explicit generation evidence: a Canvas node with `generationType`
 *   `"generation"|"edit"`, a Create `imageRecords` entry with a `storageKey`, or a library image asset whose
 *   source is Generation/Creation/Create/Generated (or whose metadata source is create-page, or which has an
 *   explicit `generationType`).
 * - `origin: "uploaded"` means no generation evidence plus upload evidence: library source Upload/Import/
 *   Reference image, a library image asset without a source (the asset-picker upload path stores no source),
 *   a Canvas image/processing node with `metadata.fileName`, or signature/sketch-underlay occurrences (both
 *   exist only through file uploads). Prompt-library cover images have metadata source `prompt-library` and
 *   are classified `unknown`. Missing provenance remains `unknown`; nothing is guessed from titles.
 * - `unknown` covers everything else (processing/text-layer/crop/split/upscale/video-frame outputs without
 *   upload evidence, plugin images without generation registration, prompt covers, orphaned binaries). Unknown
 *   items stay visible when no origin filter is applied.
 * - `project`/`node` come from Canvas occurrences only, deterministically sorted by project id, node id, slot
 *   index and record key (first occurrence wins); library-only and storage-only items have both `null`.
 * - `title`/`prompt`/`model` are merged per field from the first non-empty value in priority
 *   Create > Canvas node > Library.
 * - `width`/`height`/`bytes`/`mimeType` are merged per field from the first non-null value in priority
 *   Canvas slot (node fallback) > Create > Library > binary original.
 * - `generationType` comes from the first non-null Canvas occurrence, then an explicit library
 *   `generationType`; otherwise `null`.
 * - `createdAt` priority: 1. Create log `createdAt` (ms), 2. library asset `createdAt` (ISO), 3. binary
 *   original `createdAt` (server mtime; unavailable in the browser), 4. Canvas project `createdAt`, then
 *   `updatedAt`, 5. `GALLERY_EPOCH`. Within a category the earliest valid timestamp is kept as the original
 *   time; `updatedAt` never beats a real timestamp, so project edits do not reorder the gallery.
 *
 * Query:
 * - Defaults: limit 24 (max 60), sort newest, origin all, project all. `q` is a trimmed case-insensitive
 *   substring search over title, prompt and project title.
 * - `origin`: `all`/empty, `generated`, `uploaded`, `unknown`; anything else is invalid.
 * - `project`: `all`/empty, `create` (`source === "create"`), `unassigned` (`project === null`), or an exact
 *   project id (unknown ids return an empty page, not an error).
 * - The cursor is opaque base64url JSON `{t,k,s}` over (timestamp ms, storageKey, sort) and skips strictly
 *   past the last returned pair. Invalid queries/cursors throw `GalleryQueryError`
 *   (`GALLERY_INVALID_QUERY` / `GALLERY_INVALID_CURSOR`). `total` is the filtered count before pagination.
 */
export type GalleryOrigin = "generated" | "uploaded" | "unknown";
export type GalleryOriginFilter = "all" | GalleryOrigin;
export type GallerySource = "canvas" | "create" | "library" | "storage";
export type GalleryGenerationType = "generation" | "edit";
export type GallerySort = "newest" | "oldest";

export interface GalleryImageItem {
    id: string;
    storageKey: string;
    title: string | null;
    prompt: string | null;
    model: string | null;
    origin: GalleryOrigin;
    source: GallerySource;
    generationType: GalleryGenerationType | null;
    createdAt: string;
    width: number | null;
    height: number | null;
    bytes: number | null;
    mimeType: string | null;
    project: { id: string; title: string } | null;
    node: { id: string; title: string | null } | null;
}

/** Server response item; the browser builds its own URLs and must not receive these from the shared collector. */
export interface GalleryApiItem extends GalleryImageItem {
    imageUrl: string;
    previewUrl: string;
}

export interface GalleryQuery {
    limit: number;
    cursor: string | null;
    q: string | null;
    project: string | null;
    origin: GalleryOriginFilter;
    sort: GallerySort;
}

export interface GalleryPage {
    items: GalleryImageItem[];
    nextCursor: string | null;
    total: number;
}

/** Raw asset record from the asset library; fields are validated by the collector. */
export type GalleryLibraryAsset = Readonly<Record<string, unknown>>;

/** Binary original metadata from the `images` collection; `key` is accepted as an alias of `storageKey`. */
export type GalleryStorageImage =
    | { storageKey: string; key?: never; mimeType?: string | null; bytes?: number | null; createdAt?: string | null }
    | { key: string; storageKey?: never; mimeType?: string | null; bytes?: number | null; createdAt?: string | null };

export interface GalleryCollectorInput {
    projects: readonly StorageRecord<CanvasDocument>[];
    imageRecords: readonly StorageRecord<unknown>[];
    assets?: readonly GalleryLibraryAsset[] | null;
    images?: readonly GalleryStorageImage[] | null;
}

export const GALLERY_DEFAULT_LIMIT = 24;
export const GALLERY_MAX_LIMIT = 60;
export const GALLERY_EPOCH = "1970-01-01T00:00:00.000Z";

export class GalleryQueryError extends Error {
    constructor(readonly code: "GALLERY_INVALID_QUERY" | "GALLERY_INVALID_CURSOR", message: string) {
        super(message);
        this.name = "GalleryQueryError";
    }
}

type Candidate = {
    storageKey: string;
    source: GallerySource;
    origin: GalleryOrigin;
    generationType: GalleryGenerationType | null;
    title: string | null;
    prompt: string | null;
    model: string | null;
    width: number | null;
    height: number | null;
    bytes: number | null;
    mimeType: string | null;
    project: { id: string; title: string } | null;
    node: { id: string; title: string | null } | null;
    /** Create/library/binary time for the createdAt priority; Canvas uses projectCreatedAt/projectUpdatedAt. */
    timestamp: string | null;
    projectCreatedAt: string | null;
    projectUpdatedAt: string | null;
    rank: readonly (string | number)[];
};

const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

const BUILTIN_NODE_TYPES: Record<string, true> = {
    image: true, text: true, video: true, audio: true, group: true, processing: true, signature: true, sketch: true, tags: true, textLayer: true,
};
const GENERATED_ASSET_SOURCES: Record<string, true> = {
    generation: true, creation: true, create: true, generated: true,
};
const GENERATED_METADATA_SOURCES: Record<string, true> = {
    "create-page": true, creation: true, create: true, generation: true, generated: true,
};
const UPLOAD_ASSET_SOURCES: Record<string, true> = {
    upload: true, import: true, "reference image": true,
};
const SOURCE_ORDER: Record<GallerySource, number> = { canvas: 0, create: 1, library: 2, storage: 3 };
const ORIGIN_ORDER: Record<GalleryOrigin, number> = { generated: 0, uploaded: 1, unknown: 2 };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyText(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function positiveNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function nonNegativeNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function isoFromMs(value: unknown): string | null {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function isoFromText(value: unknown): string | null {
    if (typeof value !== "string" || value.trim().length === 0) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function normalizeSourceText(value: unknown): string {
    const text = nonEmptyText(value);
    return text === null ? "" : text.trim().toLowerCase().replace(/\s+/g, " ");
}

function validGenerationType(value: unknown): GalleryGenerationType | null {
    return value === "generation" || value === "edit" ? value : null;
}

function compareText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function compareRanks(a: readonly (string | number)[], b: readonly (string | number)[]): number {
    const length = Math.min(a.length, b.length);
    for (let index = 0; index < length; index += 1) {
        const left = a[index], right = b[index];
        if (left === right) continue;
        if (typeof left === "number" && typeof right === "number") return left < right ? -1 : 1;
        return compareText(String(left), String(right));
    }
    return a.length - b.length;
}

function candidateTieKey(candidate: Candidate): string {
    return JSON.stringify([
        candidate.source, candidate.rank, candidate.origin, candidate.generationType,
        candidate.title, candidate.prompt, candidate.model,
        candidate.width, candidate.height, candidate.bytes, candidate.mimeType,
        candidate.project?.id ?? null, candidate.project?.title ?? null,
        candidate.node?.id ?? null, candidate.node?.title ?? null,
        candidate.timestamp, candidate.projectCreatedAt, candidate.projectUpdatedAt,
    ]);
}

function sortedCandidates(candidates: readonly Candidate[]): Candidate[] {
    return [...candidates].sort((left, right) => {
        const sourceDiff = SOURCE_ORDER[left.source] - SOURCE_ORDER[right.source];
        if (sourceDiff !== 0) return sourceDiff;
        const rankDiff = compareRanks(left.rank, right.rank);
        if (rankDiff !== 0) return rankDiff;
        return compareText(candidateTieKey(left), candidateTieKey(right));
    });
}

function earliestIso(values: readonly (string | null)[]): string | null {
    let best: string | null = null;
    let bestTime = Number.POSITIVE_INFINITY;
    for (const value of values) {
        if (value === null) continue;
        const time = Date.parse(value);
        if (!Number.isFinite(time) || time > bestTime) continue;
        if (time < bestTime || best === null || value < best) {
            bestTime = time;
            best = value;
        }
    }
    return best;
}

function liveRecord(record: unknown): record is StorageRecord {
    return isRecord(record) && typeof record.key === "string" && record.key.length > 0
        && record.value !== null && record.value !== undefined && record.deletedAt === undefined;
}

function canvasCandidates(records: readonly StorageRecord<CanvasDocument>[], candidates: Candidate[]) {
    for (const record of records as readonly unknown[]) {
        if (!liveRecord(record)) continue;
        const document = record.value;
        if (!isRecord(document) || !Array.isArray(document.nodes)) continue;
        const projectId = nonEmptyText(document.id) ?? nonEmptyText(record.key);
        if (!projectId) continue;
        const projectTitle = typeof document.title === "string" ? document.title : "";
        const projectCreatedAt = isoFromText(document.createdAt);
        const projectUpdatedAt = isoFromText(document.updatedAt);
        const project = { id: projectId, title: projectTitle };
        for (const node of document.nodes) {
            if (!isRecord(node)) continue;
            const nodeId = nonEmptyText(node.id);
            const type = nonEmptyText(node.type);
            if (!nodeId || !type) continue;
            const metadata = isRecord(node.metadata) ? node.metadata : null;
            if (!metadata) continue;
            const nodeTitle = nonEmptyText(node.title);
            const prompt = nonEmptyText(metadata.prompt);
            const model = nonEmptyText(metadata.model);
            const generationType = validGenerationType(metadata.generationType);
            const nodeRef = { id: nodeId, title: nodeTitle };
            const common = {
                source: "canvas" as const,
                generationType,
                prompt,
                model,
                project,
                node: nodeRef,
                timestamp: null,
                projectCreatedAt,
                projectUpdatedAt,
            };
            const originFor = (uploadEvidence: boolean): GalleryOrigin => generationType !== null ? "generated" : uploadEvidence ? "uploaded" : "unknown";
            const push = (storageKey: string, slotIndex: number, title: string | null, width: number | null, height: number | null, bytes: number | null, mimeType: string | null, uploadEvidence: boolean) => {
                candidates.push({
                    ...common,
                    storageKey,
                    origin: originFor(uploadEvidence),
                    title,
                    width,
                    height,
                    bytes,
                    mimeType,
                    rank: [0, projectId, nodeId, slotIndex, record.key],
                });
            };
            if (type === "sketch") {
                const sketch = isRecord(metadata.sketch) ? metadata.sketch : null;
                const underlay = sketch && isRecord(sketch.underlay) ? sketch.underlay : null;
                const storageKey = underlay ? nonEmptyText(underlay.storageKey) : null;
                if (storageKey && underlay) {
                    push(
                        storageKey, 0, nodeTitle ?? nonEmptyText(underlay.fileName),
                        positiveNumber(underlay.naturalWidth), positiveNumber(underlay.naturalHeight),
                        nonNegativeNumber(underlay.bytes), nonEmptyText(underlay.mimeType), true,
                    );
                }
                continue;
            }
            const metadataStorageKey = nonEmptyText(metadata.storageKey);
            const images = Array.isArray(metadata.images) ? metadata.images : [];
            const hasImageSlots = images.length > 0;
            const isImageNodeType = type === "image";
            const isProcessingImage = type === "processing" && (metadata.mediaKind === "image" || (metadata.mediaKind === undefined && (generationType !== null || hasImageSlots)));
            const isSignatureNode = type === "signature";
            const isPluginImage = !Object.hasOwn(BUILTIN_NODE_TYPES, type) && (metadata.mediaKind === "image" || (generationType !== null && metadataStorageKey !== null));
            if (!isImageNodeType && !isProcessingImage && !isSignatureNode && !isPluginImage) continue;
            const uploadEvidence = isSignatureNode || nonEmptyText(metadata.fileName) !== null;
            for (let slotIndex = 0; slotIndex < images.length; slotIndex += 1) {
                const slot = images[slotIndex];
                if (!isRecord(slot) || slot.status !== "success") continue;
                const storageKey = nonEmptyText(slot.storageKey);
                if (!storageKey) continue;
                push(
                    storageKey, slotIndex, nodeTitle,
                    positiveNumber(slot.naturalWidth) ?? positiveNumber(metadata.naturalWidth),
                    positiveNumber(slot.naturalHeight) ?? positiveNumber(metadata.naturalHeight),
                    nonNegativeNumber(slot.bytes) ?? nonNegativeNumber(metadata.bytes),
                    nonEmptyText(slot.mimeType) ?? nonEmptyText(metadata.mimeType),
                    uploadEvidence,
                );
            }
            if (metadataStorageKey) {
                push(
                    metadataStorageKey, images.length, nodeTitle,
                    positiveNumber(metadata.naturalWidth), positiveNumber(metadata.naturalHeight),
                    nonNegativeNumber(metadata.bytes), nonEmptyText(metadata.mimeType),
                    uploadEvidence,
                );
            }
        }
    }
}

function createCandidates(records: readonly StorageRecord<unknown>[], candidates: Candidate[]) {
    for (const record of records as readonly unknown[]) {
        if (!liveRecord(record)) continue;
        const log = record.value;
        if (!isRecord(log) || !Array.isArray(log.images)) continue;
        const timestamp = isoFromMs(log.createdAt);
        const title = nonEmptyText(log.title);
        const prompt = nonEmptyText(log.prompt);
        const model = nonEmptyText(log.model);
        for (let slotIndex = 0; slotIndex < log.images.length; slotIndex += 1) {
            const image = log.images[slotIndex];
            if (!isRecord(image)) continue;
            const storageKey = nonEmptyText(image.storageKey);
            if (!storageKey) continue; // external http(s)/dataUrl images without a storageKey stay out of the gallery
            candidates.push({
                storageKey,
                source: "create",
                origin: "generated",
                generationType: null,
                title,
                prompt,
                model,
                width: positiveNumber(image.width) ?? positiveNumber(image.naturalWidth),
                height: positiveNumber(image.height) ?? positiveNumber(image.naturalHeight),
                bytes: nonNegativeNumber(image.bytes),
                mimeType: nonEmptyText(image.mimeType),
                project: null,
                node: null,
                timestamp,
                projectCreatedAt: null,
                projectUpdatedAt: null,
                rank: [1, record.key, slotIndex],
            });
        }
    }
}

function classifyLibraryOrigin(asset: GalleryLibraryAsset, metadata: Record<string, unknown> | null, generationType: GalleryGenerationType | null): GalleryOrigin {
    const metadataSource = metadata === null ? "" : normalizeSourceText(metadata.source);
    // Prompt-library covers carry their category as the top-level source; they are neither generated nor uploaded.
    if (metadataSource === "prompt-library") return "unknown";
    const source = normalizeSourceText(asset.source);
    if (generationType !== null || Object.hasOwn(GENERATED_ASSET_SOURCES, source) || Object.hasOwn(GENERATED_METADATA_SOURCES, metadataSource)) return "generated";
    // The asset-picker upload path calls saveMediaAsset without a source; blank source is therefore upload evidence.
    if (source === "" || Object.hasOwn(UPLOAD_ASSET_SOURCES, source)) return "uploaded";
    return "unknown";
}

function libraryCandidates(assets: readonly GalleryLibraryAsset[], candidates: Candidate[]) {
    for (const asset of assets as readonly unknown[]) {
        if (!isRecord(asset) || asset.kind !== "image") continue;
        const data = isRecord(asset.data) ? asset.data : null;
        if (!data) continue;
        const storageKey = nonEmptyText(data.storageKey);
        if (!storageKey) continue; // external dataUrl/URL image assets without a storageKey stay out of the gallery
        const metadata = isRecord(asset.metadata) ? asset.metadata : null;
        const generationType = validGenerationType(asset.generationType) ?? validGenerationType(metadata?.generationType);
        const origin = classifyLibraryOrigin(asset, metadata, generationType);
        const timestamp = isoFromText(asset.createdAt);
        const title = nonEmptyText(asset.title);
        const prompt = metadata ? nonEmptyText(metadata.prompt) : null;
        const model = metadata ? nonEmptyText(metadata.model) : null;
        const width = positiveNumber(data.width);
        const height = positiveNumber(data.height);
        const bytes = nonNegativeNumber(data.bytes);
        const mimeType = nonEmptyText(data.mimeType);
        const sourceText = normalizeSourceText(asset.source);
        candidates.push({
            storageKey,
            source: "library",
            origin,
            generationType,
            title,
            prompt,
            model,
            width,
            height,
            bytes,
            mimeType,
            project: null,
            node: null,
            timestamp,
            projectCreatedAt: null,
            projectUpdatedAt: null,
            rank: [
                2, nonEmptyText(asset.id) ?? "", timestamp ?? "", title ?? "", sourceText,
                prompt ?? "", model ?? "", mimeType ?? "", width ?? -1, height ?? -1, bytes ?? -1,
                generationType ?? "", origin,
            ],
        });
    }
}

type BinaryEntry = { storageKey: string; mimeType: string; bytes: number | null; createdAt: string | null };

function parseBinaryImages(input: readonly unknown[]): { entries: BinaryEntry[]; nonImageKeys: Set<string> } {
    const byKey = new Map<string, { hasImage: boolean; hasNonImage: boolean; entries: BinaryEntry[] }>();
    for (const raw of input) {
        if (!isRecord(raw)) continue;
        const storageKey = nonEmptyText(raw.storageKey) ?? nonEmptyText(raw.key);
        if (!storageKey) continue;
        const mimeType = nonEmptyText(raw.mimeType);
        if (!mimeType) continue; // only entries with an explicit image MIME type can become binary candidates
        const bucket = byKey.get(storageKey) ?? { hasImage: false, hasNonImage: false, entries: [] };
        byKey.set(storageKey, bucket);
        if (!mimeType.trim().toLowerCase().startsWith("image/")) {
            bucket.hasNonImage = true;
            continue;
        }
        bucket.hasImage = true;
        bucket.entries.push({
            storageKey,
            mimeType,
            bytes: nonNegativeNumber(raw.bytes),
            createdAt: isoFromText(raw.createdAt),
        });
    }
    const entries: BinaryEntry[] = [];
    const nonImageKeys = new Set<string>();
    for (const [storageKey, bucket] of byKey) {
        if (bucket.hasImage) entries.push(...bucket.entries);
        else if (bucket.hasNonImage) nonImageKeys.add(storageKey);
    }
    return { entries, nonImageKeys };
}

function storageCandidates(entries: readonly BinaryEntry[], candidates: Candidate[]) {
    for (const entry of entries) {
        candidates.push({
            storageKey: entry.storageKey,
            source: "storage",
            origin: "unknown",
            generationType: null,
            title: null,
            prompt: null,
            model: null,
            width: null,
            height: null,
            bytes: entry.bytes,
            mimeType: entry.mimeType,
            project: null,
            node: null,
            timestamp: entry.createdAt,
            projectCreatedAt: null,
            projectUpdatedAt: null,
            rank: [3, entry.storageKey, entry.mimeType, entry.bytes ?? -1, entry.createdAt ?? ""],
        });
    }
}

function mergeCandidates(storageKey: string, group: readonly Candidate[]): GalleryImageItem {
    const ordered = sortedCandidates(group);
    const canvas = ordered.filter((candidate) => candidate.source === "canvas");
    const create = ordered.filter((candidate) => candidate.source === "create");
    const library = ordered.filter((candidate) => candidate.source === "library");
    const binary = ordered.filter((candidate) => candidate.source === "storage");
    const origin = ordered.reduce<GalleryOrigin>((best, candidate) => ORIGIN_ORDER[candidate.origin] < ORIGIN_ORDER[best] ? candidate.origin : best, "unknown");
    const source = ordered[0].source;
    const firstText = (order: readonly Candidate[], pick: (candidate: Candidate) => string | null) => {
        for (const candidate of order) {
            const value = pick(candidate);
            if (value !== null) return value;
        }
        return null;
    };
    const firstNumber = (order: readonly Candidate[], pick: (candidate: Candidate) => number | null) => {
        for (const candidate of order) {
            const value = pick(candidate);
            if (value !== null) return value;
        }
        return null;
    };
    const metadataOrder = [...create, ...canvas, ...library];
    const dimensionOrder = [...canvas, ...create, ...library, ...binary];
    const generationType = ordered.find((candidate) => candidate.generationType !== null)?.generationType ?? null;
    const createdAt = earliestIso(create.map((candidate) => candidate.timestamp))
        ?? earliestIso(library.map((candidate) => candidate.timestamp))
        ?? earliestIso(binary.map((candidate) => candidate.timestamp))
        ?? earliestIso(canvas.map((candidate) => candidate.projectCreatedAt))
        ?? earliestIso(canvas.map((candidate) => candidate.projectUpdatedAt))
        ?? GALLERY_EPOCH;
    return {
        id: storageKey,
        storageKey,
        title: firstText(metadataOrder, (candidate) => candidate.title),
        prompt: firstText(metadataOrder, (candidate) => candidate.prompt),
        model: firstText(metadataOrder, (candidate) => candidate.model),
        origin,
        source,
        generationType,
        createdAt,
        width: firstNumber(dimensionOrder, (candidate) => candidate.width),
        height: firstNumber(dimensionOrder, (candidate) => candidate.height),
        bytes: firstNumber(dimensionOrder, (candidate) => candidate.bytes),
        mimeType: firstText(dimensionOrder, (candidate) => candidate.mimeType),
        project: canvas[0]?.project ?? null,
        node: canvas[0]?.node ?? null,
    };
}

/**
 * Extracts asset records from a persisted asset-library document (`{ state: { assets } }`) or its raw JSON
 * string (the browser state adapter stores the JSON string under `infinite-canvas:asset_store`). Invalid
 * documents and non-object entries are ignored.
 */
export function galleryLibraryAssets(library: unknown): GalleryLibraryAsset[] {
    let root = library;
    if (typeof root === "string") {
        try { root = JSON.parse(root); }
        catch { return []; }
    }
    if (!isRecord(root) || !isRecord(root.state) || !Array.isArray(root.state.assets)) return [];
    return root.state.assets.filter((asset): asset is GalleryLibraryAsset => isRecord(asset));
}

/** Collects deduplicated gallery items from live projects, Create logs, asset-library entries and image binaries, newest first. */
export function collectGalleryImages(input: GalleryCollectorInput): GalleryImageItem[] {
    const candidates: Candidate[] = [];
    const projects = Array.isArray(input?.projects) ? input.projects : [];
    const imageRecords = Array.isArray(input?.imageRecords) ? input.imageRecords : [];
    const assets = Array.isArray(input?.assets) ? input.assets : [];
    const binary = parseBinaryImages(Array.isArray(input?.images) ? input.images : []);
    canvasCandidates(projects, candidates);
    createCandidates(imageRecords, candidates);
    libraryCandidates(assets, candidates);
    storageCandidates(binary.entries, candidates);
    const groups = new Map<string, Candidate[]>();
    for (const candidate of candidates) {
        const group = groups.get(candidate.storageKey);
        if (group) group.push(candidate);
        else groups.set(candidate.storageKey, [candidate]);
    }
    const items: GalleryImageItem[] = [];
    for (const [storageKey, group] of groups) {
        if (binary.nonImageKeys.has(storageKey)) continue;
        items.push(mergeCandidates(storageKey, group));
    }
    return items.sort((left, right) => {
        const leftTime = Date.parse(left.createdAt), rightTime = Date.parse(right.createdAt);
        if (leftTime !== rightTime) return leftTime > rightTime ? -1 : 1;
        return compareText(left.storageKey, right.storageKey);
    });
}

function encodeBase64Url(bytes: Uint8Array): string {
    let output = "";
    for (let index = 0; index < bytes.length; index += 3) {
        const first = bytes[index];
        const second = index + 1 < bytes.length ? bytes[index + 1] : 0;
        const third = index + 2 < bytes.length ? bytes[index + 2] : 0;
        const triple = (first << 16) | (second << 8) | third;
        output += BASE64URL_ALPHABET[(triple >> 18) & 63];
        output += BASE64URL_ALPHABET[(triple >> 12) & 63];
        if (index + 1 < bytes.length) output += BASE64URL_ALPHABET[(triple >> 6) & 63];
        if (index + 2 < bytes.length) output += BASE64URL_ALPHABET[triple & 63];
    }
    return output;
}

function decodeBase64Url(value: string): Uint8Array | null {
    if (value.length === 0 || value.length % 4 === 1) return null;
    const bytes: number[] = [];
    let buffer = 0;
    let bits = 0;
    for (const char of value) {
        const digit = BASE64URL_ALPHABET.indexOf(char);
        if (digit === -1) return null;
        buffer = (buffer << 6) | digit;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            bytes.push((buffer >> bits) & 0xff);
            buffer &= (1 << bits) - 1;
        }
    }
    if (buffer !== 0) return null;
    return Uint8Array.from(bytes);
}

function encodeCursor(time: number, storageKey: string, sort: GallerySort): string {
    return encodeBase64Url(utf8Encoder.encode(JSON.stringify({ t: time, k: storageKey, s: sort })));
}

function invalidCursor(message = "The gallery cursor is invalid.") {
    return new GalleryQueryError("GALLERY_INVALID_CURSOR", message);
}

function decodeCursor(cursor: unknown, sort: GallerySort): { t: number; k: string } {
    if (typeof cursor !== "string" || cursor.length === 0) throw invalidCursor();
    const bytes = decodeBase64Url(cursor);
    if (!bytes) throw invalidCursor();
    let parsed: unknown;
    try {
        parsed = JSON.parse(utf8Decoder.decode(bytes));
    } catch {
        throw invalidCursor();
    }
    if (!isRecord(parsed)) throw invalidCursor();
    const { t, k, s } = parsed;
    if (typeof t !== "number" || !Number.isSafeInteger(t) || typeof k !== "string" || k.length === 0 || (s !== "newest" && s !== "oldest")) throw invalidCursor();
    if (s !== sort) throw invalidCursor("The gallery cursor does not match the requested sort order.");
    return { t, k };
}

function invalidQuery(message: string) {
    return new GalleryQueryError("GALLERY_INVALID_QUERY", message);
}

function readLimit(value: unknown): number {
    if (typeof value === "number") return value;
    if (typeof value === "string" && /^\d+$/.test(value)) {
        const parsed = Number(value);
        if (Number.isSafeInteger(parsed)) return parsed;
    }
    throw invalidQuery(`limit must be an integer between 1 and ${GALLERY_MAX_LIMIT}.`);
}

function normalizeOrigin(value: unknown): GalleryOriginFilter {
    if (value === undefined) return "all";
    if (typeof value !== "string") throw invalidQuery("origin must be all, generated, uploaded or unknown.");
    const trimmed = value.trim();
    if (trimmed === "" || trimmed === "all") return "all";
    if (trimmed === "generated" || trimmed === "uploaded" || trimmed === "unknown") return trimmed;
    throw invalidQuery("origin must be all, generated, uploaded or unknown.");
}

function normalizeGalleryQuery(query: Partial<GalleryQuery>): GalleryQuery {
    if (!isRecord(query)) throw invalidQuery("Gallery query parameters must be an object.");
    let limit = GALLERY_DEFAULT_LIMIT;
    if (query.limit !== undefined) {
        limit = readLimit(query.limit);
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > GALLERY_MAX_LIMIT) throw invalidQuery(`limit must be an integer between 1 and ${GALLERY_MAX_LIMIT}.`);
    }
    let sort: GallerySort = "newest";
    if (query.sort !== undefined) {
        if (query.sort !== "newest" && query.sort !== "oldest") throw invalidQuery("sort must be newest or oldest.");
        sort = query.sort;
    }
    let q: string | null = null;
    if (query.q !== undefined && query.q !== null) {
        if (typeof query.q !== "string") throw invalidQuery("q must be a string.");
        const trimmed = query.q.trim();
        q = trimmed.length > 0 ? trimmed : null;
    }
    let project: string | null = null;
    if (query.project !== undefined && query.project !== null) {
        if (typeof query.project !== "string") throw invalidQuery("project must be a string.");
        const trimmed = query.project.trim();
        project = trimmed.length > 0 && trimmed !== "all" ? trimmed : null;
    }
    const origin = normalizeOrigin(query.origin);
    let cursor: string | null = null;
    if (query.cursor !== undefined && query.cursor !== null) {
        decodeCursor(query.cursor, sort);
        cursor = query.cursor as string;
    }
    return { limit, cursor, q, project, origin, sort };
}

/** Validates raw HTTP query values (Express `req.query`) and applies the gallery defaults. */
export function parseGalleryQuery(raw: Record<string, unknown> = {}): GalleryQuery {
    if (!isRecord(raw)) throw invalidQuery("Gallery query parameters must be an object.");
    const query: Partial<GalleryQuery> = {};
    if (raw.limit !== undefined) query.limit = readLimit(raw.limit);
    if (raw.sort !== undefined) {
        if (typeof raw.sort !== "string") throw invalidQuery("sort must be newest or oldest.");
        query.sort = raw.sort as GallerySort;
    }
    if (raw.q !== undefined) {
        if (typeof raw.q !== "string") throw invalidQuery("q must be a string.");
        query.q = raw.q;
    }
    if (raw.project !== undefined) {
        if (typeof raw.project !== "string") throw invalidQuery("project must be a string.");
        query.project = raw.project;
    }
    if (raw.origin !== undefined) {
        if (typeof raw.origin !== "string") throw invalidQuery("origin must be all, generated, uploaded or unknown.");
        query.origin = raw.origin as GalleryOriginFilter;
    }
    if (raw.cursor !== undefined) {
        if (typeof raw.cursor !== "string") throw invalidCursor();
        query.cursor = raw.cursor;
    }
    return normalizeGalleryQuery(query);
}

function itemTime(item: GalleryImageItem): number {
    const time = Date.parse(item.createdAt);
    return Number.isFinite(time) ? time : 0;
}

/** Filters, sorts and cursor-paginates collected gallery items; identical rules on server and browser. */
export function queryGalleryImages(items: readonly GalleryImageItem[], query: Partial<GalleryQuery> = {}): GalleryPage {
    const normalized = normalizeGalleryQuery(query);
    const list = Array.isArray(items) ? items : [];
    const needle = normalized.q === null ? null : normalized.q.toLowerCase();
    const filtered = list.filter((item) => {
        if (normalized.origin !== "all" && item.origin !== normalized.origin) return false;
        if (normalized.project === "create") {
            if (item.source !== "create") return false;
        } else if (normalized.project === "unassigned") {
            if (item.project !== null) return false;
        } else if (normalized.project !== null && item.project?.id !== normalized.project) return false;
        if (needle !== null) {
            const fields = [item.title, item.prompt, item.project?.title ?? null];
            if (!fields.some((field) => field !== null && field.toLowerCase().includes(needle))) return false;
        }
        return true;
    });
    const sorted = [...filtered].sort((left, right) => {
        const leftTime = itemTime(left), rightTime = itemTime(right);
        if (leftTime !== rightTime) {
            if (normalized.sort === "newest") return leftTime > rightTime ? -1 : 1;
            return leftTime < rightTime ? -1 : 1;
        }
        return compareText(left.storageKey, right.storageKey);
    });
    const total = sorted.length;
    let start = 0;
    if (normalized.cursor !== null) {
        const { t, k } = decodeCursor(normalized.cursor, normalized.sort);
        const index = sorted.findIndex((item) => {
            const time = itemTime(item);
            if (time !== t) return normalized.sort === "newest" ? time < t : time > t;
            return item.storageKey > k;
        });
        start = index === -1 ? sorted.length : index;
    }
    const pageItems = sorted.slice(start, start + normalized.limit);
    const hasMore = start + pageItems.length < total;
    const last = pageItems[pageItems.length - 1];
    const nextCursor = hasMore && last ? encodeCursor(itemTime(last), last.storageKey, normalized.sort) : null;
    return { items: pageItems, nextCursor, total };
}
