import { GALLERY_EPOCH, type GalleryImageItem } from "@infinite-canvas/shared/gallery";
import { formatBytes } from "../../lib/image-utils";
import type { GalleryItem } from "./runtime";

const MIME_FORMATS: Record<string, string> = {
    "image/png": "PNG",
    "image/jpeg": "JPEG",
    "image/jpg": "JPEG",
    "image/webp": "WEBP",
    "image/gif": "GIF",
    "image/avif": "AVIF",
    "image/svg+xml": "SVG",
    "image/bmp": "BMP",
    "image/tiff": "TIFF",
};

const MIME_EXTENSIONS: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
    "image/svg+xml": "svg",
    "image/bmp": "bmp",
    "image/tiff": "tif",
};

export function formatGalleryMime(mimeType: string | null | undefined): string {
    const raw = mimeType?.trim();
    if (!raw) return "";
    const normalized = raw.toLowerCase();
    const known = MIME_FORMATS[normalized];
    if (known) return known;
    const subtype = normalized.startsWith("image/") ? normalized.slice("image/".length) : normalized;
    return subtype.toUpperCase();
}

export function formatGalleryDimensions(width: number | null | undefined, height: number | null | undefined): string {
    if (typeof width !== "number" || typeof height !== "number" || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return "";
    }
    return `${Math.round(width)} × ${Math.round(height)}`;
}

export function formatGalleryFileSize(bytes: number | null | undefined): string {
    if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return "";
    return formatBytes(bytes);
}

/** Deterministic UTC date (`Mar 15, 2026`); returns "" on missing/invalid values and "Unknown date" for the gallery epoch sentinel. */
export function formatGalleryDate(createdAt: string | null | undefined): string {
    const raw = createdAt?.trim();
    if (!raw) return "";
    if (raw === GALLERY_EPOCH) return "Unknown date";
    const time = Date.parse(raw);
    if (!Number.isFinite(time)) return "";
    return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(time));
}

/** `generated-<shortId>.<ext>` with only `[A-Za-z0-9_-]` in the stem so arbitrary storage keys are safe. */
export function galleryDownloadFilename(item: Pick<GalleryImageItem, "storageKey" | "mimeType">, mimeType?: string | null): string {
    const safeKey = item.storageKey.replace(/[^A-Za-z0-9_-]/g, "").toLowerCase();
    const shortId = safeKey.slice(-8) || "image";
    const resolvedMime = (mimeType?.trim() || item.mimeType?.trim() || "").toLowerCase();
    const known = MIME_EXTENSIONS[resolvedMime];
    const derived = resolvedMime.startsWith("image/") ? resolvedMime.slice("image/".length).replace(/[^a-z0-9]/g, "").slice(0, 8) : "";
    return `generated-${shortId}.${known || derived || "png"}`;
}

export function galleryItemTitle(item: Pick<GalleryImageItem, "title" | "prompt">): string {
    const title = item.title?.trim();
    if (title) return title;
    const firstLine = item.prompt?.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length > 0);
    return firstLine || "Generated image";
}

/** Prompt excerpt for cards; omitted when there is no prompt or it only repeats the title. */
export function galleryItemPromptExcerpt(item: Pick<GalleryImageItem, "title" | "prompt">): string {
    const prompt = item.prompt?.trim();
    const title = item.title?.trim();
    if (!prompt || !title || prompt === title) return "";
    return prompt;
}

/** Origin shown on cards and in the lightbox: Generated (optionally Edit), Uploaded, or Unknown. */
export function galleryOriginLabel(item: Pick<GalleryImageItem, "origin" | "generationType">): string {
    if (item.origin === "generated") return item.generationType === "edit" ? "Generated · Edit" : "Generated";
    if (item.origin === "uploaded") return "Uploaded";
    return "Unknown";
}

/** Source context for items without a linked canvas project; project-linked items only show their origin here. */
export function gallerySourceDetail(item: Pick<GalleryImageItem, "origin" | "generationType" | "source" | "project">): string {
    const origin = galleryOriginLabel(item);
    if (item.project) return origin;
    if (item.source === "create") return `${origin} · Create`;
    if (item.source === "library") return `${origin} · Asset library`;
    if (item.source === "storage") return `${origin} · Image storage`;
    return origin;
}

export interface GalleryMetaRow {
    label: string;
    value: string;
}

type GalleryMetaSource = Pick<GalleryImageItem,
    "origin" | "generationType" | "source" | "project" | "node" | "model" | "width" | "height" | "bytes" | "mimeType" | "createdAt">;

/** Lightbox metadata rows; project and node only appear when the image is still linked to them. */
export function galleryMetaRows(item: GalleryMetaSource): GalleryMetaRow[] {
    const rows: GalleryMetaRow[] = [{ label: "Source", value: gallerySourceDetail(item) }];
    if (item.project) rows.push({ label: "Project", value: item.project.title?.trim() || "Untitled canvas" });
    if (item.node) rows.push({ label: "Node", value: item.node.title?.trim() || item.node.id });
    const model = item.model?.trim();
    if (model) rows.push({ label: "Model", value: model });
    const dimensions = formatGalleryDimensions(item.width, item.height);
    if (dimensions) rows.push({ label: "Dimensions", value: dimensions });
    const format = formatGalleryMime(item.mimeType);
    if (format) rows.push({ label: "Format", value: format });
    const size = formatGalleryFileSize(item.bytes);
    if (size) rows.push({ label: "Size", value: size });
    const created = formatGalleryDate(item.createdAt);
    if (created) rows.push({ label: "Created", value: created });
    return rows;
}

/** Wide or tall images are letterboxed in the 4:3 card frame instead of cropped. */
export function galleryThumbnailFit(width: number | null | undefined, height: number | null | undefined): "cover" | "contain" {
    if (typeof width !== "number" || typeof height !== "number" || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return "cover";
    }
    const ratio = width / height;
    return ratio < 1 || ratio > 1.9 ? "contain" : "cover";
}

export function stepGalleryIndex(current: number, delta: -1 | 1, total: number): number {
    if (total <= 0) return -1;
    if (!Number.isFinite(current)) return 0;
    return Math.min(total - 1, Math.max(0, Math.trunc(current) + delta));
}

export type GalleryEmptyKind = "grid" | "empty" | "no-match";

/** Decides between the populated grid, the first-run empty state, and the filtered no-match state. */
export function galleryEmptyState(input: { total: number; itemCount: number; hasFilters: boolean }): GalleryEmptyKind {
    if (input.itemCount > 0 || input.total > 0) return "grid";
    return input.hasFilters ? "no-match" : "empty";
}

/** Resolves the currently displayed item id/index, tolerating ids that vanished after a filter change or refetch. */
export function resolveGallerySelection(items: readonly GalleryItem[], selectedId: string | null): number {
    if (!selectedId) return -1;
    return items.findIndex((item) => item.id === selectedId);
}

/** Flattens loaded pages and drops duplicate storage keys that can slip in when new assets land between page requests. */
export function mergeGalleryPages(pages: readonly { items: readonly GalleryItem[] }[] | undefined): GalleryItem[] {
    if (!pages?.length) return [];
    const seen = new Set<string>();
    const items: GalleryItem[] = [];
    for (const page of pages) {
        for (const item of page.items) {
            const key = item.storageKey || item.id;
            if (seen.has(key)) continue;
            seen.add(key);
            items.push(item);
        }
    }
    return items;
}

export function galleryErrorMessage(error: unknown): string {
    if (error instanceof Error) {
        const message = error.message.trim();
        if (message && message !== "AbortError" && error.name !== "AbortError" && error.name !== "CancelledError") return message;
    }
    return "The gallery could not be loaded right now. Please try again.";
}
