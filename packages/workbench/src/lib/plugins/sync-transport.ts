import { SyncTransportError, type PluginSyncProgress, type PluginSyncTransport, type SyncTransportProbe, type SyncTransportSession } from "@infinite-canvas/plugin-sdk";
import type { RegisteredContribution } from "@infinite-canvas/plugin-sdk/runtime";
import { PluginScope } from "@infinite-canvas/plugin-sdk/scope";
import { PluginError, pluginErrorMessages } from "@infinite-canvas/shared/plugins";
import { StorageError } from "@infinite-canvas/shared/storage-data";
import type { SyncConnectionConfig } from "@infinite-canvas/shared/workspace-config";
import { network } from "@workbench/services/network/runtime";
import { confirmSyncConnection, readSyncConnection, saveSyncConnection } from "@workbench/stores/use-workspace-config-store";
import { pluginRegistry } from "./registry";
import { getPluginPackageName } from "./runtime";

type Entry = RegisteredContribution<PluginSyncTransport>;
type Counts = { id: string; title: string; count: number }[];
const probeMethods = new Set(["GET", "HEAD", "OPTIONS", "MKCOL", "PROPFIND"]);

function packageName(entry: Entry) {
    return getPluginPackageName(entry.pluginId);
}

const blockedPath = (part: string) => !part || part === "." || part === ".." || /[/\\]/.test(part);

/** Each driver can only access the selected connection's directory through this operation; tests only obtain directory status. */
function connectionOperation(config: SyncConnectionConfig, scope: PluginScope) {
    const url = URL.canParse(config.url) ? new URL(config.url) : null;
    const directory = Object.freeze(config.directory.split("/").filter(Boolean));
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || directory.some(blockedPath)) throw new PluginError("PLUGIN_INVALID");
    const base = url.href.replace(/\/+$/, "");
    const common = { url: config.url, directory, values: Object.freeze({ ...config.values }), signal: scope.signal };
    async function send(path: readonly string[], init: RequestInit, probe: boolean) {
        scope.assertActive();
        const method = (init.method ?? "GET").toUpperCase();
        const inside = directory.every((part, index) => part === path[index]);
        const ancestor = path.length <= directory.length && path.every((part, index) => part === directory[index]);
        if (path.some(blockedPath) || (probe ? !ancestor || !probeMethods.has(method) : !inside && !(ancestor && ["MKCOL", "PROPFIND"].includes(method)))) throw new PluginError("PLUGIN_INVALID");
        const target = base + "/" + path.map(encodeURIComponent).join("/");
        const mapped = network.url(target, "sync");
        if (network.kind === "server" && mapped === target && typeof location !== "undefined" && url.origin === location.origin) throw new PluginError("PLUGIN_INVALID");
        const signal = init.signal ? AbortSignal.any([scope.signal, init.signal]) : scope.signal;
        signal.throwIfAborted();
        const headers = new Headers(init.headers);
        const response = await fetch(mapped, { method, headers, body: init.body, cache: init.cache, signal, redirect: "manual", credentials: network.kind === "server" && mapped !== target ? "same-origin" : "omit" });
        signal.throwIfAborted();
        // Always stop on redirects so credentials are not sent to other addresses; separately prompt the user to enter the redirected address.
        if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400 && response.status !== 304)) {
            await response.body?.cancel();
            throw new SyncTransportError("REDIRECT", response.status ? `HTTP ${response.status}` : undefined);
        }
        if (mapped !== target && response.headers.get("x-canvas-sync-proxy") !== "1") {
            await response.body?.cancel();
            throw new PluginError("PLUGIN_OPERATION_FAILED");
        }
        if (!inside) {
            await response.body?.cancel();
            return new Response(null, { status: response.status });
        }
        return response;
    }
    const probe: SyncTransportProbe = { ...common, probe: (path, method, headers, signal) => scope.track(async () => {
        const response = await send(path, { method, headers, signal }, true);
        await response.body?.cancel();
        return response.status;
    }) };
    const session: SyncTransportSession = { ...common, request: (path, init) => scope.track(() => send(path, init, false)) };
    return { probe, session };
}

/** Held by the host's plugin settings view. The directory, plugin context, and capability list do not expose this operation permission. */
export function openSyncSettings(entry: Entry, view: PluginScope) {
    const check = () => { entry.assertActive(); view.assertActive(); };
    let running = false;
    const defaults = () => ({ url: "", directory: entry.value.defaultDirectory ?? "", values: Object.fromEntries(entry.value.fields.map(({ key }) => [key, ""])), lastSyncedAt: "" });
    return {
        async load() {
            return view.track(async () => {
                check();
                const saved = await readSyncConnection(entry.id, packageName(entry));
                check();
                if (!saved) return defaults();
                return { ...saved, values: Object.fromEntries(entry.value.fields.map(({ key }) => [key, saved.values[key] ?? ""])) };
            });
        },
        async run(action: "save" | "test" | "sync", input: SyncConnectionConfig, progress?: (event: PluginSyncProgress) => void): Promise<{ connection: SyncConnectionConfig; domains?: Counts }> {
            check();
            if (running) throw new PluginError("PLUGIN_CONFLICT");
            const config = structuredClone(input);
            if (Object.keys(config.values).some((key) => !entry.value.fields.some((field) => field.key === key))) throw new PluginError("PLUGIN_INVALID");
            const operation = new PluginScope();
            const source = AbortSignal.any([view.signal, entry.signal]);
            const cancel = () => operation.cancel();
            source.addEventListener("abort", cancel, { once: true });
            running = true;
            const execute = async () => {
                check();
                await saveSyncConnection(entry.id, packageName(entry), config);
                check();
                const saved = await readSyncConnection(entry.id, packageName(entry));
                check();
                if (!saved || saved.url !== config.url || saved.directory !== config.directory ||
                    Object.keys(saved.values).length !== Object.keys(config.values).length || Object.entries(config.values).some(([key, value]) => saved.values[key] !== value)) throw new PluginError("PLUGIN_CONFLICT");
                if (action === "save") return { connection: saved };
                const { probe, session } = connectionOperation(saved, operation);
                if (action === "test") {
                    await entry.value.test(probe);
                    check();
                    return { connection: saved };
                }
                const { syncWorkspaceData } = await import("@workbench/services/app-sync");
                const driver = await entry.value.open(session);
                check();
                const result = await syncWorkspaceData(driver, operation.signal, progress);
                check();
                await confirmSyncConnection(entry.id, packageName(entry), saved, result.syncedAt);
                check();
                return { connection: { ...saved, lastSyncedAt: result.syncedAt }, domains: result.domains };
            };
            const tracked = async () => {
                try { return await execute(); } finally { await operation.close(); }
            };
            try { return await view.track(() => pluginRegistry.track(entry, tracked)); }
            finally {
                source.removeEventListener("abort", cancel);
                await operation.close();
                running = false;
            }
        },
    };
}

export function syncStatusMessage(error: unknown) {
    const message = syncFailureMessage(error);
    // Plugins may ship their own SDK copy; read the remote reason by field rather than relying on instanceof.
    const detail = error && typeof error === "object" && "detail" in error && typeof error.detail === "string" ? error.detail : "";
    return detail ? `${message} Reason: ${detail}` : message;
}

function syncFailureMessage(error: unknown) {
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    switch (code) {
        case "REDIRECT": return "The service address redirected. Enter the full redirected service address.";
        case "AUTH": return "Authentication failed. Check the account, password, and directory permissions.";
        case "DIRECTORY": return "Unable to create the remote directory. Check the directory and write permissions.";
        case "TEST": return "Connection test failed. Check the address and directory permissions.";
        case "READ": return "Failed to read the remote file. Check the connection and try again.";
        case "WRITE": return "Upload failed. Check available space and write permissions.";
        case "REMOTE_CONFLICT": return "Another device updated the remote manifest. Sync again to merge the latest content.";
        case "REVISION_UNAVAILABLE": return "Unable to confirm the remote manifest version. Check whether the sync service supports versioned writes and whether the browser is allowed to read version info.";
        case "PLUGIN_INVALID": return "Check the service address, remote directory, and connection settings.";
        case "STORAGE_CHAT_PROJECT_MISSING": case "STORAGE_WORK_TIME_MISSING": return new StorageError(code).message;
        case "STORAGE_INVALID": return "Sync did not complete. Restore missing or corrupted original files and try again. If the remote directory is from an old version, keep the old directory and use a new empty directory.";
        case "PLUGIN_CONTRACT_MISMATCH": return "The plugin does not support this data version. Keep the original directory and sync again using a plugin that supports this version.";
        case "PLUGIN_INACTIVE": case "PLUGIN_SCOPE_CLOSED": return "Enabled plugins changed during sync. Please sync again.";
        case "PLUGIN_CHAT_BUSY": return pluginErrorMessages.PLUGIN_CHAT_BUSY;
        case "PLUGIN_CONFLICT": return "Sync encountered a conflict. Wait for edits on both sides to be saved and try again; close standalone works that are being edited first. If file contents differ between the two sides, keep both original files, re-import on one side, and update references.";
        case "STORAGE_UNAVAILABLE": return "Local data could not be read or saved. Make sure the workspace is available, save changes, and try again.";
        default: return "Operation did not complete. Check the connection, directory, and available space and try again.";
    }
}
