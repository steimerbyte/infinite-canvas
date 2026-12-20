import { collectGalleryImages, GALLERY_DEFAULT_LIMIT, galleryLibraryAssets, queryGalleryImages, type GalleryLibraryAsset, type GalleryStorageImage } from "@infinite-canvas/shared/gallery";
import type { CanvasDocument } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { StorageAdapter, StorageCollection } from "@infinite-canvas/shared/storage";
import type { StorageRecord } from "@infinite-canvas/shared/storage-data";
import { assetLibraryKey } from "@infinite-canvas/shared/sync-records";
import { GalleryAssetError, type GalleryAdapter, type GalleryAdapterQuery, type GalleryPageView } from "./runtime";

/**
 * Reads a browser collection as storage records. `iterate` yields raw stored values in localforage order, so each
 * `(value, key)` pair is wrapped back into `{ key, value }`; explicit tombstones from the adapter (if any) are added
 * so the shared collector performs all tombstone filtering identically to the server.
 */
export async function readGalleryCollectionRecords(collection: StorageCollection): Promise<StorageRecord[]> {
    const records: StorageRecord[] = [];
    await collection.iterate<unknown, void>((value, key) => {
        if (typeof key !== "string" || key.length === 0) return;
        records.push({ key, value: (value === undefined ? null : value) as StorageRecord["value"] });
    });
    if (collection.tombstones) {
        for (const tombstone of await collection.tombstones()) {
            if (typeof tombstone?.key !== "string" || tombstone.key.length === 0) continue;
            records.push({
                key: tombstone.key,
                value: null,
                ...(typeof tombstone.deletedAt === "string" ? { deletedAt: tombstone.deletedAt } : {}),
            });
        }
    }
    return records;
}

/** Asset-library image metadata persisted under `state[assetLibraryKey]` (JSON `{state:{assets}}`). */
export async function readGalleryLibraryAssets(state: StorageCollection): Promise<readonly GalleryLibraryAsset[]> {
    const raw = await state.getItem<string>(assetLibraryKey);
    if (raw === null || raw === undefined) return [];
    return galleryLibraryAssets(raw);
}

/** Orphaned/referenced original blobs from the `images` collection (never `previews`), image/* only. */
export async function readGalleryStorageImages(images: StorageCollection): Promise<GalleryStorageImage[]> {
    const entries: GalleryStorageImage[] = [];
    await images.iterate<unknown, void>((value, key) => {
        if (typeof key !== "string" || key.length === 0) return;
        if (typeof Blob === "undefined" || !(value instanceof Blob)) return;
        if (!value.type.toLowerCase().startsWith("image/")) return;
        entries.push({ key, mimeType: value.type || null, bytes: value.size, createdAt: null });
    });
    return entries;
}

type BrowserGalleryStorage = Pick<StorageAdapter, "projects" | "imageRecords" | "state" | "images" | "previews">;

/** Browser-only (pure web) adapter: identical collection/filter/sort/pagination logic as the server via shared gallery. */
export function createBrowserGallery(storage: BrowserGalleryStorage): GalleryAdapter {
    return {
        async list(query: GalleryAdapterQuery = {}, signal?: AbortSignal): Promise<GalleryPageView> {
            signal?.throwIfAborted();
            const [projects, imageRecords, assets, images] = await Promise.all([
                readGalleryCollectionRecords(storage.projects),
                readGalleryCollectionRecords(storage.imageRecords),
                readGalleryLibraryAssets(storage.state),
                readGalleryStorageImages(storage.images),
            ]);
            signal?.throwIfAborted();
            const items = collectGalleryImages({
                projects: projects as StorageRecord<CanvasDocument>[],
                imageRecords,
                assets,
                images,
            });
            return queryGalleryImages(items, {
                limit: query.limit ?? GALLERY_DEFAULT_LIMIT,
                ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
                ...(query.q !== undefined ? { q: query.q } : {}),
                ...(query.project !== undefined ? { project: query.project } : {}),
                ...(query.origin != null ? { origin: query.origin } : {}),
                sort: query.sort ?? "newest",
            });
        },
        async readThumbnail(item, signal) {
            signal?.throwIfAborted();
            const preview = await storage.previews.getItem<Blob>(item.storageKey);
            signal?.throwIfAborted();
            if (preview instanceof Blob) return preview;
            return readStoredOriginal(storage, item.storageKey, signal);
        },
        readOriginal(item, signal) {
            return readStoredOriginal(storage, item.storageKey, signal);
        },
    };
}

async function readStoredOriginal(storage: Pick<StorageAdapter, "images">, storageKey: string, signal?: AbortSignal): Promise<Blob> {
    signal?.throwIfAborted();
    const original = await storage.images.getItem<Blob>(storageKey);
    signal?.throwIfAborted();
    if (original instanceof Blob) return original;
    throw new GalleryAssetError("The image file is missing from browser storage.");
}
