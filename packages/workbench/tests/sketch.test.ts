import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageExportError, exportFileName } from "@infinite-canvas/shared/canvas/image-ops/export-spec";
import { applyOps } from "@infinite-canvas/shared/canvas/ops/apply";
import { canvasNodeMedia, mapCanvasResources } from "@infinite-canvas/shared/canvas/ops/archive-resources";
import { CanvasNodeType, canvasNodeSchema, type CanvasDocument } from "@infinite-canvas/shared/canvas/schema/canvas";
import { NODE_DEFAULT_SIZE, NODE_SPECS } from "@infinite-canvas/shared/canvas/schema/node-specs";
import { eraseSketchAt, hitTestSketchElement, sketchArrowHeadPath, sketchPenOutlinePath } from "@infinite-canvas/shared/canvas/sketch/geometry";
import { emptySketch, parseSketch, type SketchElement, type SketchMetadata, type SketchUnderlay, type SketchPoint } from "@infinite-canvas/shared/canvas/sketch/schema";
import { serializeSketchSvg } from "@infinite-canvas/shared/canvas/sketch/svg";
import {
    clampSketchUnderlay, createSketchUnderlay, fitSketchUnderlay, nudgeSketchUnderlay, scaleSketchUnderlay,
    setSketchUnderlayOpacity, sketchUnderlayHeight, sketchUnderlayScalePercent, toggleSketchUnderlayLock,
    toggleSketchUnderlayVisibility,
} from "@infinite-canvas/shared/canvas/sketch/underlay";
import { toolInputSchemas } from "@infinite-canvas/shared/canvas/tools/schemas";
import { collectStorageReferences, projectMediaResources } from "@infinite-canvas/shared/resource-references";
import { archiveResourceId, archiveResources } from "@infinite-canvas/shared/work-archive";
import { createSketchPointerGate } from "../src/lib/canvas/sketch-input";
import {
    SKETCH_EXPORT_SCALE, downloadSketchExport, sketchExportErrorMessage, sketchExportFileName, sketchPngDimensions,
} from "../src/lib/canvas/sketch-export";

function validUnderlay(overrides: Partial<SketchUnderlay> = {}): SketchUnderlay {
    return {
        storageKey: "image:underlay", x: 26, y: 18, width: 330,
        naturalWidth: 360, naturalHeight: 250, opacity: 0.65, visible: true, locked: false,
        ...overrides,
    };
}

function sampleElements(): SketchElement[] {
    return [
        { id: "pen-1", kind: "pen", color: "ink", size: "medium", points: [[20, 20, 0.5], [80, 30, 0.8], [120, 60, 0.4]] },
        { id: "rect-1", kind: "rect", color: "accent", size: "thick", x1: 20, y1: 70, x2: 140, y2: 120 },
        { id: "ellipse-1", kind: "ellipse", color: "gray", size: "thin", x1: 160, y1: 70, x2: 240, y2: 120 },
        { id: "line-1", kind: "line", color: "white", size: "medium", x1: 260, y1: 70, x2: 340, y2: 120 },
        { id: "arrow-1", kind: "arrow", color: "ink", size: "medium", x1: 360, y1: 70, x2: 440, y2: 120 },
        { id: "text-1", kind: "text", color: "accent", size: "medium", x: 40, y: 200, text: "Hello sketch" },
    ];
}

function sampleSketch(overrides: Partial<SketchMetadata> = {}): SketchMetadata {
    return { version: 1, paper: { width: 556, height: 312 }, elements: sampleElements(), ...overrides };
}

function canvasDocument(nodes: CanvasDocument["nodes"]): CanvasDocument {
    return {
        schemaVersion: 1, id: "project-sketch", title: "Sketch project",
        createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        nodes, connections: [],
    };
}

function sketchNode(id: string, sketch?: SketchMetadata): CanvasDocument["nodes"][number] {
    return {
        id, type: CanvasNodeType.Sketch, title: "Sketch", position: { x: 0, y: 0 }, width: 560, height: 360,
        metadata: { content: "", status: "idle", ...(sketch ? { sketch } : {}) },
    };
}

function parseSketchNode(sketch: unknown) {
    return canvasNodeSchema.safeParse({
        id: "sketch-1", type: CanvasNodeType.Sketch, title: "Sketch", position: { x: 0, y: 0 }, width: 560, height: 360,
        metadata: { content: "", status: "idle", sketch },
    });
}

test("sketch node type, defaults and metadata schema", () => {
    assert.equal(CanvasNodeType.Sketch, "sketch");
    assert.deepEqual(NODE_DEFAULT_SIZE[CanvasNodeType.Sketch], { width: 560, height: 360, title: "Sketch" });
    assert.deepEqual(NODE_SPECS[CanvasNodeType.Sketch].metadata, { content: "", status: "idle" });
    assert.equal(NODE_SPECS[CanvasNodeType.Sketch].width, 560);
    assert.equal(NODE_SPECS[CanvasNodeType.Sketch].height, 360);

    const validSketch = sampleSketch({ underlay: validUnderlay() });
    const parsed = parseSketchNode(validSketch);
    assert.equal(parsed.success, true);
    if (parsed.success) {
        assert.deepEqual(parsed.data.metadata?.sketch, validSketch);
        assert.equal(parsed.data.metadata?.content, "");
        assert.equal(parsed.data.metadata?.status, "idle");
    }

    assert.equal(parseSketchNode({ ...validSketch, underlay: { ...validUnderlay(), opacity: 2 } }).success, false);
    assert.equal(parseSketchNode({ ...sampleSketch(), version: 2 }).success, false);
    assert.equal(parseSketchNode({
        ...sampleSketch(),
        elements: [{ id: "text-1", kind: "text", color: "ink", size: "medium", x: 10, y: 20, text: "" }],
    }).success, false);
    assert.equal(parseSketchNode({
        ...sampleSketch(),
        elements: [{ id: "pen-bad", kind: "pen", color: "ink", size: "medium", points: [[10, 10, 0.5, 1]] }],
    }).success, false);
    assert.equal(parseSketchNode({
        ...sampleSketch(),
        elements: [{ id: "pen-bad", kind: "pen", color: "ink", size: "medium", points: [[Number.NaN, 10, 0.5]] }],
    }).success, false);
    assert.equal(parseSketchNode({
        ...sampleSketch(),
        elements: [{ id: "pen-bad", kind: "pen", color: "ink", size: "medium", points: [[10, 10, 2]] }],
    }).success, false);
});

test("canvas tool schemas accept the sketch node type", () => {
    const parsed = toolInputSchemas.canvas_get_state.safeParse({ types: ["sketch"] });
    assert.equal(parsed.success, true);
    if (parsed.success) assert.deepEqual(parsed.data.types, ["sketch"]);
    assert.equal(toolInputSchemas.canvas_get_state.safeParse({ types: ["not-a-type"] }).success, false);
    assert.equal(toolInputSchemas.canvas_apply_ops.safeParse({ ops: [{ type: "add_node", nodeType: "sketch", title: "Sketch" }] }).success, true);
});

test("applyOps update_node replaces sketch metadata wholesale and keeps sibling fields", () => {
    const oldSketch = sampleSketch({ underlay: validUnderlay() });
    const nextSketch = sampleSketch({ elements: [sampleElements()[1]] });
    const document = canvasDocument([{
        ...sketchNode("sketch-1", oldSketch),
        metadata: { content: "keep", status: "success", fileName: "note.png", sketch: oldSketch },
    }]);
    const updated = applyOps(document, [{ type: "update_node", id: "sketch-1", metadata: { sketch: nextSketch } }]);
    assert.deepEqual(updated.nodes[0].metadata?.sketch, nextSketch);
    assert.equal(Object.hasOwn(updated.nodes[0].metadata!.sketch!, "underlay"), false);
    assert.equal(updated.nodes[0].metadata?.content, "keep");
    assert.equal(updated.nodes[0].metadata?.status, "success");
    assert.equal(updated.nodes[0].metadata?.fileName, "note.png");
    assert.deepEqual(document.nodes[0].metadata?.sketch, oldSketch);
});

test("archive and storage references include sketch underlay images and remap their keys", () => {
    const underlayKey = "image:underlay-ref";
    const document = canvasDocument([
        sketchNode("sketch-with-ref", sampleSketch({ underlay: validUnderlay({ storageKey: underlayKey }) })),
        sketchNode("sketch-without-ref", sampleSketch()),
    ]);
    const resources = archiveResources({ kind: "canvas", document, threads: [] });
    assert.equal(resources.has(archiveResourceId({ collection: "images", key: underlayKey })), true);
    assert.equal(resources.size, 1);

    const underlayResource = { collection: "images" as const, key: underlayKey };
    assert.deepEqual(canvasNodeMedia([document.nodes[0]]), [underlayResource]);
    assert.deepEqual(canvasNodeMedia([document.nodes[1]]), []);
    assert.deepEqual(projectMediaResources(document), [underlayResource]);
    assert.deepEqual(
        collectStorageReferences(underlayResource, "projects", document.id, document),
        [{ kind: "project", id: document.id, title: document.title }],
    );

    const sketchOnly = canvasDocument([sketchNode("sketch-only", sampleSketch())]);
    assert.equal(archiveResources({ kind: "canvas", document: sketchOnly, threads: [] }).size, 0);
    assert.deepEqual(projectMediaResources(sketchOnly), []);

    const remapped = mapCanvasResources(document, (resource) => `mapped-${resource.key}`);
    assert.equal(remapped.nodes[0].metadata?.sketch?.underlay?.storageKey, `mapped-${underlayKey}`);
    assert.equal(remapped.nodes[0].metadata?.sketch?.underlay?.width, 330);
    assert.deepEqual(remapped.nodes[0].metadata?.sketch?.elements, document.nodes[0].metadata?.sketch?.elements);
    assert.equal(remapped.nodes[1].metadata?.sketch?.underlay, undefined);
    assert.equal(document.nodes[0].metadata?.sketch?.underlay?.storageKey, underlayKey);
});

test("emptySketch returns fresh defaults and parseSketch falls back on invalid input", () => {
    const first = emptySketch();
    const second = emptySketch();
    assert.deepEqual(first, { version: 1, paper: { width: 556, height: 312 }, elements: [] });
    assert.notStrictEqual(first, second);
    assert.notStrictEqual(first.paper, second.paper);
    assert.notStrictEqual(first.elements, second.elements);

    assert.deepEqual(parseSketch(undefined), emptySketch());
    assert.deepEqual(parseSketch({ version: 2 }), emptySketch());
    assert.deepEqual(parseSketch({
        version: 1, paper: { width: 556, height: 312 },
        elements: [{ id: "text-1", kind: "text", color: "ink", size: "medium", x: 10, y: 20, text: "" }],
    }), emptySketch());
    assert.deepEqual(parseSketch("not a sketch"), emptySketch());

    const valid = sampleSketch({ underlay: validUnderlay() });
    const parsed = parseSketch(valid);
    assert.deepEqual(parsed, valid);
    assert.notStrictEqual(parsed, valid);
});

test("pen outlines handle single points, pressure and duplicate points deterministically", () => {
    const single = sketchPenOutlinePath([[50, 60, 0.5]], 2.5);
    assert.ok(single.startsWith("M "));
    assert.ok(single.endsWith(" Z"));
    assert.equal(single.split(" A ").length - 1, 2);
    assert.doesNotMatch(single, /NaN|undefined|Infinity/);

    const points: SketchPoint[] = [[10, 10, 0.5], [40, 20, 0.5], [70, 10, 0.5]];
    const outline = sketchPenOutlinePath(points, 2.5);
    assert.ok(outline.startsWith("M "));
    assert.ok(outline.includes(" L "));
    assert.ok(outline.endsWith(" Z"));
    assert.doesNotMatch(outline, /NaN|undefined|Infinity/);
    assert.equal(sketchPenOutlinePath(points, 2.5), outline);

    for (const duplicatePoints of [
        [[10, 10, 0.5], [10, 10, 0.5], [40, 40, 0.5]] as SketchPoint[],
        [[5, 5, 0.5], [5, 5, 0.5]] as SketchPoint[],
    ]) {
        assert.doesNotMatch(sketchPenOutlinePath(duplicatePoints, 4), /NaN|undefined|Infinity/);
    }

    const thin = sketchPenOutlinePath([[10, 10, 0], [50, 10, 0]], 4);
    const thick = sketchPenOutlinePath([[10, 10, 1], [50, 10, 1]], 4);
    assert.notEqual(thin, thick);
    assert.ok(thin.includes("11.1") && thin.includes("8.9"));
    assert.ok(thick.includes("12.9") && thick.includes("7.1"));
});

test("arrow heads draw two wings meeting at the tip", () => {
    const path = sketchArrowHeadPath(0, 0, 100, 25, 2.5);
    assert.match(path, /^M [-\d.]+ [-\d.]+ L 100 25 M [-\d.]+ [-\d.]+ L 100 25$/);
    assert.equal(path.split("M ").length - 1, 2);
    assert.equal(path.split("L 100 25").length - 1, 2);
    assert.doesNotMatch(path, /NaN|undefined|Infinity/);
});

test("hit testing covers pen, shape, line, arrow and text elements", () => {
    const pen: SketchElement = { id: "pen", kind: "pen", color: "ink", size: "medium", points: [[10, 10, 0.5], [100, 10, 0.5]] };
    assert.equal(hitTestSketchElement(pen, 50, 10), true);
    assert.equal(hitTestSketchElement(pen, 50, 100), false);

    const rect: SketchElement = { id: "rect", kind: "rect", color: "ink", size: "medium", x1: 20, y1: 20, x2: 120, y2: 80 };
    assert.equal(hitTestSketchElement(rect, 60, 50), true);
    assert.equal(hitTestSketchElement(rect, 300, 300), false);

    const ellipse: SketchElement = { id: "ellipse", kind: "ellipse", color: "ink", size: "medium", x1: 20, y1: 20, x2: 120, y2: 80 };
    assert.equal(hitTestSketchElement(ellipse, 70, 50), true);
    assert.equal(hitTestSketchElement(ellipse, 70, 120), false);

    const line: SketchElement = { id: "line", kind: "line", color: "ink", size: "medium", x1: 0, y1: 0, x2: 100, y2: 0 };
    assert.equal(hitTestSketchElement(line, 50, 3), true);
    assert.equal(hitTestSketchElement(line, 50, 50), false);

    const arrow: SketchElement = { id: "arrow", kind: "arrow", color: "ink", size: "medium", x1: 0, y1: 0, x2: 100, y2: 0 };
    assert.equal(hitTestSketchElement(arrow, 50, 3), true);
    assert.equal(hitTestSketchElement(arrow, 50, 50), false);

    const text: SketchElement = { id: "text", kind: "text", color: "ink", size: "medium", x: 10, y: 40, text: "Hello" };
    assert.equal(hitTestSketchElement(text, 20, 35), true);
    assert.equal(hitTestSketchElement(text, 400, 300), false);
});

test("eraseSketchAt removes the topmost hit without mutating the input", () => {
    const bottom: SketchElement = { id: "bottom", kind: "rect", color: "ink", size: "medium", x1: 20, y1: 20, x2: 120, y2: 120 };
    const top: SketchElement = { id: "top", kind: "rect", color: "accent", size: "medium", x1: 40, y1: 40, x2: 100, y2: 100 };
    const sketch: SketchMetadata = { version: 1, paper: { width: 556, height: 312 }, elements: [bottom, top] };
    const snapshot = structuredClone(sketch);

    const erased = eraseSketchAt(sketch, 60, 60);
    assert.ok(erased);
    assert.deepEqual(erased.elements.map((element) => element.id), ["bottom"]);
    assert.deepEqual(sketch, snapshot);

    const edgeErase = eraseSketchAt(sketch, 25, 25);
    assert.ok(edgeErase);
    assert.deepEqual(edgeErase.elements.map((element) => element.id), ["top"]);
    assert.equal(eraseSketchAt(sketch, 500, 300), null);
    assert.deepEqual(sketch, snapshot);
});

test("pointer gate accepts pen input and ignores touches while a pen is active", () => {
    const gate = createSketchPointerGate();
    assert.equal(gate.activePointerId(), null);
    assert.equal(gate.penActive(), false);
    assert.deepEqual(gate.down(1, "pen"), { accept: true });
    assert.equal(gate.activePointerId(), 1);
    assert.equal(gate.penActive(), true);
    assert.equal(gate.move(1), true);
    assert.deepEqual(gate.down(2, "touch"), { accept: false });
    assert.equal(gate.move(2), false);
    assert.equal(gate.up(2), false);
    assert.equal(gate.cancel(2), false);
    assert.equal(gate.activePointerId(), 1);
    assert.equal(gate.up(1), true);
    assert.equal(gate.activePointerId(), null);
    assert.equal(gate.penActive(), false);
    assert.deepEqual(gate.down(3, "touch"), { accept: true });
    assert.equal(gate.move(3), true);
    assert.equal(gate.up(3), true);
});

test("pointer gate hands touch ownership to pen, ignores others, supports mouse and reset", () => {
    const gate = createSketchPointerGate();
    assert.deepEqual(gate.down(10, "touch"), { accept: true });
    assert.equal(gate.activePointerId(), 10);
    assert.equal(gate.penActive(), false);
    assert.deepEqual(gate.down(11, "pen"), { accept: true, cancelPointerId: 10 });
    assert.equal(gate.activePointerId(), 11);
    assert.equal(gate.penActive(), true);
    assert.deepEqual(gate.down(12, "touch"), { accept: false });
    assert.deepEqual(gate.down(13, "mouse"), { accept: false });
    assert.equal(gate.move(10), false);
    assert.equal(gate.up(10), false);
    assert.equal(gate.move(11), true);
    gate.reset();
    assert.equal(gate.activePointerId(), null);
    assert.equal(gate.penActive(), false);
    assert.equal(gate.move(11), false);

    assert.deepEqual(gate.down(20, "mouse"), { accept: true });
    assert.equal(gate.activePointerId(), 20);
    assert.equal(gate.penActive(), false);
    assert.equal(gate.move(21), false);
    assert.equal(gate.move(20), true);
    assert.equal(gate.up(21), false);
    assert.equal(gate.cancel(20), true);
    assert.equal(gate.activePointerId(), null);
    assert.equal(gate.move(20), false);
});

test("createSketchUnderlay applies defaults, optional fields and derived dimensions", () => {
    const created = createSketchUnderlay({
        storageKey: "image:ref", naturalWidth: 360, naturalHeight: 250,
        mimeType: "image/png", bytes: 2048, fileName: "ref.png",
    });
    assert.deepEqual(created, {
        storageKey: "image:ref", x: 26, y: 18, width: 330,
        naturalWidth: 360, naturalHeight: 250, opacity: 0.65, visible: true, locked: false,
        mimeType: "image/png", bytes: 2048, fileName: "ref.png",
    });
    const plain = createSketchUnderlay({ storageKey: "image:plain", naturalWidth: 100, naturalHeight: 50 });
    assert.deepEqual(plain, {
        storageKey: "image:plain", x: 26, y: 18, width: 330,
        naturalWidth: 100, naturalHeight: 50, opacity: 0.65, visible: true, locked: false,
    });
    assert.equal(createSketchUnderlay({ storageKey: "image:custom", naturalWidth: 1000, naturalHeight: 500, opacity: 0.4 }).opacity, 0.4);

    assert.ok(Math.abs(sketchUnderlayHeight(created) - 330 * 250 / 360) < 1e-9);
    assert.equal(Math.round(sketchUnderlayHeight(created) * 100) / 100, 229.17);
    assert.equal(sketchUnderlayScalePercent(created), 100);
    assert.equal(sketchUnderlayScalePercent({ ...created, width: 363 }), 110);
});

test("nudge, scale and fit transform the underlay within paper bounds and respect lock", () => {
    const paper = { width: 556, height: 312 };
    const u = createSketchUnderlay({ storageKey: "image:ref", naturalWidth: 360, naturalHeight: 250 });
    const snapshot = structuredClone(u);

    assert.deepEqual(nudgeSketchUnderlay(u, "left", paper), { ...u, x: 18 });
    assert.deepEqual(nudgeSketchUnderlay(u, "right", paper), { ...u, x: 34 });
    assert.deepEqual(nudgeSketchUnderlay(u, "up", paper), { ...u, y: 10 });
    assert.deepEqual(nudgeSketchUnderlay(u, "down", paper), { ...u, y: 26 });
    assert.deepEqual(nudgeSketchUnderlay({ ...u, x: 0, y: 0 }, "left", paper), { ...u, x: 0, y: 0 });
    assert.deepEqual(nudgeSketchUnderlay({ ...u, x: 0, y: 0 }, "up", paper), { ...u, x: 0, y: 0 });
    assert.equal(nudgeSketchUnderlay({ ...u, x: 222 }, "right", paper)?.x, 226);
    assert.equal(nudgeSketchUnderlay({ ...u, x: 226 }, "right", paper)?.x, 226);
    const nudgedDown = nudgeSketchUnderlay({ ...u, y: 80 }, "down", paper);
    assert.ok(nudgedDown);
    assert.equal(nudgedDown.x, u.x);
    assert.ok(Math.abs(nudgedDown.y - (312 - sketchUnderlayHeight(u))) < 1e-9);

    assert.equal(scaleSketchUnderlay(u, "up", paper)?.width, 363);
    assert.equal(scaleSketchUnderlay(u, "down", paper)?.width, 300);
    assert.equal(scaleSketchUnderlay({ ...u, width: 500 }, "up", paper)?.width, 520);
    assert.equal(scaleSketchUnderlay({ ...u, width: 150 }, "down", paper)?.width, 140);
    assert.equal(scaleSketchUnderlay({ ...u, width: 333 }, "up", paper)?.width, 366);

    const transformed = { ...u, x: 100, y: 60, width: 400, opacity: 0.3 };
    assert.deepEqual(fitSketchUnderlay(transformed, paper), { ...transformed, x: 26, y: 18, width: 330 });

    const locked = { ...u, x: 100, y: 50, width: 400, locked: true };
    const lockedSnapshot = structuredClone(locked);
    assert.deepEqual(nudgeSketchUnderlay(locked, "left", paper), locked);
    assert.deepEqual(scaleSketchUnderlay(locked, "up", paper), locked);
    assert.deepEqual(fitSketchUnderlay(locked, paper), locked);
    assert.deepEqual(locked, lockedSnapshot);
    assert.deepEqual(u, snapshot);
});

test("underlay opacity, visibility, lock and optional underlays behave without mutating inputs", () => {
    const u = createSketchUnderlay({ storageKey: "image:ref", naturalWidth: 360, naturalHeight: 250 });
    const snapshot = structuredClone(u);

    assert.equal(setSketchUnderlayOpacity(u, 65)?.opacity, 0.65);
    assert.equal(setSketchUnderlayOpacity(u, 130)?.opacity, 1);
    assert.equal(setSketchUnderlayOpacity(u, -10)?.opacity, 0);
    assert.equal(setSketchUnderlayOpacity(u, 33.4)?.opacity, 0.33);

    const hidden = toggleSketchUnderlayVisibility(u);
    assert.equal(hidden?.visible, false);
    assert.equal(u.visible, true);
    assert.equal(toggleSketchUnderlayVisibility(hidden)?.visible, true);
    const locked = toggleSketchUnderlayLock(u);
    assert.equal(locked?.locked, true);
    assert.equal(u.locked, false);
    assert.equal(toggleSketchUnderlayLock(locked)?.locked, false);

    assert.equal(clampSketchUnderlay(undefined), undefined);
    assert.equal(nudgeSketchUnderlay(undefined, "left"), undefined);
    assert.equal(scaleSketchUnderlay(undefined, "up"), undefined);
    assert.equal(fitSketchUnderlay(undefined), undefined);
    assert.equal(setSketchUnderlayOpacity(undefined, 50), undefined);
    assert.equal(toggleSketchUnderlayVisibility(undefined), undefined);
    assert.equal(toggleSketchUnderlayLock(undefined), undefined);

    const frozenUnderlay = Object.freeze({ ...u });
    const frozenPaper = Object.freeze({ width: 556, height: 312 });
    const frozenSnapshot = structuredClone(frozenUnderlay);
    clampSketchUnderlay(frozenUnderlay, frozenPaper);
    nudgeSketchUnderlay(frozenUnderlay, "left", frozenPaper);
    scaleSketchUnderlay(frozenUnderlay, "up", frozenPaper);
    fitSketchUnderlay(frozenUnderlay, frozenPaper);
    setSketchUnderlayOpacity(frozenUnderlay, 55);
    toggleSketchUnderlayVisibility(frozenUnderlay);
    toggleSketchUnderlayLock(frozenUnderlay);
    assert.deepEqual(frozenUnderlay, frozenSnapshot);
    assert.deepEqual(u, snapshot);
});

test("serializeSketchSvg renders paper, all element kinds, colors and deterministic output", () => {
    const sketch = sampleSketch();
    const svg = serializeSketchSvg(sketch);
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="556" height="312" viewBox="0 0 556 312">\n'));
    assert.ok(svg.includes('<rect width="556" height="312" fill="#fbfaf7"/>'));
    assert.match(svg, /^<path d="M [^"]+" fill="#292524"\/>$/m);
    assert.ok(svg.includes('<rect x="20" y="70" width="120" height="50" fill="none" stroke="#2563eb" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'));
    assert.ok(svg.includes('<ellipse cx="200" cy="95" rx="40" ry="25" fill="none" stroke="#8a8479" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'));
    assert.ok(svg.includes('<line x1="260" y1="70" x2="340" y2="120" fill="none" stroke="#fffdf8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>'));
    assert.match(svg, /^<path d="M 360 70 L 440 120 M [^"]+ L 440 120 M [^"]+ L 440 120" fill="none" stroke="#292524" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"\/>$/m);
    assert.match(svg, /<text x="40" y="200" fill="#2563eb" font-size="12\.5" font-weight="600" font-family="[^"]+">Hello sketch<\/text>/);
    assert.ok(svg.includes("#fffdf8"));
    assert.ok(svg.includes("#2563eb"));

    const withoutPaper = serializeSketchSvg(sketch, { includePaper: false });
    assert.ok(!withoutPaper.includes('fill="#fbfaf7"'));
    assert.ok(withoutPaper.includes('<rect x="20" y="70"'));
    assert.equal(serializeSketchSvg(sketch), svg);
});

test("serializeSketchSvg escapes text XML characters", () => {
    const svg = serializeSketchSvg({
        version: 1, paper: { width: 556, height: 312 },
        elements: [{ id: "text-1", kind: "text", color: "ink", size: "medium", x: 10, y: 20, text: `A & <b> "q" 's'` }],
    });
    assert.ok(svg.includes(">A &amp; &lt;b&gt; &quot;q&quot; &apos;s&apos;</text>"));
    assert.ok(!svg.includes("<b>"));
});

test("serializeSketchSvg embeds only a visible underlay with a data URL as a single image", () => {
    const dataUrl = "data:image/png;base64,AAAA";
    const withUnderlay = sampleSketch({ underlay: validUnderlay() });
    const svg = serializeSketchSvg(withUnderlay, { underlayDataUrl: dataUrl });
    assert.ok(svg.includes(`<image href="${dataUrl}" x="26" y="18" width="330" height="229.17" opacity="0.65" preserveAspectRatio="none"/>`));
    assert.equal(svg.split("<image ").length - 1, 1);
    assert.equal(svg.split('<rect width="556" height="312"').length - 1, 1);
    assert.ok(svg.indexOf('<rect width="556" height="312"') < svg.indexOf("<image "));
    assert.ok(svg.indexOf("<image ") < svg.indexOf("<path "));

    assert.ok(!serializeSketchSvg(sampleSketch({ underlay: validUnderlay({ visible: false }) }), { underlayDataUrl: dataUrl }).includes("<image"));
    assert.ok(!serializeSketchSvg(withUnderlay).includes("<image"));
    assert.ok(!serializeSketchSvg(sampleSketch(), { underlayDataUrl: dataUrl }).includes("<image"));
});

test("sketchPngDimensions scales by two and throws on export limits without clamping", () => {
    assert.equal(SKETCH_EXPORT_SCALE, 2);
    assert.deepEqual(sketchPngDimensions({ width: 556, height: 312 }), { width: 1112, height: 624 });
    assert.deepEqual(sketchPngDimensions({ width: 555, height: 311 }, 1.5), { width: 833, height: 467 });
    assert.throws(
        () => sketchPngDimensions({ width: 5000, height: 312 }),
        (error: unknown) => {
            assert.ok(error instanceof ImageExportError);
            assert.equal(error.code, "IMAGE_EXPORT_TOO_LARGE");
            assert.match(error.message, /10000x624/);
            return true;
        },
    );
    assert.throws(
        () => sketchPngDimensions({ width: 4000, height: 3000 }),
        (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_TOO_LARGE",
    );
});

test("sketchExportFileName uses sanitized titles, paper dimensions and export limits", () => {
    const sketch = sampleSketch();
    assert.equal(sketchExportFileName("My: sketch", sketch, "png"), "My_ sketch-1112x624.png");
    assert.equal(sketchExportFileName("My: sketch", sketch, "png"), exportFileName("My: sketch", 1112, 624, "png"));
    assert.equal(sketchExportFileName("My: sketch", sketch, "svg"), "My_ sketch-556x312.svg");
    assert.equal(sketchExportFileName("My: sketch", sketch, "svg"), exportFileName("My: sketch", 556, 312, "svg"));
    assert.equal(sketchExportFileName(undefined, sketch, "png"), "image-1112x624.png");
    assert.equal(sketchExportFileName(null, sketch, "svg"), "image-556x312.svg");
    assert.ok(sketchExportFileName("   ", sketch, "png").length > 0);
    assert.throws(
        () => sketchExportFileName("Too big", sampleSketch({ paper: { width: 5000, height: 312 } }), "png"),
        (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_TOO_LARGE",
    );
});

test("sketchExportErrorMessage returns known messages and hides unknown failures", () => {
    assert.equal(sketchExportErrorMessage(new Error("boom")), "boom");
    assert.equal(sketchExportErrorMessage(new Error("Reference image could not be loaded.")), "Reference image could not be loaded.");
    assert.equal(sketchExportErrorMessage(new Error("")), "Sketch export failed.");
    assert.equal(sketchExportErrorMessage(new Error("   ")), "Sketch export failed.");
    assert.equal(sketchExportErrorMessage("boom"), "Sketch export failed.");
    assert.equal(sketchExportErrorMessage(undefined), "Sketch export failed.");
    assert.ok(!sketchExportErrorMessage(new Error("boom")).includes("sketch.test"));
});

test("downloadSketchExport rejects oversized PNGs and aborted exports before browser work", async () => {
    await assert.rejects(
        downloadSketchExport(sampleSketch({ paper: { width: 5000, height: 312 } }), "Too big", "png"),
        (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_TOO_LARGE",
    );
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
        downloadSketchExport(sampleSketch(), "Aborted", "svg", controller.signal),
        (error: unknown) => (error as { name?: string } | undefined)?.name === "AbortError",
    );
});

test("SketchArtwork renders sketch elements, visible underlay images and element overrides", async (t) => {
    const componentUrl = new URL("../src/components/canvas/nodes/sketch-svg.tsx", import.meta.url);
    // Real-time polling is intentional: a parallel worker may still be creating this file, so there is no event to await.
    for (let attempt = 0; attempt < 45 && !existsSync(fileURLToPath(componentUrl)); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    if (!existsSync(fileURLToPath(componentUrl))) {
        console.warn("[sketch.test] SketchArtwork component test skipped: sketch-svg.tsx is not present.");
        t.skip("sketch-svg.tsx is not present");
        return;
    }

    const { SketchArtwork } = await import(componentUrl.href);
    const baseSketch = sampleSketch();
    const markup = renderToStaticMarkup(createElement(SketchArtwork, { sketch: baseSketch }));
    assert.match(markup, /<svg\b[^>]*\bdata-sketch-artwork\b/);
    assert.match(markup, /<path\b/);
    assert.match(markup, /<rect\b/);
    assert.match(markup, /<ellipse\b/);
    assert.match(markup, /<line\b/);
    assert.match(markup, /<text\b[^>]*>Hello sketch<\/text>/);
    assert.ok(markup.includes("#292524"));
    assert.ok(markup.includes("#fffdf8"));
    assert.ok(markup.includes("#2563eb"));
    assert.ok(!markup.includes("<image"));

    const href = "data:image/png;base64,AAAA";
    const visibleUnderlay = sampleSketch({ underlay: validUnderlay({ visible: true }) });
    const withImage = renderToStaticMarkup(createElement(SketchArtwork, { sketch: visibleUnderlay, underlayHref: href }));
    assert.match(withImage, /<image\b/);
    assert.ok(withImage.includes(`href="${href}"`));
    const hiddenUnderlay = sampleSketch({ underlay: validUnderlay({ visible: false }) });
    assert.ok(!renderToStaticMarkup(createElement(SketchArtwork, { sketch: hiddenUnderlay, underlayHref: href })).includes("<image"));
    assert.ok(!renderToStaticMarkup(createElement(SketchArtwork, { sketch: visibleUnderlay })).includes("<image"));
    assert.ok(!renderToStaticMarkup(createElement(SketchArtwork, { sketch: baseSketch, underlayHref: href })).includes("<image"));

    const overrideElements: SketchElement[] = [
        { id: "override-1", kind: "text", color: "ink", size: "medium", x: 12, y: 24, text: "Override only" },
    ];
    const overrideMarkup = renderToStaticMarkup(createElement(SketchArtwork, { sketch: baseSketch, elements: overrideElements }));
    assert.ok(overrideMarkup.includes("Override only"));
    assert.ok(!overrideMarkup.includes("Hello sketch"));
    assert.ok(!overrideMarkup.includes("<ellipse"));
});
