import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import WebSocket, { type RawData } from "ws";
import { CanvasSession } from "../canvas/session.js";
import { ModelTasks } from "../models/tasks.js";
import { FsStorage } from "../storage/fs-storage.js";
import { startLocalServer } from "../index.js";
import { createCanvasHttpApp, mountEventSockets } from "./http.js";

type ErrorBody = { ok: boolean; error?: { code: string; message?: string } };
type ServerEvent = { type: string; data: unknown };

async function startApp(t: TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-http-"));
    const storage = await FsStorage.open(directory);
    const tasks = new ModelTasks(storage);
    await tasks.ready;
    const session = new CanvasSession();
    const server: Server = createServer(createCanvasHttpApp({ url: "http://127.0.0.1" }, session, { storage, tasks }));
    mountEventSockets(server, session, storage);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    t.after(async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await tasks.close();
        await storage.close();
        await rm(directory, { recursive: true, force: true });
    });
    return { storage, session, port, base: `http://127.0.0.1:${port}` };
}

function postJson(url: string, body: unknown) {
    return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

function connectClient(port: number, clientId: string) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/events?clientId=${clientId}`, { origin: `http://127.0.0.1:${port}` });
    const events: ServerEvent[] = [];
    const waiters: Array<(event: ServerEvent) => void> = [];
    socket.on("message", (raw: RawData) => {
        const event = JSON.parse(String(raw)) as ServerEvent;
        const waiter = waiters.shift();
        if (waiter) waiter(event);
        else events.push(event);
    });
    const next = () => {
        if (events.length) return Promise.resolve(events.shift()!);
        const { promise, resolve } = Promise.withResolvers<ServerEvent>();
        waiters.push(resolve);
        return promise;
    };
    const opened = once(socket, "open");
    const close = async () => {
        if (socket.readyState === WebSocket.CLOSED) return;
        const closed = once(socket, "close");
        socket.close();
        await closed;
    };
    return { socket, opened, next, close };
}

test("canvas state and activate validate client id and body with distinct error codes", async (t) => {
    const { base } = await startApp(t);
    const validState = { snapshot: { projectId: "project-1", title: "Canvas" }, pluginTools: true };

    for (const body of [{}, { snapshot: "not-an-object" }, { pluginTools: true }, { snapshot: { projectId: "", title: "Canvas" } }, { snapshot: { projectId: "project-1", title: "Canvas", extra: true } }, { ...validState, extra: true }]) {
        const response = await postJson(`${base}/canvas/state?clientId=test-client`, body);
        assert.equal(response.status, 400, JSON.stringify(body));
        const parsed = await response.json() as ErrorBody;
        assert.equal(parsed.ok, false);
        assert.equal(parsed.error?.code, "INVALID_REQUEST");
    }

    for (const query of ["", "?clientId=", "?clientId=a&clientId=b"]) {
        const response = await postJson(`${base}/canvas/state${query}`, validState);
        assert.equal(response.status, 400);
        assert.equal((await response.json() as ErrorBody).error?.code, "INVALID_REQUEST");
        const activate = await postJson(`${base}/canvas/activate${query}`, {});
        assert.equal(activate.status, 400);
        assert.equal((await activate.json() as ErrorBody).error?.code, "INVALID_REQUEST");
    }

    const state = await postJson(`${base}/canvas/state?clientId=missing-client`, validState);
    assert.equal(state.status, 409);
    const stateBody = await state.json() as ErrorBody;
    assert.equal(stateBody.ok, false);
    assert.equal(stateBody.error?.code, "CANVAS_DISCONNECTED");
    assert.ok(stateBody.error?.message);

    const activate = await postJson(`${base}/canvas/activate?clientId=missing-client`, {});
    assert.equal(activate.status, 409);
    assert.equal((await activate.json() as ErrorBody).error?.code, "CANVAS_DISCONNECTED");
});

test("connected canvas accepts state updates, rejects unknown tools and forwards tool calls", async (t) => {
    const { base, port } = await startApp(t);
    const client = connectClient(port, "client-1");
    try {
        await client.opened;
        assert.equal((await client.next()).type, "hello");

        const state = await postJson(`${base}/canvas/state?clientId=client-1`, { snapshot: { projectId: "project-1", title: "Canvas" }, pluginTools: true });
        assert.equal(state.status, 200);
        assert.deepEqual(await state.json(), { ok: true });

        const cleared = await postJson(`${base}/canvas/state?clientId=client-1`, { snapshot: null });
        assert.equal(cleared.status, 200);

        const activate = await postJson(`${base}/canvas/activate?clientId=client-1`, {});
        assert.equal(activate.status, 200);
        assert.deepEqual(await activate.json(), { ok: true });

        const unknown = await postJson(`${base}/api/tools`, { name: "no_such_tool", input: {} });
        assert.equal(unknown.status, 400);
        const unknownBody = await unknown.json() as ErrorBody;
        assert.equal(unknownBody.error?.code, "UNKNOWN_TOOL");
        assert.ok(unknownBody.error?.message);

        const invalidInput = await postJson(`${base}/api/tools`, { name: "canvas_get_state", input: { ids: "not-an-array" } });
        assert.equal(invalidInput.status, 400);
        assert.equal((await invalidInput.json() as ErrorBody).error?.code, "INVALID_ARGUMENTS");

        const toolPromise = postJson(`${base}/api/tools`, { name: "canvas_get_state", input: {}, clientId: "client-1" });
        const call = await client.next();
        assert.equal(call.type, "tool_call");
        const callData = call.data as { requestId: string; name: string };
        assert.equal(callData.name, "canvas_get_state");
        const result = { projectId: "project-1", title: "Canvas", nodeCount: 0 };
        const resolved = await postJson(`${base}/canvas/result?clientId=client-1`, { requestId: callData.requestId, result });
        assert.equal(resolved.status, 200);
        assert.deepEqual(await resolved.json(), { ok: true });

        const toolResponse = await toolPromise;
        assert.equal(toolResponse.status, 200);
        assert.deepEqual(await toolResponse.json(), { ok: true, result });

        const late = await postJson(`${base}/canvas/result?clientId=client-1`, { requestId: callData.requestId, result });
        assert.equal(late.status, 409);
        assert.deepEqual(await late.json(), { ok: false });
    } finally {
        await client.close();
    }
});

test("storage routes keep 400 mapping and abort reference inspection on disconnect", async (t) => {
    const { base, storage } = await startApp(t);
    const missingHeader = await fetch(`${base}/api/assets/images/asset-1`, { method: "PUT", body: "payload" });
    assert.equal(missingHeader.status, 400);
    assert.equal((await missingHeader.json() as ErrorBody).error?.code, "STORAGE_INVALID");

    const invalidCollection = await fetch(`${base}/api/storage/unknown-collection`);
    assert.equal(invalidCollection.status, 400);
    assert.equal((await invalidCollection.json() as ErrorBody).error?.code, "STORAGE_INVALID");

    const entered = Promise.withResolvers<AbortSignal | undefined>();
    storage.inspectReferences = ((...args: Parameters<typeof storage.inspectReferences>) => {
        const signal = args[1];
        entered.resolve(signal);
        const failure = Promise.withResolvers<never>();
        signal?.addEventListener("abort", () => failure.reject(new Error("aborted")), { once: true });
        return failure.promise;
    }) as typeof storage.inspectReferences;
    const controller = new AbortController();
    const request = fetch(`${base}/api/storage-inspection/references?collection=images&key=asset-1`, { signal: controller.signal });
    const signal = await entered.promise;
    assert.ok(signal);
    const aborted = Promise.withResolvers<void>();
    signal.addEventListener("abort", () => aborted.resolve(), { once: true });
    controller.abort();
    await assert.rejects(request);
    await aborted.promise;
    assert.equal(signal.aborted, true);
});

test("server shutdown terminates open event WebSockets and resolves within one second", async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-shutdown-"));
    t.after(async () => { await rm(directory, { recursive: true, force: true }); });
    const server = await startLocalServer({
        dataDirectory: directory,
        port: 0,
        web: { create: async () => ({ middleware: (_req, res) => { res.end("ok"); }, close: async () => {} }) },
    });
    const origin = server.url;
    const wsOrigin = origin.replace(/^http/, "ws");
    const open = async (pathname: string) => {
        const socket = new WebSocket(`${wsOrigin}${pathname}`, { origin });
        const message = new Promise<void>((resolve, reject) => {
            socket.once("message", () => resolve());
            socket.once("error", reject);
            socket.once("unexpected-response", (_req, response) => reject(new Error(`Unexpected WebSocket response ${response.statusCode}`)));
        });
        await once(socket, "open");
        await message;
        return socket;
    };
    const clients = await Promise.all([open("/events?clientId=shutdown-client"), open("/api/storage/events")]);
    const clientsClosed = Promise.all(clients.map((client) => once(client, "close")));
    let shutdownTimer: NodeJS.Timeout | undefined;
    const shutdownTimeout = new Promise<never>((_, reject) => {
        shutdownTimer = setTimeout(() => reject(new Error("Server shutdown did not resolve within 1 s")), 1000);
    });
    const startedAt = performance.now();
    try { await Promise.race([server.close(), shutdownTimeout]); } finally { clearTimeout(shutdownTimer); }
    const elapsed = performance.now() - startedAt;
    assert.ok(elapsed < 1000, `Server shutdown took ${elapsed.toFixed(1)} ms`);
    let clientTimer: NodeJS.Timeout | undefined;
    const clientTimeout = new Promise<never>((_, reject) => {
        clientTimer = setTimeout(() => reject(new Error("WebSocket clients stayed open after shutdown")), 1000);
    });
    try { await Promise.race([clientsClosed, clientTimeout]); } finally { clearTimeout(clientTimer); }
    for (const client of clients) assert.equal(client.readyState, WebSocket.CLOSED);
});
