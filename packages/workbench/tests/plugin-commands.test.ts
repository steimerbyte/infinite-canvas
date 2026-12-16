import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import localforage from "localforage";
import { z } from "zod";
import { defineCommand } from "@infinite-canvas/plugin-sdk";
import { canvasApply, canvasUndo, canvasRedo, commands, canvasSession } from "@infinite-canvas/plugin-sdk/builtin";
import { PluginScope } from "@infinite-canvas/plugin-sdk/scope";
import { PluginError, type PluginPackage } from "@infinite-canvas/shared/plugins";
import { createMemoryCollection, createMemoryStorage } from "./helpers/storage";
import { initializeStorage } from "../src/services/storage/runtime";

const adapter = createMemoryStorage();
initializeStorage(adapter);
const { CanvasSession } = await import("../src/lib/canvas/canvas-session");
const { createCanvasStore, useCanvasStore } = await import("../src/stores/canvas/use-canvas-store");
const { executeCommand } = await import("../src/lib/plugins/commands");
const { activatePlugin, deactivatePlugin, getPluginContext, setPluginCanvas } = await import("../src/lib/plugins/runtime");
const { workspaceBinding } = await import("../src/lib/plugins/registry");
const node = (id: string) => ({ id, type: "text", title: id, position: { x: 0, y: 0 }, width: 100, height: 100, metadata: {} });

async function fixture() {
    const store = createCanvasStore(createMemoryCollection(), createMemoryCollection());
    await store.getState().load();
    const id = store.getState().importProject({ nodes: [node("one")], connections: [] });
    await store.getState().flush(id);
    const session = new CanvasSession({ project: store.getState().openProject(id)!, store: store.getState() });
    const scope = { ...workspaceBinding, kind: "project" as const, projectId: id, signal: session.signal };
    setPluginCanvas(session);
    return { session, scope, store };
}

async function activate(source: string, commandId?: string) {
    const pkg: PluginPackage = { name: "canvas-plugin-command-fixture", version: "1.0.0", infiniteCanvas: {
        id: "command-fixture", name: "Command test", client: "client.js",
    } };
    const create = URL.createObjectURL;
    URL.createObjectURL = () => `data:text/javascript,${encodeURIComponent(source)}#${crypto.randomUUID()}`;
    try { await activatePlugin(pkg, "fixture"); }
    finally { URL.createObjectURL = create; }
    return getPluginContext("command-fixture")!;
}

test("UI, Agent, and plugin share the same canvas command, commit one history entry, and preserve the real source", async (t) => {
    const { session, scope } = await fixture();
    t.after(async () => { await deactivatePlugin("command-fixture"); setPluginCanvas(null); await session.close(); });
    const ctx = await activate("export default {};");
    const sources: unknown[] = [];
    session.on("document.committed", event => { sources.push(event.source); });
    const input = { ops: [{ type: "add_node" as const, node: node("two") }, { type: "connect_nodes" as const, connection: { id: "edge", fromNodeId: "one", toNodeId: "two" } }] };
    const ui = await executeCommand(canvasApply, input, { scope, session, source: { kind: "ui" } });
    await executeCommand(canvasUndo, undefined, { scope, session });
    const agent = await executeCommand(canvasApply, input, { scope, session, source: { kind: "agent", id: "chat" } });
    await executeCommand(canvasUndo, undefined, { scope, session });
    const plugin = await ctx.commands.execute(canvasApply, input, { scope });
    assert.deepEqual(ui.nodes, agent.nodes);
    assert.deepEqual(ui.nodes, plugin.nodes);
    assert.deepEqual(plugin.connections, ui.connections);
    assert.deepEqual(sources.filter((_, index) => index % 2 === 0), [{ kind: "ui" }, { kind: "agent", id: "chat" }, { kind: "plugin", id: "command-fixture" }]);
    assert.equal(session.getHistory().past.length, 1);
    await ctx.commands.execute(canvasUndo, undefined, { scope });
    assert.equal(session.getSnapshot().nodes.length, 1);
    await ctx.commands.execute(canvasRedo, undefined, { scope });
    assert.equal(session.getSnapshot().nodes.length, 2);
    const before = session.getSnapshot();
    await assert.rejects(ctx.commands.execute(canvasApply, { ops: [{ type: "add_node", node: node("three") }, { type: "connect_nodes", connection: { id: "bad", fromNodeId: "three", toNodeId: "missing" } }] }, { scope }));
    assert.equal(session.getSnapshot(), before);
});

test("Real session capability reuses snapshots directly; mutation events record the calling plugin rather than a forged input identity", async (t) => {
    const { session, scope } = await fixture();
    t.after(async () => { await deactivatePlugin("command-fixture"); setPluginCanvas(null); await session.close(); });
    const ctx = await activate("export default {};");
    const api = ctx.capabilities.get(canvasSession, scope)!;
    const before = api.snapshot(undefined);
    assert.equal(api.snapshot(undefined), before);
    let source;
    session.on("document.committed", event => { source = event.source; });
    await api.transact({ ops: [{ type: "add_node", node: node("two") }] });
    assert.deepEqual(source, { kind: "plugin", id: "command-fixture" });
    assert.equal(session.getSnapshot().nodes.length, 2);
});

test("A real project ID with an arbitrary signal cannot authorize session writes; an explicitly issued canvas scope works", async (t) => {
    const { session, scope } = await fixture();
    t.after(async () => { await deactivatePlugin("command-fixture"); setPluginCanvas(null); await session.close(); });
    const ctx = await activate("export default {};");
    const forged = { ...scope, signal: new AbortController().signal };
    const before = session.getSnapshot();
    const input = { ops: [{ type: "add_node" as const, node: node("two") }] };
    assert.throws(() => ctx.capabilities.get(canvasSession, forged), { code: "PLUGIN_PROJECT_CHANGED" });
    assert.equal(ctx.commands.canExecute(canvasApply, input, { scope: forged }), false);
    await assert.rejects(ctx.commands.execute(canvasApply, input, { scope: forged }), { code: "PLUGIN_PROJECT_CHANGED" });
    assert.equal(session.getSnapshot(), before);
    const actual = ctx.canvas().scope;
    await ctx.capabilities.get(canvasSession, actual)!.transact(input);
    assert.equal(session.getSnapshot().nodes.length, 2);
});

test("Async plugin commands capture the original scene and do not modify the old or new canvas after switching projects", async (t) => {
    const first = await fixture();
    const command = defineCommand({ id: "command-fixture:delayed", scope: "project", input: z.void(), output: z.void() });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    Object.assign(globalThis, { s4Command: command, s4CommandPoint: commands, s4Gate: gate });
    const ctx = await activate('export default { contributions: [{ point: globalThis.s4CommandPoint, id: globalThis.s4Command.id, value: { command: globalThis.s4Command, title: "Delayed", run: async (_, { canvas }) => { await globalThis.s4Gate; await canvas.transact([{ type: "update_node", id: "one", patch: { title: "late" } }]); } } }] };', command.id);
    const pending = ctx.commands.execute(command, undefined, { scope: first.scope });
    const rejected = assert.rejects(pending, { code: "PLUGIN_PROJECT_CHANGED" });
    const second = await fixture();
    t.after(async () => {
        await deactivatePlugin("command-fixture"); setPluginCanvas(null);
        await Promise.all([first.session.close(), second.session.close()]);
        for (const key of ["s4Command", "s4CommandPoint", "s4Gate"]) Reflect.deleteProperty(globalThis, key);
    });
    release();
    await rejected;
    assert.equal(first.session.getSnapshot().nodes[0].title, "one");
    assert.equal(second.session.getSnapshot().nodes[0].title, "one");
});

test("Command preparation and input validation callback failures are constrained by fixed error boundaries; cancellation prevents commit", async (t) => {
    const { session, scope } = await fixture();
    t.after(async () => { setPluginCanvas(null); await session.close(); });
    const before = session.getSnapshot();
    const throwing = defineCommand({ ...canvasApply, input: z.any().transform(() => { throw new Error("private-validation"); }) });
    await assert.rejects(executeCommand(throwing, {}, { scope, session }), error => {
        assert.equal((error as { code: string }).code, "PLUGIN_OPERATION_FAILED");
        assert.equal((error as Error).message.includes("private-validation"), false);
        return true;
    });
    const controller = new AbortController();
    const cancelling = defineCommand({ ...canvasApply, input: canvasApply.input.transform(value => { controller.abort("private-reason"); return value; }) });
    await assert.rejects(executeCommand(cancelling, { ops: [{ type: "add_node", node: node("two") }] }, { scope, session, signal: controller.signal }), { code: "PLUGIN_INACTIVE" });
    assert.equal(session.getSnapshot(), before);
});

test("Both sides validate raw values independently; independently bundled copies of the same contract do not chain transforms", async (t) => {
    t.after(async () => {
        await deactivatePlugin("command-fixture");
        for (const key of ["s4Command", "s4CommandPoint"]) Reflect.deleteProperty(globalThis, key);
    });
    const definition = () => defineCommand({ id: "command-fixture:transform", scope: "workspace", input: z.number().transform(value => value + 1), output: z.number().transform(value => value + 1) });
    for (const shared of [true, false]) {
        const actual = definition();
        const expected = shared ? actual : definition();
        Object.assign(globalThis, { s4Command: actual, s4CommandPoint: commands });
        const ctx = await activate('export default { contributions: [{ point: globalThis.s4CommandPoint, id: globalThis.s4Command.id, value: { command: globalThis.s4Command, title: "Transform", run: value => value } }] };', actual.id);
        assert.equal(await ctx.commands.execute(expected, 2, { scope: ctx.scope }), 4);
        await deactivatePlugin("command-fixture");
    }
});

test("Undo and redo restore the selection captured for each history step, filtered to the target graph and emitted only when it changes", async (t) => {
    const { session, scope } = await fixture();
    t.after(async () => { setPluginCanvas(null); await session.close(); });
    session.setSelection({ nodeIds: ["one"], connectionId: null }, { kind: "ui" });
    await executeCommand(canvasApply, { ops: [{ type: "update_node", id: "one", patch: { title: "Renamed" } }] }, { scope, session, source: { kind: "ui" } });
    const events: unknown[] = [];
    session.on("selection.changed", (payload) => { events.push(payload.selection); });
    assert.equal(session.undo({ kind: "ui" }).nodes[0].title, "one");
    assert.deepEqual(session.getSnapshot().selection, { nodeIds: ["one"], connectionId: null });
    assert.equal(events.length, 0);
    assert.equal(session.redo({ kind: "ui" }).nodes[0].title, "Renamed");
    assert.deepEqual(session.getSnapshot().selection, { nodeIds: ["one"], connectionId: null });
    assert.equal(events.length, 0);

    await executeCommand(canvasApply, { ops: [{ type: "add_node", node: node("two") }, { type: "connect_nodes", connection: { id: "edge", fromNodeId: "one", toNodeId: "two" } }] }, { scope, session, source: { kind: "ui" } });
    session.setSelection({ nodeIds: ["one"], connectionId: "edge" }, { kind: "ui" });
    events.length = 0;
    const afterUndo = session.undo({ kind: "ui" });
    assert.deepEqual(afterUndo.selection, { nodeIds: ["one"], connectionId: null });
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], { nodeIds: ["one"], connectionId: null });
    session.redo({ kind: "ui" });
    assert.deepEqual(session.getSnapshot().selection, { nodeIds: ["one"], connectionId: "edge" });
    assert.equal(events.length, 2);
    assert.deepEqual(events[1], { nodeIds: ["one"], connectionId: "edge" });
    events.length = 0;

    await executeCommand(canvasApply, { ops: [{ type: "delete_node", ids: ["one"] }] }, { scope, session, source: { kind: "ui" } });
    assert.deepEqual(session.getSnapshot().selection, { nodeIds: [], connectionId: null });
    assert.equal(events.length, 1);
    events.length = 0;
    const restored = session.undo({ kind: "ui" });
    assert.equal(restored.nodes.some((item) => item.id === "one"), true);
    assert.deepEqual(restored.selection, { nodeIds: ["one"], connectionId: "edge" });
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], { nodeIds: ["one"], connectionId: "edge" });
    const afterRedo = session.redo({ kind: "ui" });
    assert.equal(afterRedo.nodes.some((item) => item.id === "one"), false);
    assert.deepEqual(afterRedo.selection, { nodeIds: [], connectionId: null });
    assert.equal(events.length, 2);
});

test("Canvas history coalesces consecutive commits with the same coalesceKey and resets the chain on key change, keyless commits, and undo/redo", async (t) => {
    const { session, scope } = await fixture();
    t.after(async () => { setPluginCanvas(null); await session.close(); });
    const prompt = (value: string, coalesceKey?: string) => executeCommand(canvasApply, {
        ops: [{ type: "update_node", id: "one", metadata: { composerContent: value } }],
        ...(coalesceKey === undefined ? {} : { coalesceKey }),
    }, { scope, session, source: { kind: "ui" } });
    await prompt("a", "prompt:one");
    await prompt("ab", "prompt:one");
    await prompt("abc", "prompt:one");
    assert.equal(session.getHistory().past.length, 1);
    assert.equal(session.getSnapshot().nodes[0].metadata?.composerContent, "abc");
    assert.equal(session.undo({ kind: "ui" }).nodes[0].metadata?.composerContent, undefined);
    assert.equal(session.getSnapshot().canUndo, false);
    assert.equal(session.redo({ kind: "ui" }).nodes[0].metadata?.composerContent, "abc");
    assert.equal(session.getHistory().past.length, 1);
    await prompt("abcd", "prompt:one");
    assert.equal(session.getHistory().past.length, 2);
    await prompt("other-key", "prompt:other");
    assert.equal(session.getHistory().past.length, 3);
    await prompt("keyless");
    assert.equal(session.getHistory().past.length, 4);
    await prompt("keyless-2");
    assert.equal(session.getHistory().past.length, 5);
    await prompt("rekeyed", "prompt:other");
    assert.equal(session.getHistory().past.length, 6);
    await prompt("rekeyed-2", "prompt:other");
    assert.equal(session.getHistory().past.length, 6);
    for (let index = 0; index < 55; index++) await prompt(`value-${index}`, `key:${index}`);
    assert.equal(session.getHistory().past.length, 50);
    assert.equal(session.getSnapshot().canUndo, true);
});

test("A corrupt project record is isolated during load, stays unchanged, and valid projects still load", async () => {
    const values = new Map<string, unknown>();
    const projects = createMemoryCollection(values);
    const preferences = createMemoryCollection();
    const seed = createCanvasStore(projects, preferences);
    await seed.getState().load();
    const validId = seed.getState().importProject({ title: "Valid", nodes: [node("one")], connections: [] });
    await seed.getState().flush(validId);
    const corrupt = { schemaVersion: 1, id: "broken", title: "Broken", nodes: "invalid", connections: [] };
    values.set("broken", corrupt);
    const reopened = createCanvasStore(projects, preferences);
    await reopened.getState().load();
    assert.equal(reopened.getState().hydrated, true);
    assert.equal(reopened.getState().loadError, "1 canvas could not be read and was left unchanged on disk.");
    assert.deepEqual(reopened.getState().projects.map((project) => project.id), [validId]);
    assert.deepEqual(values.get("broken"), corrupt);
    assert.deepEqual(await projects.getItem("broken"), corrupt);
});

test("Agent discovery binds only the original project and command; replacement and deactivation cannot deliver late output", async (t) => {
    const { agentTools } = await import("@infinite-canvas/plugin-sdk/builtin");
    const { discoverAgentTools, callDiscoveredAgentTool } = await import("../src/lib/agent/plugin-tools");
    const { session, store } = await fixture();
    const replacement = new CanvasSession({ project: store.getState().openProject(session.projectId)!, store: store.getState() });
    const id = "agent-test:shots";
    const command = defineCommand({ id, scope: "project", input: z.object({ n: z.number().int().positive() }).strict(), output: z.object({ n: z.number() }) });
    const workspace = defineCommand({ id: "agent-test:titles", scope: "workspace", input: z.object({}).strict(), output: z.object({ title: z.string() }) });
    const pkg: PluginPackage = { name: "agent-tools-test", version: "1.0.0", infiniteCanvas: {
        id: "agent-test", name: "Tools", client: "client.js",
    } };
    await activatePlugin(pkg);
    const ctx = getPluginContext("agent-test")!;
    t.after(async () => { setPluginCanvas(null); await deactivatePlugin("agent-test"); await Promise.all([session.close(), replacement.close()]); });
    ctx.extensions.contribute(commands, { id: workspace.id, value: { command: workspace, title: "Read", run: () => ({ title: "Public" }) } });
    ctx.extensions.contribute(agentTools, { id: workspace.id, value: { description: "Title", command: workspace, readOnly: true } });
    ctx.extensions.contribute(agentTools, { id, value: { description: "Shots", command } });
    let count = 0;
    const enter = Promise.withResolvers<void>(), gate = Promise.withResolvers<void>();
    let callSignal: AbortSignal | undefined;
    function register() {
        return ctx.extensions.contribute(commands, { id, value: { command, title: "Create", run: async (input, context) => {
            count++; callSignal = context.signal;
            if (input.n === 3) { enter.resolve(); await gate.promise; }
            return { n: input.n, private: "Workspace private data" };
        } } });
    }
    const release = register();
    const discover = async () => (await discoverAgentTools(session.projectId)).find(row => !row.descriptor.readOnly)!.descriptor;
    assert.deepEqual((await discoverAgentTools()).map(row => row.descriptor.name), ["plugin_read_agent-test_titles"]);
    const first = await discover();
    const invoke = (n: number, binding = first.binding) => callDiscoveredAgentTool(first.name, { binding, input: { n } }, session.projectId);
    await assert.rejects(invoke(0), /INVALID_ARGUMENTS/);
    assert.deepEqual(await invoke(2), { n: 2 });
    setPluginCanvas(replacement); // Same project ID; the old session is still active.
    assert.throws(() => invoke(2), /UNKNOWN_TOOL/);
    const second = await discover();
    assert.notEqual(first.binding, second.binding);
    release(); register();
    assert.throws(() => invoke(2, second.binding), /UNKNOWN_TOOL/);
    const last = await discover();
    const running = assert.rejects(invoke(3, last.binding));
    await enter.promise;
    let stopped = false;
    const stop = deactivatePlugin("agent-test").then(() => { stopped = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(callSignal?.aborted, true);
    assert.equal(stopped, false);
    gate.resolve(); await Promise.all([running, stop]);
    assert.equal(count, 2);
});
