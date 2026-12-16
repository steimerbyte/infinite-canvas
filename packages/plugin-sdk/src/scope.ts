import { PluginError } from "@infinite-canvas/shared/plugins";

export type PluginCleanup = () => void | Promise<void>;

/**
 * Cancellation signal and resource cleanup owned by a plugin instance; manages only resource ownership, not a service container.
 */
export class PluginScope {
    private controller = new AbortController();
    private cleanups = new Set<() => Promise<void>>();
    private closing?: Promise<void>;
    readonly signal = this.controller.signal;

    assertActive() {
        if (this.signal.aborted) throw new PluginError("PLUGIN_INACTIVE");
    }

    add(cleanup: PluginCleanup) {
        this.assertActive();
        let pending: Promise<void> | undefined;
        const dispose = () => {
            if (!pending) {
                pending = Promise.resolve().then(cleanup);
                void pending.then(() => this.cleanups.delete(dispose), () => {});
            }
            return pending;
        };
        this.cleanups.add(dispose);
        return dispose;
    }

    track<T>(action: () => T): T {
        this.assertActive();
        let complete!: () => void;
        const settled = new Promise<void>((resolve) => { complete = resolve; });
        // When deactivating, wait up to 10 seconds for in-flight calls; calls that do not respond to cancellation will not block deactivation.
        const release = this.add(() => new Promise<void>((resolve) => { const timer = setTimeout(resolve, 10000); void settled.then(() => { clearTimeout(timer); resolve(); }); }));
        const finish = () => { complete(); void release(); };
        try {
            const result = action();
            if (result && typeof (result as unknown as Promise<unknown>).then === "function") return Promise.resolve(result).finally(finish) as unknown as T;
            finish();
            return result;
        } catch (error) { finish(); throw error; }
    }

    cancel() {
        if (!this.signal.aborted) this.controller.abort(new PluginError("PLUGIN_INACTIVE"));
    }

    close(): Promise<void> {
        if (this.closing) return this.closing;
        this.closing = Promise.resolve().then(async () => {
            const errors: unknown[] = [];
            for (const cleanup of [...this.cleanups].reverse()) {
                try { await cleanup(); } catch (error) { errors.push(error); }
            }
            this.cleanups.clear();
            if (errors.length) throw new AggregateError(errors, "Plugin cleanup failed on exit");
        });
        this.cancel();
        return this.closing;
    }
}
