import { z } from "zod";
import { GALLERY_DEFAULT_LIMIT } from "@infinite-canvas/shared/gallery";
import { buildGalleryApiSearch } from "./url-state";
import { GalleryAssetError, type GalleryAdapter, type GalleryAdapterQuery, type GalleryPageView } from "./runtime";

export const GALLERY_ENDPOINT = "/api/gallery";
const GALLERY_ASSET_ROOT = "/api/assets";

export class GalleryHttpError extends Error {
    constructor(readonly status: number, readonly code: string | null, message: string) {
        super(message);
        this.name = "GalleryHttpError";
    }
}

const galleryResponseItemSchema = z.object({
    id: z.string().min(1),
    storageKey: z.string().min(1),
    title: z.string().nullable(),
    prompt: z.string().nullable(),
    model: z.string().nullable(),
    origin: z.enum(["generated", "uploaded", "unknown"]),
    source: z.enum(["canvas", "create", "library", "storage"]),
    generationType: z.enum(["generation", "edit"]).nullable(),
    createdAt: z.string(),
    width: z.number().nullable(),
    height: z.number().nullable(),
    bytes: z.number().nullable(),
    mimeType: z.string().nullable(),
    project: z.object({ id: z.string(), title: z.string() }).nullable(),
    node: z.object({ id: z.string(), title: z.string().nullable() }).nullable(),
    imageUrl: z.string().min(1).optional(),
    previewUrl: z.string().min(1).optional(),
}).passthrough();

const galleryResponseSchema = z.object({
    items: z.array(galleryResponseItemSchema),
    nextCursor: z.string().min(1).nullable(),
    total: z.number().int().nonnegative(),
});

const galleryErrorSchema = z.object({
    error: z.union([
        z.string(),
        z.object({ code: z.string().optional(), message: z.string().optional() }),
    ]).optional(),
});

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
    return signal?.aborted === true || (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError");
}

function parseErrorBody(body: unknown): { code: string | null; message: string | null } {
    const parsed = galleryErrorSchema.safeParse(body);
    if (!parsed.success) return { code: null, message: null };
    const error = parsed.data.error;
    if (typeof error === "string") {
        const message = error.trim();
        return { code: null, message: message || null };
    }
    const message = error?.message?.trim() ?? "";
    return { code: error?.code ?? null, message: message || null };
}

function friendlyHttpError(status: number, body: unknown): GalleryHttpError {
    const detail = parseErrorBody(body);
    if (status === 401) {
        return new GalleryHttpError(status, detail.code ?? "UNAUTHORIZED", "Your session has expired. Sign in again to view the gallery.");
    }
    if (status === 400) {
        return new GalleryHttpError(status, detail.code ?? "GALLERY_INVALID_QUERY", detail.message ?? "The gallery request was invalid.");
    }
    return new GalleryHttpError(status, detail.code, "The gallery is unavailable right now. Make sure the local app is still running and try again.");
}

function invalidResponse(): GalleryHttpError {
    return new GalleryHttpError(200, "GALLERY_INVALID_RESPONSE", "The gallery returned an unexpected response.");
}

function parseGalleryPage(body: unknown): GalleryPageView {
    const parsed = galleryResponseSchema.safeParse(body);
    if (!parsed.success) throw invalidResponse();
    return { items: parsed.data.items, nextCursor: parsed.data.nextCursor, total: parsed.data.total };
}

function assetUrl(collection: "images" | "previews", storageKey: string): string {
    return `${GALLERY_ASSET_ROOT}/${collection}/${encodeURIComponent(storageKey)}`;
}

async function fetchAssetBlob(url: string, signal?: AbortSignal): Promise<Blob> {
    let response: Response;
    try {
        response = await fetch(url, { signal, credentials: "same-origin" });
    } catch (error) {
        if (isAbortError(error, signal)) throw error;
        throw new GalleryAssetError("The image could not be loaded.");
    }
    if (!response.ok) throw new GalleryAssetError("The image could not be loaded.");
    return response.blob();
}

/** Local-app adapter: GET /api/gallery (relative URL, same-origin cookies) and /api/assets for previews/originals. */
export function createHttpGallery(): GalleryAdapter {
    return {
        async list(query: GalleryAdapterQuery = {}, signal?: AbortSignal): Promise<GalleryPageView> {
            const limit = query.limit ?? GALLERY_DEFAULT_LIMIT;
            const search = buildGalleryApiSearch({ ...query, limit });
            const url = search ? `${GALLERY_ENDPOINT}?${search}` : GALLERY_ENDPOINT;
            let response: Response;
            try {
                response = await fetch(url, { signal, credentials: "same-origin", headers: { Accept: "application/json" } });
            } catch (error) {
                if (isAbortError(error, signal)) throw error;
                throw new GalleryHttpError(0, "GALLERY_UNREACHABLE", "Could not reach the gallery. Make sure the app is still running and try again.");
            }
            if (!response.ok) {
                const body = await response.json().catch(() => null);
                throw friendlyHttpError(response.status, body);
            }
            const body = await response.json().catch(() => null);
            return parseGalleryPage(body);
        },
        async readThumbnail(item, signal) {
            const preview = item.previewUrl || assetUrl("previews", item.storageKey);
            try {
                return await fetchAssetBlob(preview, signal);
            } catch (error) {
                if (isAbortError(error, signal)) throw error;
                const original = item.imageUrl || assetUrl("images", item.storageKey);
                if (original === preview) throw error;
                return fetchAssetBlob(original, signal);
            }
        },
        readOriginal(item, signal) {
            return fetchAssetBlob(item.imageUrl || assetUrl("images", item.storageKey), signal);
        },
    };
}
