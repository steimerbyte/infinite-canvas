import { appDatabase } from "@workbench/utils/indexed-db";
import { StorageError } from "@infinite-canvas/shared/storage-data";

export const pluginVideoTaskStore = "plugin_video_tasks";

export const browserStores: Record<string, string> = {
    state: "app_state", projects: "projects_v1", works: "works", preferences: "device_preferences",
    images: "image_files", previews: "image_previews", media: "media_files",
    imageRecords: "image_generation_logs", videoRecords: "video_generation_logs", audioRecords: "audio_generation_logs", agentRecords: "create_agent_records", chats: "agent_chat", promptCache: "prompt_cache",
};

export const localforageBlobProbe = "local-forage-detect-blob-support";

// Colons cannot appear in plugin IDs; only owners whose names match localforage reserved stores need escaping.
export function pluginOwnerStore(owner: string) {
    return owner === localforageBlobProbe ? `plugin:${owner}` : owner;
}

const fixedStores = [...Object.values(browserStores), "workspace_config", "channels", pluginVideoTaskStore, localforageBlobProbe];

/** Finish schema upgrades before localforage starts business reads, avoiding closing an in-use connection while creating another store. */
export async function prepareBrowserStorage() {
    function open(version?: number) {
        return new Promise<number | undefined>((resolve, reject) => {
            const request = indexedDB.open(appDatabase, version);
            request.onupgradeneeded = () => {
                const db = request.result;
                for (const store of fixedStores) if (!db.objectStoreNames.contains(store)) {
                    db.createObjectStore(store);
                }
            };
            request.onerror = () => reject(new StorageError("STORAGE_UNAVAILABLE"));
            request.onsuccess = () => {
                const db = request.result;
                const missing = fixedStores.some((store) => !db.objectStoreNames.contains(store));
                db.close();
                resolve(missing ? db.version + 1 : undefined);
            };
        });
    }
    const next = await open();
    if (next !== undefined && await open(next) !== undefined) throw new StorageError("STORAGE_UNAVAILABLE");
}
