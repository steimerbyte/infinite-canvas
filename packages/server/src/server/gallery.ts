import type { Express } from "express";
import type { CanvasDocument } from "@infinite-canvas/shared/canvas/schema/canvas";
import {
    collectGalleryImages, galleryLibraryAssets, GalleryQueryError, parseGalleryQuery, queryGalleryImages,
    type GalleryApiItem, type GalleryImageItem,
} from "@infinite-canvas/shared/gallery";
import type { StorageRecord } from "@infinite-canvas/shared/storage-data";
import type { FsStorage } from "../storage/fs-storage.js";

const GALLERY_ROUTE = "/api/gallery";

function apiItem(item: GalleryImageItem): GalleryApiItem {
    const key = encodeURIComponent(item.storageKey);
    return { ...item, imageUrl: `/api/assets/images/${key}`, previewUrl: `/api/assets/previews/${key}` };
}

/**
 * GET-only gallery over the current workspace: projects, Create image records, the asset library state and image
 * originals (`images`, never previews/media) are each read once per request. Syntactically corrupt JSON files are
 * logged and skipped per source (projects, imageRecords, library state, image metadata) so they cannot block the
 * remaining items; missing originals still produce items with API URLs. No paths or storage errors are returned.
 */
export function mountGallery(app: Express, storage: FsStorage) {
    app.get(GALLERY_ROUTE, async (req, res) => {
        try {
            const query = parseGalleryQuery(req.query as Record<string, unknown>);
            const [projects, imageRecords, libraryRecord, images] = await Promise.all([
                storage.list("projects", { tolerant: true }),
                storage.list("imageRecords", { tolerant: true }),
                storage.readTolerant("library", "state"),
                storage.listImageAssets(),
            ]);
            const items = collectGalleryImages({
                projects: projects as StorageRecord<CanvasDocument>[],
                imageRecords,
                assets: galleryLibraryAssets(libraryRecord?.value ?? null),
                images,
            });
            const page = queryGalleryImages(items, query);
            res.json({ items: page.items.map(apiItem), nextCursor: page.nextCursor, total: page.total });
        } catch (error) {
            if (error instanceof GalleryQueryError) return void res.status(400).json({ ok: false, error: { code: error.code, message: error.message } });
            throw error;
        }
    });
    app.all(GALLERY_ROUTE, (_req, res) => {
        res.setHeader("Allow", "GET");
        res.status(405).json({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Only GET is supported for the gallery." } });
    });
}
