import axios, { type AxiosRequestConfig } from "axios";
import { ModelExecutionError, modelErrorMessages, type ModelErrorCode } from "@infinite-canvas/shared/model-http";
import { getCodec } from "./codec.js";
import { CHANNEL_KEY_SENTINEL, createGateway } from "./gateway.js";
import { BROWSER_REALM_SOURCE, NODE_REALM_SOURCE } from "./realm.js";
import type { PluginHttpOptions, ScriptArgs, ScriptHost, ScriptStreamOptions } from "./types.js";

/** A realm that outlives this is a hung script; the run fails with MODEL_TIMEOUT and the realm is torn down. */
export const REALM_DEADLINE_MS = 30 * 60_000;

export type RealmOptions = {
    /** Realm lifetime cap; defaults to REALM_DEADLINE_MS. */
    deadlineMs?: number;
    /** Forces a transport instead of following the host environment. */
    realm?: "node" | "browser";
    /** Reports the spawned realm process, so callers can observe that it is really gone. */
    onSpawn?: (info: { pid?: number }) => void;
};

type Realm = {
    send: (message: unknown) => void;
    onMessage: (handler: (message: Record<string, unknown>) => void) => void;
    onClose: (handler: (reason: string) => void) => void;
    terminate: () => void;
};

/** Structural shapes for the Node transport: this package ships no Node types and is also bundled for the browser. */
type NodeChild = {
    pid?: number;
    connected: boolean;
    send: (message: unknown) => boolean;
    on: (event: string, handler: (...values: unknown[]) => void) => unknown;
    kill: (signal?: string) => boolean;
};
type NodeProcess = { execPath: string; versions?: { node?: string }; allowedNodeEnvironmentFlags?: { has(flag: string): boolean } };

/** Node globals are read through this declaration: the package ships no Node types and is also bundled for the browser. */
declare const process: NodeProcess | undefined;

/** This package's lib is ES2022, which predates Promise.withResolvers; Node 22 and current browsers provide it. */
type WithResolvers = { withResolvers<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason?: unknown) => void } };

/** Kept behind a variable specifier so browser bundles never try to resolve the Node builtin. */
const nodeImport = (specifier: string) => import(/* @vite-ignore */ specifier);

async function createRealm(options: RealmOptions): Promise<Realm> {
    const kind = options.realm
        ?? (typeof process !== "undefined" && process?.versions?.node ? "node"
            : typeof Worker !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? "browser" : undefined);
    try {
        if (kind === "node") {
            // The shape is checked by the Node runtime that owns this module; the cast only replaces missing types.
            const childProcess = await nodeImport("node:child_process") as { spawn: (command: string, args: string[], options: Record<string, unknown>) => NodeChild };
            // Node 22.13+ and 24 use --permission; older Node 22 releases use --experimental-permission. Without any
            // --allow-* flag both deny fs and child_process; the bootstrap arrives through -e, so the realm needs
            // neither. An empty environment keeps inherited NODE_OPTIONS from widening the permissions. Network access
            // has no permission flag, which stays a residual risk.
            const permissionFlag = process!.allowedNodeEnvironmentFlags?.has("--permission") ? "--permission" : "--experimental-permission";
            const child = childProcess.spawn(process!.execPath, [permissionFlag, "--input-type=module", "-e", NODE_REALM_SOURCE], {
                stdio: ["ignore", "ignore", "ignore", "ipc"],
                serialization: "advanced",
                env: {},
            });
            options.onSpawn?.({ pid: child.pid });
            return {
                send: (message) => { if (child.connected) child.send(message); },
                onMessage: (handler) => { child.on("message", (message) => handler(message as Record<string, unknown>)); },
                onClose: (handler) => {
                    child.on("error", (error) => handler(error instanceof Error ? error.message : String(error)));
                    child.on("exit", (code, signal) => handler(`The call script realm exited (${code ?? signal})`));
                },
                terminate: () => { child.kill("SIGKILL"); },
            };
        }
        if (kind === "browser") {
            const url = URL.createObjectURL(new Blob([BROWSER_REALM_SOURCE], { type: "text/javascript" }));
            const worker = new Worker(url);
            return {
                send: (message) => worker.postMessage(message),
                onMessage: (handler) => { worker.onmessage = (event) => handler(event.data as Record<string, unknown>); },
                onClose: (handler) => { worker.onerror = (event) => handler(event.message || "The call script realm failed"); },
                terminate: () => { worker.terminate(); URL.revokeObjectURL(url); },
            };
        }
    } catch {
        // A realm that cannot be created is fatal: evaluating script source in the host realm is never a fallback.
    }
    throw new ModelExecutionError("MODEL_UNAVAILABLE");
}

// `marked` stays a lazy import: only markdown helpers need it, and the browser bundle should not carry it eagerly.
async function markdownImages(source: string) {
    const { lexer, walkTokens } = await import("marked");
    const urls: string[] = [];
    walkTokens(lexer(source), (token) => { if (token.type === "image") urls.push(token.href); });
    return urls;
}

async function markdownLinks(source: string) {
    const { lexer, walkTokens } = await import("marked");
    const urls: string[] = [];
    walkTokens(lexer(source), (token) => { if (token.type === "link") urls.push(token.href); });
    return urls;
}

/**
 * Runs the call script inside an isolated realm and serves its capabilities over RPC. The realm only ever holds the
 * credential sentinel; the gateway injects the real key for channel requests and strips it everywhere else.
 */
export async function runScriptInRealm<T = unknown>(args: ScriptArgs, host: ScriptHost, options: RealmOptions = {}): Promise<T> {
    const { config, signal } = args;
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const codec = getCodec();
    const gateway = createGateway(config, host, { signal, onUpstream: args.onUpstream });
    const realm = await createRealm(options);
    const hostErrors = new Map<string, unknown>();
    const streams = new Map<number, AbortController>();
    // The cast only replaces the missing ES2024 lib declaration; the runtime implementation is the standard one.
    const resolvers = Promise as unknown as WithResolvers;
    const { promise, resolve, reject } = resolvers.withResolvers<T>();
    let settled = false;
    let heardFromRealm = false;
    let errorSeq = 0;

    const cleanup = () => {
        clearTimeout(deadline);
        signal?.removeEventListener("abort", onAbort);
        for (const controller of streams.values()) controller.abort();
        streams.clear();
        hostErrors.clear();
        realm.terminate();
    };
    const finish = (action: () => void) => {
        if (settled) return;
        settled = true;
        action();
        cleanup();
    };
    const onAbort = () => {
        realm.send({ t: "push", kind: "abort" });
        finish(() => reject(new DOMException("Aborted", "AbortError")));
    };
    const deadline = setTimeout(() => finish(() => reject(new ModelExecutionError("MODEL_TIMEOUT"))), options.deadlineMs ?? REALM_DEADLINE_MS);

    /** The original host error is kept, so axios classification in toModelError stays intact when a script rethrows. */
    const encodeError = async (error: unknown) => {
        const token = `host-${++errorSeq}`;
        hostErrors.set(token, error);
        const payload: Record<string, unknown> = { name: error instanceof Error ? error.name : "Error", message: error instanceof Error ? error.message : String(error), token };
        if (error instanceof ModelExecutionError) {
            payload.code = error.code;
            payload.detail = error.detail;
        }
        if (axios.isAxiosError(error)) {
            if (typeof error.code === "string") payload.code = error.code;
            payload.response = { status: error.response?.status, data: await codec.encode(error.response?.data) };
        }
        return payload;
    };

    const reviveError = (payload: unknown): unknown => {
        const record = (payload ?? {}) as { name?: string; message?: string; code?: string; detail?: string; token?: string };
        if (record.token && hostErrors.has(record.token)) return hostErrors.get(record.token);
        if (typeof record.code === "string" && Object.hasOwn(modelErrorMessages, record.code)) return new ModelExecutionError(record.code as ModelErrorCode, record.detail);
        const error = new Error(typeof record.message === "string" ? record.message : "The call script failed");
        if (typeof record.name === "string") error.name = record.name;
        return error;
    };

    const dispatch = (name: string, values: unknown[], id: number): unknown => {
        switch (name) {
            case "http.get": return gateway.http.get(values[0] as string, values[1] as PluginHttpOptions);
            case "http.post": return gateway.http.post(values[0] as string, values[1], values[2] as PluginHttpOptions);
            case "request": return gateway.request(values[0] as AxiosRequestConfig & { url: string });
            case "stream": {
                const controller = new AbortController();
                streams.set(id, controller);
                return gateway.stream(values[0] as ScriptStreamOptions, (event) => realm.send({ t: "stream", id, event }), controller.signal);
            }
            case "runTextAgent":
                if (!host.runTextAgent) throw new Error("SCRIPT_CAPABILITY_UNAVAILABLE: runTextAgent");
                return host.runTextAgent(values[0] as string, values[1] as Record<string, unknown>);
            case "toBlob": return host.toBlob(values[0] as string | Blob);
            case "toDataUrl": return host.toDataUrl(values[0] as string | Blob);
            case "toPublicUrl": return host.toPublicUrl(values[0] as string | Blob);
            case "markdownImages": return markdownImages(values[0] as string);
            case "markdownLinks": return markdownLinks(values[0] as string);
            default: throw new Error(`SCRIPT_CAPABILITY_UNKNOWN: ${name}`);
        }
    };

    const handle = async (message: Record<string, unknown>) => {
        if (settled) return;
        if (message.t === "done") { finish(() => resolve(codec.decode(message.value) as T)); return; }
        if (message.t === "fail") { finish(() => reject(reviveError(message.error))); return; }
        if (message.t === "log") {
            const level = message.level === "warn" || message.level === "error" || message.level === "info" || message.level === "debug" ? message.level : "log";
            console[level]("[call-script]", ...(message.args as unknown[]));
            return;
        }
        if (message.t === "notify") {
            const values = message.args as unknown[];
            if (message.name === "onDelta") args.onDelta?.(values[0] as string);
            return;
        }
        if (message.t === "cancel") { streams.get(message.id as number)?.abort(); return; }
        if (message.t !== "call") return;
        const id = message.id as number;
        try {
            const value = await dispatch(message.name as string, (message.args as unknown[]).map((item) => codec.decode(item)), id);
            if (!settled) realm.send({ t: "result", id, value: await codec.encode(value) });
        } catch (error) {
            if (!settled) realm.send({ t: "error", id, error: await encodeError(error) });
        } finally {
            streams.delete(id);
        }
    };

    realm.onMessage((message) => { heardFromRealm = true; handle(message).catch((error) => finish(() => reject(error))); });
    realm.onClose((reason) => finish(() => reject(heardFromRealm ? new ModelExecutionError("MODEL_FAILED", reason) : new ModelExecutionError("MODEL_UNAVAILABLE"))));
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
        realm.send({
            t: "start",
            script: args.script,
            flags: { onDelta: Boolean(args.onDelta), runTextAgent: Boolean(host.runTextAgent) },
            params: await codec.encode({
                capability: args.capability,
                model: config.model,
                baseUrl: config.baseUrl,
                apiKey: CHANNEL_KEY_SENTINEL,
                systemPrompt: config.systemPrompt,
                reasoningEffort: config.reasoningEffort,
                prompt: args.prompt ?? "",
                images: args.images ?? [],
                videos: args.videos ?? [],
                audios: args.audios ?? [],
                messages: args.messages ?? [],
                // Tool definitions stay host-side because they carry functions; scripts only branch on their presence.
                tools: args.tools ? {} : undefined,
                options: args.options ?? {},
                taskId: args.taskId,
            }),
        });
    } catch (error) {
        finish(() => reject(error));
    }
    return promise;
}
