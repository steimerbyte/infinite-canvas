import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";
import { ModelExecutionError } from "@infinite-canvas/shared/model-http";
import { executeModel } from "../src/execute.js";
import { runScript } from "../src/script.js";
import { runScriptInRealm } from "../src/sandbox/session.js";
import { CHANNEL_KEY_SENTINEL } from "../src/sandbox/gateway.js";
import { BROWSER_REALM_SOURCE } from "../src/sandbox/realm.js";
import type { ScriptArgs, ScriptHost } from "../src/sandbox/types.js";

const API_KEY = "sk-real-channel-key";

type Recorded = { method: string; url: string; headers: Record<string, string | string[] | undefined>; body: string };

function createHost(overrides: Partial<ScriptHost> = {}): ScriptHost {
    return {
        mapUrl: (url) => url,
        toBlob: async (source) => (source instanceof Blob ? source : new Blob([`blob:${source}`], { type: "image/png" })),
        toDataUrl: async (source) => `data:image/png;base64,${Buffer.from(source instanceof Blob ? await source.text() : source).toString("base64")}`,
        toPublicUrl: async (source) => `https://public.example/${typeof source === "string" ? source : "blob"}`,
        ...overrides,
    };
}

function createArgs(script: string, overrides: Partial<ScriptArgs> = {}): ScriptArgs {
    return {
        capability: "text",
        script,
        config: { model: "test-model", baseUrl: "https://channel.example/v1", apiKey: API_KEY, systemPrompt: "system", reasoningEffort: "auto" },
        prompt: "prompt",
        ...overrides,
    };
}

async function startServer(handler: (request: IncomingMessage, response: ServerResponse, body: string) => void) {
    const recorded: Recorded[] = [];
    const server: Server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on("data", (chunk: Buffer) => chunks.push(chunk));
        request.on("end", () => {
            const body = Buffer.concat(chunks).toString("utf8");
            recorded.push({ method: request.method ?? "", url: request.url ?? "", headers: request.headers, body });
            handler(request, response, body);
        });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    return { recorded, origin: `http://127.0.0.1:${port}`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

function readBody(response: ServerResponse, status: number, body: unknown, type = "application/json") {
    response.writeHead(status, { "Content-Type": type });
    response.end(typeof body === "string" ? body : JSON.stringify(body));
}

test("the realm never receives the real key and has no process or network globals", async () => {
    const result = await runScript<Record<string, string>>(
        createArgs(`async function main(params) {
            return {
                apiKey: params.apiKey,
                process: typeof process,
                fetch: typeof fetch,
                webSocket: typeof WebSocket,
                importScripts: typeof importScripts,
                indexedDB: typeof indexedDB,
                cachedKey: typeof globalThis.__icSend,
            };
        }`),
        createHost(),
    );
    assert.deepEqual(result, {
        apiKey: CHANNEL_KEY_SENTINEL,
        process: "undefined",
        fetch: "undefined",
        webSocket: "undefined",
        importScripts: "undefined",
        indexedDB: "undefined",
        cachedKey: "undefined",
    });
    assert.equal(CHANNEL_KEY_SENTINEL, "__CHANNEL_KEY__");
});

test("channel requests carry the real key and foreign requests stay anonymous", async () => {
    const channel = await startServer((_request, response) => readBody(response, 200, { ok: true }));
    const foreign = await startServer((_request, response) => readBody(response, 200, { ok: true }));
    try {
        const args = createArgs(`async function main(params) {
            const { apiKey, utils } = params;
            await utils.http.post("/images/generations", { model: params.model });
            await utils.request({
                method: "post",
                url: utils.http.url("/chat/completions"),
                headers: { Authorization: "Bearer " + apiKey, "x-goog-api-key": apiKey },
                params: { token: apiKey, keep: "1" },
                data: { model: params.model },
            });
            await utils.request({
                method: "post",
                url: "${foreign.origin}/cdn/upload?token=" + apiKey + "&keep=1",
                headers: { Authorization: "Bearer " + apiKey, "x-keep": "yes" },
                params: { key: apiKey, keep: "2" },
                data: { model: params.model },
            });
            return "done";
        }`, { config: { model: "test-model", baseUrl: `${channel.origin}/v1`, apiKey: API_KEY, systemPrompt: "", reasoningEffort: "auto" } });
        assert.equal(await runScript(args, createHost()), "done");

        assert.equal(channel.recorded.length, 2);
        assert.equal(channel.recorded[0].url, "/v1/images/generations");
        assert.equal(channel.recorded[0].headers.authorization, `Bearer ${API_KEY}`);
        assert.equal(channel.recorded[1].url, "/v1/chat/completions?token=sk-real-channel-key&keep=1");
        assert.equal(channel.recorded[1].headers.authorization, `Bearer ${API_KEY}`);
        assert.equal(channel.recorded[1].headers["x-goog-api-key"], API_KEY);

        assert.equal(foreign.recorded.length, 1);
        const [request] = foreign.recorded;
        assert.equal(request.headers.authorization, undefined);
        assert.equal(request.headers["x-keep"], "yes");
        assert.equal(request.url, "/cdn/upload?keep=1&keep=2");
        assert.ok(!request.url.includes(CHANNEL_KEY_SENTINEL));
        assert.ok(!request.body.includes(API_KEY));
    } finally {
        await channel.close();
        await foreign.close();
    }
});

test("abort terminates the realm", async () => {
    const controller = new AbortController();
    let pid: number | undefined;
    const started = Date.now();
    // The script reports through onDelta right before it blocks forever, so the abort needs no guessed delay.
    const running = runScriptInRealm(
        createArgs(`async function main(params) {
            params.utils.onDelta("started");
            while (true) {}
        }`, { signal: controller.signal, onDelta: () => controller.abort() }),
        createHost(),
        { onSpawn: (info) => { pid = info.pid; } },
    );
    await assert.rejects(running, (error: Error) => error.name === "AbortError");
    assert.ok(Date.now() - started < 2000, "abort must settle quickly");
    assert.ok(pid, "the realm must be a real child process");
    // Reaping a killed child is asynchronous and cannot be driven deterministically, so wait for the pid to vanish.
    let alive = true;
    for (let attempt = 0; attempt < 40 && alive; attempt += 1) {
        try { process.kill(pid!, 0); } catch { alive = false; break; }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(alive, false, "the realm process must be gone");
});

test("the realm deadline fails with MODEL_TIMEOUT", async () => {
    // The deadline is a real platform timer inside the session; a fake clock cannot drive it.
    await assert.rejects(
        runScriptInRealm(createArgs(`async function main() { await new Promise(() => {}); }`), createHost(), { deadlineMs: 200 }),
        (error: unknown) => error instanceof ModelExecutionError && error.code === "MODEL_TIMEOUT",
    );
});

test("the text agent bridge and stream forwarding cross the boundary", async () => {
    const stream = await startServer((_request, response) => {
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write(`data: ${JSON.stringify({ type: "response.output_text.delta", delta: "Hel" })}\n\n`);
        response.write(`data: ${JSON.stringify({ type: "response.output_text.delta", delta: "lo" })}\n\n`);
        response.end("data: [DONE]\n\n");
    });
    try {
        const deltas: string[] = [];
        const args = createArgs(`async function main(params) {
            const { utils } = params;
            if (params.tools) {
                return await utils.runTextAgent("responses", { providerOptions: { openai: { store: false } } });
            }
            let text = "";
            const events = [];
            await utils.stream({ url: utils.http.url("/responses"), headers: { Authorization: "Bearer " + params.apiKey }, data: { stream: true } }, (event) => {
                events.push(event.delta);
                text += event.delta;
                utils.onDelta(text);
            });
            return { text, events };
        }`, { config: { model: "test-model", baseUrl: `${stream.origin}/v1`, apiKey: API_KEY, systemPrompt: "", reasoningEffort: "auto" }, onDelta: (text) => deltas.push(text) });
        const host = createHost({ runTextAgent: async (protocol, settings) => ({ text: `agent:${protocol}`, settings }) });

        const agent = await runScript<{ text: string; settings: unknown }>({ ...args, tools: { canvas: { execute: () => undefined } } }, host);
        assert.deepEqual(agent, { text: "agent:responses", settings: { providerOptions: { openai: { store: false } } } });

        const streamed = await runScript<{ text: string; events: string[] }>(args, host);
        assert.deepEqual(streamed, { text: "Hello", events: ["Hel", "lo"] });
        assert.deepEqual(deltas, ["Hel", "Hello"]);
        assert.equal(stream.recorded[0].headers.authorization, `Bearer ${API_KEY}`);
    } finally {
        await stream.close();
    }
});

test("a stalled response fails after the script timeout instead of hanging", async () => {
    const stalled = await startServer(() => { /* never answers */ });
    try {
        // The axios timeout is real wall-clock behaviour of the gateway; the assertion is that it does not hang.
        const started = Date.now();
        await assert.rejects(
            runScript(createArgs(`async function main(params) {
                return await params.utils.http.post("/slow", { model: params.model }, { timeout: 2000 });
            }`, { config: { model: "test-model", baseUrl: `${stalled.origin}/v1`, apiKey: API_KEY, systemPrompt: "", reasoningEffort: "auto" } }), createHost()),
            (error: Error & { code?: string }) => error.code === "ECONNABORTED",
        );
        const elapsed = Date.now() - started;
        assert.ok(elapsed >= 1500 && elapsed < 10000, `expected ~2s, got ${elapsed}ms`);
    } finally {
        await stalled.close();
    }
});

test("binaries, forms and errors cross the boundary without losing their shape", async () => {
    const upload = await startServer((_request, response) => readBody(response, 200, { id: "task-1" }));
    try {
        const args = createArgs(`async function main(params) {
            const { utils } = params;
            const blob = await utils.toBlob("asset://images/one.png");
            const form = new FormData();
            form.set("model", params.model);
            form.append("image[]", blob, "ref.png");
            const created = await utils.http.post("/videos", form);
            try {
                await utils.toPublicUrl("missing");
            } catch (error) {
                return { created, type: blob.type, size: blob.size, name: error.name, code: error.code, detail: error.detail, message: error.message };
            }
            return null;
        }`, { config: { model: "test-model", baseUrl: `${upload.origin}/v1`, apiKey: API_KEY, systemPrompt: "", reasoningEffort: "auto" } });
        const host = createHost({
            toBlob: async () => new Blob([Buffer.alloc(2048, 7)], { type: "image/png" }),
            toPublicUrl: async () => { throw new ModelExecutionError("SCRIPT_STORAGE_REQUIRED", "configure object storage"); },
        });
        const result = await runScript<Record<string, unknown>>(args, host);
        assert.deepEqual(result, { created: { id: "task-1" }, type: "image/png", size: 2048, name: "Error", code: "SCRIPT_STORAGE_REQUIRED", detail: "configure object storage", message: "configure object storage" });
        assert.equal(upload.recorded[0].headers["content-type"]?.toString().split(";")[0], "multipart/form-data");
        assert.ok(upload.recorded[0].body.includes('name="image[]"; filename="ref.png"'));
        assert.ok(upload.recorded[0].body.includes("model"));
    } finally {
        await upload.close();
    }
});

test("a blob result and a script failure keep their type and message", async () => {
    const blob = await runScript<Blob>(createArgs(`async function main(params) {
        return new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" });
    }`), createHost());
    assert.ok(blob instanceof Blob);
    assert.equal(blob.type, "audio/mpeg");
    assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [1, 2, 3]);

    await assert.rejects(
        runScript(createArgs(`async function main() { throw new Error("SCRIPT_NOT_IMPLEMENTED"); }`), createHost()),
        (error: Error) => error.name === "Error" && error.message === "SCRIPT_NOT_IMPLEMENTED",
    );
    await assert.rejects(
        runScript(createArgs(`async function main() { return { run: () => undefined }; }`), createHost()),
        (error: Error) => error.message.includes("SCRIPT_VALUE_NOT_SERIALIZABLE"),
    );
    await assert.rejects(
        runScript(createArgs(`const notMain = 1;`), createHost()),
        (error: Error) => error.message === "SCRIPT_ENTRY_REQUIRED",
    );
});

test("markdown helpers run on the host and console output is forwarded", async () => {
    const result = await runScript<{ images: string[]; links: string[] }>(
        createArgs(`async function main(params) {
            console.warn("from the realm");
            return {
                images: await params.utils.markdownImages("![a](https://cdn.example/a.png)"),
                links: await params.utils.markdownLinks("[b](https://cdn.example/b)"),
            };
        }`),
        createHost(),
    );
    assert.deepEqual(result, { images: ["https://cdn.example/a.png"], links: ["https://cdn.example/b"] });
});

test("a realm that cannot be created fails instead of running the script in the host", async () => {
    await assert.rejects(
        runScriptInRealm(createArgs(`async function main() { return "should never run"; }`), createHost(), { realm: "browser" }),
        (error: unknown) => error instanceof ModelExecutionError && error.code === "MODEL_UNAVAILABLE",
    );
});

test("the browser realm bootstrap strips its globals and speaks the same RPC", async () => {
    const posted: Record<string, unknown>[] = [];
    const worker = {
        postMessage: (message: Record<string, unknown>) => posted.push(message),
        onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
        addEventListener: () => undefined,
        close: () => undefined,
    };
    const globals = {
        self: worker,
        fetch: () => undefined,
        XMLHttpRequest: () => undefined,
        WebSocket: () => undefined,
        EventSource: () => undefined,
        importScripts: () => undefined,
        Worker: () => undefined,
        SharedWorker: () => undefined,
        indexedDB: {},
        caches: {},
        Blob,
        File,
        FormData,
        structuredClone,
        performance,
        DOMException,
        AbortController,
        setTimeout,
        clearTimeout,
    };
    const context = createContext(globals);
    runInContext(BROWSER_REALM_SOURCE, context);
    worker.onmessage!({
        data: {
            t: "start",
            flags: {},
            script: `async function main(params) {
                const blob = await params.utils.toBlob("asset://images/one.png");
                return {
                    apiKey: params.apiKey,
                    process: typeof process,
                    fetch: typeof fetch,
                    webSocket: typeof WebSocket,
                    importScripts: typeof importScripts,
                    indexedDB: typeof indexedDB,
                    worker: typeof Worker,
                    url: params.utils.http.url("/responses"),
                    size: blob.size,
                    type: blob.type,
                    aborted: params.signal.aborted,
                };
            }`,
            params: { apiKey: CHANNEL_KEY_SENTINEL, baseUrl: "https://channel.example/v1", model: "test-model" },
        },
    });
    await new Promise((resolve) => setImmediate(resolve));
    const call = posted.find((message) => message.t === "call");
    assert.equal(call?.name, "toBlob");
    worker.onmessage!({ data: { t: "push", kind: "abort" } });
    worker.onmessage!({ data: { t: "result", id: call!.id, value: { __icBinary: true, type: "image/png", buffer: new Uint8Array([1, 2, 3]).buffer } } });
    await new Promise((resolve) => setImmediate(resolve));
    const done = posted.find((message) => message.t === "done");
    // The realm builds its objects in another context, so compare a host-side copy.
    assert.deepEqual({ ...(done?.value as Record<string, unknown>) }, {
        apiKey: CHANNEL_KEY_SENTINEL,
        process: "undefined",
        fetch: "undefined",
        webSocket: "undefined",
        importScripts: "undefined",
        indexedDB: "undefined",
        worker: "undefined",
        url: "https://channel.example/v1/responses",
        size: 3,
        type: "image/png",
        aborted: true,
    });
});

test("executeModel drives a saved script through the realm", async () => {
    const service = await startServer((_request, response) => readBody(response, 200, { data: [{ url: "https://cdn.example/a.png" }] }));
    try {
        const source = `async function main(params) {
            const data = await params.utils.http.post("/images/generations", { model: params.model, prompt: params.prompt });
            return data.data.map((item) => item.url);
        }`;
        const result = await executeModel({
            action: "image",
            call: { scriptId: "custom-image", script: source },
            config: { model: "test-model", baseUrl: `${service.origin}/v1`, apiKey: API_KEY, systemPrompt: "", reasoningEffort: "auto" },
            scripts: { scripts: [{ id: "custom-image", name: "Custom", description: "", capability: "image", source }], removedBuiltinIds: [], pluginScripts: [] },
            prompt: "a cat",
            options: {},
            inputs: async () => ({ images: [], videos: [], audios: [], messages: [] }),
        }, createHost());
        assert.deepEqual(result, ["https://cdn.example/a.png"]);
        assert.equal(service.recorded[0].headers.authorization, `Bearer ${API_KEY}`);
    } finally {
        await service.close();
    }
});
