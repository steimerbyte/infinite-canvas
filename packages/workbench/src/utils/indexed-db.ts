import { StorageError } from "@infinite-canvas/shared/storage-data";

/** Uses an independent database name since 1.0; browser data left by 0.x versions is not read. */
export const appDatabase = "infinite-canvas-v1";
export const pluginDataDatabase = "infinite-canvas-v1-plugins";
export const pluginFilesDatabase = "infinite-canvas-v1-plugin-files";

/** Open only an already-created database so read operations do not create an empty one. */
export function openDatabase(name: string) {
    return new Promise<IDBDatabase | null>((resolve, reject) => {
        let missing = false;
        const request = indexedDB.open(name);
        request.onupgradeneeded = () => { missing = true; request.transaction!.abort(); };
        request.onerror = () => missing ? resolve(null) : reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });
}

export function readIDBRequest<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/** action waits only for IndexedDB requests within this transaction; the receipt is the actual complete or abort event. */
export async function browserStorageTransaction<T>(stores: string[], mode: IDBTransactionMode, action: (tx: IDBTransaction) => Promise<T>, options?: IDBTransactionOptions): Promise<T> {
    const db = await openDatabase(appDatabase).catch(() => null);
    if (!db) throw new StorageError("STORAGE_UNAVAILABLE");
    try {
        return await new Promise<T>((resolve, reject) => {
            const tx = db.transaction(stores, mode, options);
            let value: T, failure: unknown;
            tx.oncomplete = () => failure ? reject(failure) : resolve(value);
            tx.onabort = () => reject(failure ?? new StorageError("STORAGE_UNAVAILABLE"));
            action(tx).then((result) => { value = result; }, (cause) => {
                failure = cause instanceof StorageError ? cause : new StorageError("STORAGE_UNAVAILABLE");
                try { tx.abort(); } catch { /* A transaction already finishing still reports via the events above. */ }
            });
        });
    } catch (error) {
        throw error instanceof StorageError ? error : new StorageError("STORAGE_UNAVAILABLE");
    } finally { db.close(); }
}
