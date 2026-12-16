import type { StorageEntry, StorageUsage } from "@infinite-canvas/shared/storage-inspection";
import type { StorageReference } from "@infinite-canvas/shared/resource-references";
import type { ArchiveResource } from "@infinite-canvas/shared/work-archive";

export interface StorageInspectionAdapter {
    /**
     * Read per-category usage and space information for the current storage.
     */
    usage(): Promise<StorageUsage>;
    /**
     * List category contents without reading file bodies.
     */
    entries(category: string): Promise<StorageEntry[]>;
    /** Reads only saved business declarations; not sufficient grounds for deleting original files. */
    references(resource: ArchiveResource, signal?: AbortSignal): Promise<StorageReference[]>;
    /**
     * Read a record or file on demand; files always return a Blob.
     */
    read(category: string, key: string): Promise<unknown>;
    /**
     * Read only an existing image preview; return null when missing without loading the original image.
     */
    preview(key: string): Promise<Blob | null>;
    /**
     * Delete images, audio/video, and plugin files not referenced by any record; return the number of files cleaned and bytes freed.
     */
    cleanup(): Promise<{ files: number; bytes: number }>;
    /**
     * Open the local storage directory in the system file manager; available in local mode only.
     */
    openFolder?(): Promise<void>;
}

export let storageInspection: StorageInspectionAdapter;

export function initializeStorageInspection(adapter: StorageInspectionAdapter) {
    if (storageInspection) throw new Error("STORAGE_INSPECTION_ALREADY_INITIALIZED");
    storageInspection = adapter;
}
