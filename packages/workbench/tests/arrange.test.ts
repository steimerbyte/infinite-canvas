import assert from "node:assert/strict";
import { test } from "node:test";
import { alignSelection, distributeSelection } from "@infinite-canvas/shared/canvas/ops/arrange";
import { CanvasNodeType, type CanvasNodeData, type Position } from "@infinite-canvas/shared/canvas/schema/canvas";

function node(id: string, x: number, y: number, width: number, height: number, type: CanvasNodeType = CanvasNodeType.Image): CanvasNodeData {
    return { id, type, title: id, position: { x, y }, width, height };
}

function applyPositions(nodes: CanvasNodeData[], positions: Map<string, Position>) {
    return nodes.map((item) => ({ ...item, position: positions.get(item.id) ?? item.position }));
}

function xGaps(nodes: CanvasNodeData[]) {
    const sorted = [...nodes].sort((a, b) => a.position.x - b.position.x);
    return sorted.slice(1).map((item, index) => item.position.x - (sorted[index].position.x + sorted[index].width));
}

function yGaps(nodes: CanvasNodeData[]) {
    const sorted = [...nodes].sort((a, b) => a.position.y - b.position.y);
    return sorted.slice(1).map((item, index) => item.position.y - (sorted[index].position.y + sorted[index].height));
}

function assertClose(actual: number, expected: number, tolerance = 0.01) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

test("alignSelection aligns left, centerX and right against the selection bounds without mutating input", () => {
    const nodes = [node("a", 100, 20, 80, 40), node("b", 10, 90, 120, 60), node("c", 55, 150, 40, 100)];
    const snapshot = structuredClone(nodes);
    const ids = ["a", "b", "c"];

    const left = alignSelection(nodes, ids, "left");
    assert.deepEqual([...left.keys()].sort(), ["a", "c"]);
    const alignedLeft = applyPositions(nodes, left);
    assert.ok(alignedLeft.every((item) => item.position.x === 10));
    assert.deepEqual(alignedLeft.map((item) => item.position.y), [20, 90, 150]);

    const centerX = alignSelection(nodes, ids, "centerX");
    const alignedCenter = applyPositions(nodes, centerX);
    // bounds: left = 10, right = max(180, 130, 95) = 180 -> center = 95
    for (const item of alignedCenter) assertClose(item.position.x + item.width / 2, 95, 1e-6);
    assert.ok(alignedCenter.every((item, index) => item.position.y === nodes[index].position.y));

    const right = alignSelection(nodes, ids, "right");
    const alignedRight = applyPositions(nodes, right);
    assert.ok(alignedRight.every((item) => item.position.x + item.width === 180));
    assert.deepEqual(alignedRight.map((item) => item.position.y), [20, 90, 150]);

    assert.deepEqual(nodes, snapshot);
});

test("alignSelection aligns top, centerY and bottom against the selection bounds", () => {
    const nodes = [node("a", 0, 40, 80, 40), node("b", 200, 10, 100, 90), node("c", 400, 120, 60, 50)];
    const ids = ["a", "b", "c"];
    const snapshot = structuredClone(nodes);

    const top = alignSelection(nodes, ids, "top");
    const alignedTop = applyPositions(nodes, top);
    assert.ok(alignedTop.every((item) => item.position.y === 10));
    assert.deepEqual(alignedTop.map((item) => item.position.x), [0, 200, 400]);

    const centerY = alignSelection(nodes, ids, "centerY");
    const alignedCenter = applyPositions(nodes, centerY);
    // bounds: top = 10, bottom = max(80, 100, 170) = 170 -> center = 90
    for (const item of alignedCenter) assertClose(item.position.y + item.height / 2, 90, 1e-6);

    const bottom = alignSelection(nodes, ids, "bottom");
    const alignedBottom = applyPositions(nodes, bottom);
    assert.ok(alignedBottom.every((item) => item.position.y + item.height === 170));

    assert.deepEqual(nodes, snapshot);
});

test("alignSelection is a no-op for fewer than two nodes, unknown ids and already aligned nodes", () => {
    const nodes = [node("a", 0, 0, 100, 50), node("b", 200, 80, 100, 50)];
    assert.equal(alignSelection(nodes, [], "left").size, 0);
    assert.equal(alignSelection(nodes, ["a"], "left").size, 0);
    assert.equal(alignSelection(nodes, ["missing", "a"], "left").size, 0);
    assert.equal(alignSelection(nodes, ["a", "b"], "top").size, 1);
    const aligned = applyPositions(nodes, alignSelection(nodes, ["a", "b"], "left"));
    assert.equal(alignSelection(aligned, ["a", "b"], "left").size, 0);
    assert.equal(alignSelection(aligned, ["x", "y"], "centerX").size, 0);
});

test("distributeSelection equalizes horizontal gaps and keeps the outer nodes and y positions fixed", () => {
    const nodes = [node("a", 0, 15, 40, 30), node("b", 70, 45, 80, 30), node("c", 260, 75, 20, 30), node("d", 360, 100, 60, 30)];
    const ids = ["d", "b", "a", "c"];
    const snapshot = structuredClone(nodes);

    const positions = distributeSelection(nodes, ids, "horizontal");
    const distributed = applyPositions(nodes, positions);
    const gaps = xGaps(distributed);
    assert.equal(gaps.length, 3);
    for (const gap of gaps) assertClose(gap, gaps[0]);
    // first/last fixed: a (x=0) and d (x=360). span = 420, occupied = 200, gap = 220 / 3
    assertClose(gaps[0], 220 / 3);
    assert.equal(distributed[0].position.x, 0);
    assert.equal(distributed[3].position.x, 360);
    assert.deepEqual(distributed.map((item) => item.position.y), [15, 45, 75, 100]);
    assert.equal(positions.has("a"), false);
    assert.equal(positions.has("d"), false);
    assert.deepEqual(nodes, snapshot);
});

test("distributeSelection equalizes vertical gaps", () => {
    const nodes = [node("a", 10, 0, 60, 30), node("b", 120, 70, 60, 50), node("c", 230, 300, 60, 20)];
    const snapshot = structuredClone(nodes);
    const distributed = applyPositions(nodes, distributeSelection(nodes, ["a", "b", "c"], "vertical"));
    const gaps = yGaps(distributed);
    assert.equal(gaps.length, 2);
    assertClose(gaps[0], gaps[1]);
    // bounds: top = 0, bottom = 320, occupied = 100, gap = 110
    assertClose(gaps[0], 110);
    assert.deepEqual(distributed.map((item) => item.position.x), [10, 120, 230]);
    assert.deepEqual(nodes, snapshot);
});

test("distributeSelection requires at least three non-group nodes", () => {
    const nodes = [node("a", 0, 0, 100, 50), node("b", 300, 0, 100, 50), node("c", 600, 0, 100, 50)];
    assert.equal(distributeSelection(nodes, [], "horizontal").size, 0);
    assert.equal(distributeSelection(nodes, ["a", "b"], "horizontal").size, 0);
    assert.equal(distributeSelection(nodes, ["a", "missing", "b"], "vertical").size, 0);
    const even = applyPositions(nodes, distributeSelection(nodes, ["a", "b", "c"], "horizontal"));
    assert.equal(distributeSelection(even, ["a", "b", "c"], "horizontal").size, 0);
});

test("group nodes are skipped and never moved in mixed selections", () => {
    const group = node("g", 50, 50, 400, 300, CanvasNodeType.Group);
    const nodes = [group, node("a", 120, 80, 60, 40), node("b", 220, 120, 80, 60), node("c", 360, 200, 50, 50)];
    const ids = ["g", "a", "b", "c"];
    const snapshot = structuredClone(nodes);

    const left = alignSelection(nodes, ids, "left");
    assert.equal(left.has("g"), false);
    const aligned = applyPositions(nodes, left);
    // bounds come only from non-group nodes: left = 120
    assert.deepEqual(aligned.map((item) => item.position.x), [50, 120, 120, 120]);
    assert.equal(aligned[0].position.x, 50);

    const positions = distributeSelection(nodes, ids, "horizontal");
    assert.equal(positions.has("g"), false);
    const distributed = applyPositions(nodes, positions);
    assert.equal(distributed[0].position.x, 50);
    const gaps = xGaps(distributed.slice(1));
    assert.equal(gaps.length, 2);
    assertClose(gaps[0], gaps[1]);
    assert.deepEqual(nodes, snapshot);
});

test("selection of a group and only two regular nodes is a no-op for align and distribute", () => {
    const nodes = [node("g", 0, 0, 500, 400, CanvasNodeType.Group), node("a", 20, 30, 60, 40), node("b", 200, 100, 80, 60)];
    const ids = ["g", "a", "b"];
    assert.equal(distributeSelection(nodes, ids, "horizontal").size, 0);
    assert.equal(distributeSelection(nodes, ids, "vertical").size, 0);
    const aligned = alignSelection(nodes, ids, "left");
    assert.deepEqual([...aligned.keys()], ["b"]);
    assert.equal(aligned.has("g"), false);
});
