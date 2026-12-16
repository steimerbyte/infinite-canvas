import type { StorageMode } from "./runtime.js";
import type { CanvasDocument, CanvasWebVideoTask, PluginStandaloneWork } from "./canvas/schema/canvas.js";
import type { ChatSyncRecord, ProjectDeletion, StorageRecord, WorkSyncRecord } from "./storage-data.js";
export type { ChatSyncRecord, WorkSyncRecord } from "./storage-data.js";
import type { ArchiveInstall, ArchivePreferences } from "./work-archive.js";
import type { PluginSyncDomainSnapshot } from "./sync-data.js";
import type { PluginTaskTarget, WebPluginVideoReceipt } from "./model-http.js";
import type { VideoTaskIdentity } from "./model-execution.js";
import type { AssetLibraryEdits } from "./sync-records.js";

/**
 * Collection of business records; the implementation handles persistence and does not depend on a specific runtime.
 * The images, media, and plugin file collections store binary originals: each new piece of content is written under a new key and never overwritten afterward;
 * business deletion removes only records, not originals; originals not referenced by any record are actively cleaned up by the user in local storage.
 */
export interface StorageCollection {
    getItem<T>(key: string): Promise<T | null>;
    setItem<T>(key: string, value: T): Promise<T>;
    removeItem(key: string): Promise<void>;
    clear(): Promise<void>;
    iterate<T, R>(iterator: (value: T, key: string, index: number) => R): Promise<R | void>;
    tombstones?(): Promise<{ key: string; deletedAt: string }[]>;
    subscribe?(listener: (key: string | null) => void): () => void;
}

/**
 * Business storage selected when the app starts; caches and device preferences are managed separately.
 */
export interface StorageAdapter {
    readonly kind: StorageMode;
    readonly state: StorageCollection;
    /** Only the web host stores a digest of the original channel credentials; regular project documents and plugins never carry it. */
    canvasVideoConnection?(task: CanvasWebVideoTask, identity: string, originalFingerprint?: string): Promise<string | null>;
    readonly pluginVideoTasks?: {
        prepare(): Promise<void>;
        read(id: string, target: PluginTaskTarget): Promise<WebPluginVideoReceipt>;
        save(next: WebPluginVideoReceipt, previous?: VideoTaskIdentity, blob?: Blob): Promise<WebPluginVideoReceipt>;
    };
    readonly projects: StorageCollection & {
        deleteProject?(key: string, deletion: ProjectDeletion): Promise<StorageRecord<CanvasDocument>>;
    };
    readonly works: StorageCollection & {
        create(work: PluginStandaloneWork): Promise<boolean>;
        syncRecords(): Promise<WorkSyncRecord[]>;
        compareSync(expected: WorkSyncRecord | null, next: WorkSyncRecord): Promise<boolean>;
    };
    readonly preferences: StorageCollection;
    /** Original images; thumbnails are stored in previews under the same key. */
    readonly images: StorageCollection;
    readonly previews: StorageCollection;
    readonly media: StorageCollection;
    readonly imageRecords: StorageCollection;
    readonly videoRecords: StorageCollection;
    readonly audioRecords: StorageCollection;
    readonly agentRecords: StorageCollection;
    readonly chats: StorageCollection & {
        syncRecords(): Promise<ChatSyncRecord[]>;
        compareSync(expected: ChatSyncRecord | null, next: ChatSyncRecord): Promise<boolean>;
        deleteThread(id: string, projectId: string, updatedAt: string): Promise<void>;
    };
    /** Work archive import: writes originals first, then canvases, works, and chat records. */
    installArchive(install: ArchiveInstall, preferences?: ArchivePreferences): Promise<void>;
    editAssetLibrary(edits: AssetLibraryEdits): Promise<void>;
    comparePluginSyncData(owner: string, domainId: string, expected: PluginSyncDomainSnapshot | null, next: PluginSyncDomainSnapshot): Promise<boolean>;
    pluginFiles(pluginId: string): StorageCollection;
    pluginData(pluginId: string): StorageCollection;
}
