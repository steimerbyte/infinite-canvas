import localforage from "localforage";
import type { LocalModelRequest, ModelTaskTarget } from "@infinite-canvas/shared/model-http";

export type TaskOutboxEntry = { taskId: string; at: number; target?: ModelTaskTarget; request: LocalModelRequest };

export type TaskOutboxStore = {
    getItem<T>(key: string): Promise<T | null>;
    setItem<T>(key: string, value: T): Promise<T>;
    removeItem(key: string): Promise<void>;
    keys(): Promise<string[]>;
};

/** Outgoing request buffer: a task request is written here before it is sent, so a reload during submission can replay it with the same task ID. */
export const TASK_OUTBOX_TTL_MS = 7 * 24 * 60 * 60_000;

export function createTaskOutbox(store: TaskOutboxStore) {
    return {
        async put(entry: TaskOutboxEntry) {
            try { await store.setItem(entry.taskId, entry); }
            catch (error) { console.warn("[task-outbox] could not persist the outgoing request", error); }
        },
        async get(taskId: string) {
            try { return (await store.getItem<TaskOutboxEntry>(taskId)) ?? undefined; }
            catch { return undefined; }
        },
        async remove(taskId: string) {
            try { await store.removeItem(taskId); }
            catch (error) { console.warn("[task-outbox] could not clear the buffered request", error); }
        },
        async prune(now = Date.now()) {
            try {
                for (const key of await store.keys()) {
                    const entry = await store.getItem<TaskOutboxEntry>(key);
                    if (!entry || now - entry.at > TASK_OUTBOX_TTL_MS) await store.removeItem(key);
                }
            } catch { /* best effort when browser storage is unavailable */ }
        },
    };
}

export const taskOutbox = createTaskOutbox(localforage.createInstance({ name: "infinite-canvas", storeName: "task_outbox" }));
void taskOutbox.prune();
