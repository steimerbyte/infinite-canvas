import { storage } from "@workbench/services/storage/runtime";

/**
 * Local settings are coalesced over a one-second window; while a write is still in progress, only the latest snapshot is kept.
 * Before using settings, flush early and await the receipt to avoid reading stale configuration.
 */
export function createSettingsWriter<T>(write: (value: T) => Promise<void>) {
    let saved = Promise.resolve();
    let settled = saved;
    let queued: { value: T; start: () => void } | undefined;
    let saving = false;

    return {
        get saving() { return saving; },
        save(value: T) {
            if (queued) {
                queued.value = value;
                return saved;
            }

            const batch = { value, start() {} };
            let ready: Promise<void> | undefined;
            if (storage.kind === "server") {
                ready = new Promise<void>((resolve) => {
                    const timer = setTimeout(resolve, 1000);
                    batch.start = () => { clearTimeout(timer); resolve(); };
                });
                queued = batch;
            }

            saving = true;
            const next = Promise.all([settled, ready]).then(() => {
                if (queued === batch) queued = undefined;
                return write(batch.value);
            }).finally(() => {
                if (saved === next) saving = false;
            });
            saved = next;
            // The failure receipt is still returned to the caller so the next edit can continue saving.
            settled = saved.catch(() => undefined);
            return saved;
        },
        async flush() {
            let current: Promise<void>;
            do {
                queued?.start();
                current = saved;
                await current;
            } while (current !== saved);
        },
    };
}
