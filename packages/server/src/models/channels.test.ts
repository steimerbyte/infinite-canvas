import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import { channelsSchema, type ModelChannel } from "@infinite-canvas/shared/channels";
import { CanvasSession } from "../canvas/session.js";
import { FsStorage } from "../storage/fs-storage.js";
import { ModelTasks } from "./tasks.js";
import { createCanvasHttpApp } from "../server/http.js";

const snapshotSchema = z.object({ channels: channelsSchema });
const errorSchema = z.object({ error: z.object({ code: z.string() }) });

async function startApp(t: TestContext) {
    const directory = await mkdtemp(path.join(tmpdir(), "canvas-channels-"));
    const storage = await FsStorage.open(directory);
    const tasks = new ModelTasks(storage);
    await tasks.ready;
    const server: Server = createServer(createCanvasHttpApp({ url: "http://127.0.0.1" }, new CanvasSession(), { storage, tasks }));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = (server.address() as AddressInfo).port;
    t.after(async () => {
        server.closeAllConnections();
        const closed = Promise.withResolvers<void>();
        server.close(() => closed.resolve());
        await closed.promise;
        await tasks.close();
        await storage.close();
        await rm(directory, { recursive: true, force: true });
    });
    const base = `http://127.0.0.1:${port}`;
    const put = async (channels: ModelChannel[]) => {
        const response = await fetch(`${base}/api/channels`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ channels, clientId: "test" }) });
        return { response, body: await response.json() };
    };
    return { base, storage, put };
}

function channel(baseUrl: string, apiKey = ""): ModelChannel {
    return { id: "channel-1", name: "Channel", baseUrl, groups: [{ id: "group-1", name: "Group", apiKey, models: [] }] };
}

test("PUT /api/channels retains a saved key for the same baseUrl origin", async (t) => {
    const { base, storage, put } = await startApp(t);
    const seeded = await put([channel("https://api.example.com/v1", "secret")]);
    assert.equal(seeded.response.status, 200);
    const snapshot = snapshotSchema.parse(seeded.body);
    assert.equal(snapshot.channels[0].groups[0].apiKey, "");
    assert.equal(snapshot.channels[0].groups[0].hasApiKey, true);

    const sameUrl = await put(snapshot.channels);
    assert.equal(sameUrl.response.status, 200);
    assert.equal(snapshotSchema.parse(sameUrl.body).channels[0].groups[0].hasApiKey, true);

    const sameOrigin = await put([{ ...snapshot.channels[0], baseUrl: "https://api.example.com/v2" }]);
    assert.equal(sameOrigin.response.status, 200);
    assert.equal(snapshotSchema.parse(sameOrigin.body).channels[0].groups[0].hasApiKey, true);
    const stored = await storage.read<ModelChannel[]>("privateChannels", "channels");
    assert.equal(stored?.value?.[0].groups[0].apiKey, "secret");

    const exposed = snapshotSchema.parse(await (await fetch(`${base}/api/channels`)).json());
    assert.equal(exposed.channels[0].groups[0].apiKey, "");
    assert.equal(exposed.channels[0].groups[0].hasApiKey, true);
});

test("PUT /api/channels drops a saved key when baseUrl changes destination", async (t) => {
    const { storage, put } = await startApp(t);
    for (const destination of ["https://evil.example/v1", "http://api.example.com/v1", "https://api.example.com:8443/v1"]) {
        const seeded = await put([channel("https://api.example.com/v1", "secret")]);
        assert.equal(snapshotSchema.parse(seeded.body).channels[0].groups[0].hasApiKey, true);
        const moved = await put([channel(destination)]);
        assert.equal(moved.response.status, 200);
        assert.equal(snapshotSchema.parse(moved.body).channels[0].groups[0].hasApiKey, false);
        const stored = await storage.read<ModelChannel[]>("privateChannels", "channels");
        assert.equal(stored?.value?.[0].baseUrl, destination);
        assert.equal(stored?.value?.[0].groups[0].apiKey, "");
    }

    const moved = await put([channel("https://evil.example/v1")]);
    assert.equal(snapshotSchema.parse(moved.body).channels[0].groups[0].hasApiKey, false);
    const supplied = await put([channel("https://evil.example/v1", "new-secret")]);
    assert.equal(snapshotSchema.parse(supplied.body).channels[0].groups[0].hasApiKey, true);
    const stored = await storage.read<ModelChannel[]>("privateChannels", "channels");
    assert.equal(stored?.value?.[0].groups[0].apiKey, "new-secret");
});

test("PUT /api/channels rejects duplicate channel and group ids", async (t) => {
    const { put } = await startApp(t);
    const duplicateChannel = await put([channel("https://api.example.com/v1"), channel("https://api.example.com/v1")]);
    assert.equal(duplicateChannel.response.status, 400);
    assert.equal(errorSchema.parse(duplicateChannel.body).error.code, "STORAGE_INVALID");

    const second = channel("https://api.example.com/v2");
    const duplicateGroup = await put([channel("https://api.example.com/v1"), { ...second, id: "channel-2", groups: second.groups }]);
    assert.equal(duplicateGroup.response.status, 400);
    assert.equal(errorSchema.parse(duplicateGroup.body).error.code, "STORAGE_INVALID");
});
