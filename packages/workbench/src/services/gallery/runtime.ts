import type { GalleryApiItem, GalleryImageItem, GalleryPage, GalleryQuery, GallerySort } from "@infinite-canvas/shared/gallery";

/** Gallery item as delivered by an adapter: browser items carry the shared fields only, HTTP items also carry asset URLs. */
export type GalleryItem = GalleryImageItem & Partial<Pick<GalleryApiItem, "imageUrl" | "previewUrl">>;

export type GalleryPageView = Omit<GalleryPage, "items"> & { items: GalleryItem[] };

export interface GalleryAdapterQuery {
    limit?: number;
    cursor?: string | null;
    q?: string | null;
    project?: string | null;
    origin?: GalleryQuery["origin"] | null;
    sort?: GallerySort;
}

export interface GalleryAdapter {
    /** One filtered, sorted, cursor-paginated page of generated images. */
    list(query?: GalleryAdapterQuery, signal?: AbortSignal): Promise<GalleryPageView>;
    /** Preview-first thumbnail blob; falls back to the untouched original on demand when no preview exists. */
    readThumbnail(item: GalleryItem, signal?: AbortSignal): Promise<Blob>;
    /** Untouched original blob for the lightbox and downloads. */
    readOriginal(item: GalleryItem, signal?: AbortSignal): Promise<Blob>;
}

export class GalleryAssetError extends Error {
    constructor(message = "The image could not be loaded.") {
        super(message);
        this.name = "GalleryAssetError";
    }
}

export let gallery: GalleryAdapter;

export function initializeGallery(adapter: GalleryAdapter) {
    if (gallery) throw new Error("GALLERY_ALREADY_INITIALIZED");
    gallery = adapter;
}

export function requireGallery(): GalleryAdapter {
    if (!gallery) throw new Error("The gallery is not available yet.");
    return gallery;
}
