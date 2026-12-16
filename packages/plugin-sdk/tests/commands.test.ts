import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { defineCommand } from "../src/commands";
import { canvasApply, canvasRedo, canvasSelect, canvasSession, canvasSnapshotSchema, canvasUndo, canvasViewport, commands, models } from "../src/builtin";
import { ExtensionRegistry, PluginScope, contribute, type ScopeBinding } from "../src/runtime/index";
import { readonlySnapshot } from "../src/readonly-snapshot";
import type { CanvasSnapshot } from "../src/canvas";
import type { ModelsCapability, PluginCommand } from "../src/types";

const binding = (scope: PluginScope, project = false): ScopeBinding => ({ kind: project ? "project" : "workspace", workspaceId: "workspace", ...(project ? { projectId: "project" } : {}), signal: scope.signal });
const document = () => ({ projectId: "project", revision: 0, nodes: [{ id: "node", type: "text", title: "Text", position: { x: 0, y: 0 }, width: 100, height: 100, metadata: { prompt: "Initial" } }], connections: [], selection: { nodeIds: [], connectionId: null }, viewport: { x: 0, y: 0, k: 1 }, canUndo: false, canRedo: false });

test("Public commands contain only stable identity, scope, and schema; description is frozen and implementation mixing is rejected", () => {
    const definition = { id: "example:rename", scope: "project" as const, input: z.object({ title: z.string() }), output: z.object({ changed: z.boolean() }) };
    const command = defineCommand(definition);
    assert.ok(Object.isFrozen(command));
    assert.equal(command.input, definition.input);
    assert.equal(command.output, definition.output);
    definition.id = "example:changed";
    assert.equal(command.id, "example:rename");
    assert.throws(() => defineCommand({ ...definition, run: () => {} } as never));
    assert.throws(() => defineCommand({ ...definition, id: "without-namespace" }));
    assert.throws(() => defineCommand({ ...definition, input: {} } as never));
});

test("Command implementations register through the unified catalog, are discoverable in workspaces without a canvas, and old run-signature shells are no longer accepted", () => {
    const registry = new ExtensionRegistry();
    const host = registry.createInstance({ id: "builtin", scope: new PluginScope() });
    host.register({ extensionPoints: [commands] });
    const command = defineCommand({ id: "example:work", scope: "workspace", input: z.string(), output: z.number() });
    const implementation: PluginCommand<string, number> = { command, title: "Workspace action", enabled: (input, context) => input.length > 0 && context.canvas === null, run: (input) => input.length };
    assert.equal(commands.scope, "application");
    assert.equal(commands.schema.safeParse(implementation).success, true);
    assert.equal(commands.schema.safeParse({ id: command.id, title: "Old entry", locations: ["canvas.toolbar"], run: () => {} }).success, false);
    const plugin = registry.createInstance({ id: "example", scope: new PluginScope() });
    plugin.register({ contributions: [contribute(commands, { id: command.id, value: implementation })] });
    const entries = registry.query({ ...commands }, binding(new PluginScope()));
    assert.equal(entries[0].id, command.id);
    assert.equal(entries[0].value.command.id, command.id);
    assert.equal(entries[0].value.run, implementation.run);
});

test("Public canvas commands reuse pure document op schemas; graph edits, selection, and viewport submit as a single input", () => {
    const input = { ops: [{ type: "update_node", id: "node", patch: { title: "Updated" } }], selection: { nodeIds: ["node"], connectionId: null }, viewport: { x: 20, y: 30, k: 1 } };
    assert.deepEqual(canvasApply.input.parse(input), input);
    assert.equal(canvasApply.input.safeParse({ ops: [...input.ops, { type: "unknown" }] }).success, false);
    assert.equal(canvasApply.input.safeParse({ ops: input.ops, selection: { nodeIds: "node", connectionId: null } }).success, false);
    assert.equal(canvasApply.input.safeParse({ ops: [{ type: "run_generation", nodeId: "node" }] }).success, false);
    assert.equal(canvasSelect.input.safeParse(input.selection).success, true);
    assert.equal(canvasViewport.input.safeParse(input.viewport).success, true);
    for (const k of [0, -1, Infinity, Number.NaN]) {
        assert.equal(canvasViewport.input.safeParse({ ...input.viewport, k }).success, false);
        assert.equal(canvasApply.input.safeParse({ ...input, viewport: { ...input.viewport, k } }).success, false);
    }
    for (const command of [canvasApply, canvasUndo, canvasRedo, canvasSelect, canvasViewport]) {
        assert.equal(command.scope, "project");
        assert.equal(command.output, canvasSnapshotSchema);
    }
    assert.equal(canvasUndo.input.safeParse(undefined).success, true);
    assert.equal(canvasRedo.input.safeParse(undefined).success, true);
});

test("The official canvas capability preserves cached snapshot identity, while plain shallow-frozen results remain isolated from provider-writable data", async () => {
    const registry = new ExtensionRegistry();
    let current: CanvasSnapshot = readonlySnapshot(document());
    const host = registry.createInstance({ id: "builtin", scope: new PluginScope() });
    host.capabilities.provide(canvasSession, { snapshot: () => current, transact: () => current, undo: () => current, redo: () => current, select: () => {}, viewport: () => {}, flush: async () => {} });
    const caller = new PluginScope();
    assert.throws(() => registry.getCapability(canvasSession, binding(caller)), { code: "PLUGIN_CONTRACT_MISMATCH" });
    const handle = registry.getCapability(canvasSession, binding(caller, true), caller)!;
    assert.equal(handle.snapshot(undefined), current);
    assert.equal(handle.snapshot(undefined), handle.snapshot(undefined));
    const shallow = Object.freeze(document());
    current = shallow;
    const detached = handle.snapshot(undefined);
    assert.notEqual(detached, shallow);
    shallow.nodes[0].metadata.prompt = "External change";
    assert.equal(detached.nodes[0].metadata!.prompt, "Initial");
    assert.ok(Object.isFrozen(detached.nodes[0].metadata));
    await caller.close();
    assert.throws(() => handle.snapshot(undefined), { code: "PLUGIN_SCOPE_CLOSED" });
});

test("Workspace model contract needs no canvas; single-object calls preserve per-call cancellation and streaming callbacks", async () => {
    const registry = new ExtensionRegistry();
    const invocation = new AbortController();
    const deltas: string[] = [];
    const task = { token: crypto.randomUUID(), workId: "scene" };
    let receivedSignal: AbortSignal | undefined;
    const implementation: ModelsCapability = {
        listModels: () => [{ value: "configured", label: "Configured model" }], defaultModel: () => "configured",
        generateImage: async () => ({ images: ["image"] }), generateVideo: async () => ({ url: "video", mimeType: "video/mp4" }),
        submitVideo: async (input) => { assert.equal(input.workId, task.workId); return { kind: "accepted", handle: task }; },
        generateText: async (input, context) => { receivedSignal = input.signal; assert.equal(context.scope.projectId, undefined); input.onDelta?.("Delta"); return { text: input.prompt }; },
    };
    const host = registry.createInstance({ id: "builtin", scope: new PluginScope() });
    host.capabilities.provide(models, implementation);
    const handle = registry.getCapability(models, binding(new PluginScope()))!;
    assert.equal(handle.listModels({})[0].value, "configured");
    assert.equal(handle.defaultModel({ capability: "text" }), "configured");
    assert.deepEqual(await handle.submitVideo({ prompt: "Shot", workId: task.workId }), { kind: "accepted", handle: task });
    assert.deepEqual(await handle.generateText({ prompt: "Question", signal: invocation.signal, onDelta: (text) => { deltas.push(text); } }), { text: "Question" });
    assert.equal(receivedSignal, invocation.signal);
    assert.deepEqual(deltas, ["Delta"]);
    assert.equal(models.methods.generateText.input.safeParse("Old multi-argument call").success, false);
    assert.equal(models.methods.generateText.input.safeParse({ prompt: "Question", signal: {} }).success, false);
});

test("Canvas flush is tracked through the official capability; the caller stops waiting and the save actually finishes", async (context) => {
    context.mock.method(console, "error", () => {});
    const registry = new ExtensionRegistry();
    const current = readonlySnapshot(document());
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const host = registry.createInstance({ id: "builtin", scope: new PluginScope() });
    host.capabilities.provide(canvasSession, { snapshot: () => current, transact: () => current, undo: () => current, redo: () => current, select: () => {}, viewport: () => {}, flush: () => gate });
    const caller = new PluginScope();
    const handle = registry.getCapability(canvasSession, binding(caller, true), caller)!;
    const pending = assert.rejects(handle.flush(undefined), { code: "PLUGIN_SCOPE_CLOSED" });
    let closed = false;
    const closing = caller.close().then(() => { closed = true; });
    await Promise.resolve();
    assert.equal(closed, false);
    release();
    await Promise.all([pending, closing]);
    assert.equal(closed, true);
});
