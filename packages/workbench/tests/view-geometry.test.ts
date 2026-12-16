import assert from "node:assert/strict";
import { test } from "node:test";
import { focusViewportForNode } from "../src/lib/canvas/canvas-node-geometry";
import { fitViewportForBounds, minimapWorldBounds, revealViewportForRect } from "../src/lib/canvas/view-geometry";

function assertClose(actual: number, expected: number, tolerance = 1e-9) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

test("fitViewportForBounds centers bounds in the usable height above the dock", () => {
    const size = { width: 1000, height: 800 };
    const bounds = { x: -1000, y: 500, width: 2000, height: 1000 };
    const withDock = fitViewportForBounds(bounds, size, { bottomInset: 80 });
    // k = min(0.6 * 1000 / 2000, 0.6 * 800 / 1000, 0.92 * 720 / 1000) = 0.3
    assertClose(withDock.k, 0.3);
    const top = withDock.y + bounds.y * withDock.k;
    const bottom = top + bounds.height * withDock.k;
    assertClose((top + bottom) / 2, (800 - 80) / 2);
    assert.ok(top >= 0 && bottom <= 800 - 80);
    const left = withDock.x + bounds.x * withDock.k;
    assertClose(left + (bounds.width * withDock.k) / 2, 500);

    const withoutDock = fitViewportForBounds(bounds, size);
    const centerWithoutDock = withoutDock.y + (bounds.y + bounds.height / 2) * withoutDock.k;
    assertClose(centerWithoutDock, 400);
});

test("fitViewportForBounds clamps zoom to 0.05..1", () => {
    const size = { width: 800, height: 600 };
    const huge = fitViewportForBounds({ x: 0, y: 0, width: 100000, height: 100000 }, size);
    assert.equal(huge.k, 0.05);
    const tiny = fitViewportForBounds({ x: 10, y: 20, width: 1, height: 1 }, size);
    assert.equal(tiny.k, 1);
});

test("fitViewportForBounds for a single node reproduces focusViewportForNode without overlays", () => {
    const size = { width: 1280, height: 720 };
    const node = { position: { x: 120, y: -40 }, width: 300, height: 200 };
    const fit = fitViewportForBounds({ x: node.position.x, y: node.position.y, width: node.width, height: node.height }, size);
    assert.deepEqual(fit, focusViewportForNode(node, size, {}));
});

test("revealViewportForRect returns null when the rectangle is already visible", () => {
    const viewport = { x: 0, y: 0, k: 1 };
    const size = { width: 800, height: 600 };
    const rect = { x: 100, y: 100, width: 200, height: 100 };
    assert.equal(revealViewportForRect(rect, viewport, size), null);
    const zoomed = revealViewportForRect(rect, { x: 40, y: -20, k: 1.5 }, size);
    assert.equal(zoomed, null);
});

test("revealViewportForRect minimally pans an off-screen rectangle into the usable area at the same zoom", () => {
    const viewport = { x: 0, y: 0, k: 2 };
    const size = { width: 800, height: 600 };
    const rect = { x: 450, y: 30, width: 50, height: 40 };
    // Screen rect before: left 900, top 60, right 1000, bottom 140.
    const next = revealViewportForRect(rect, viewport, size);
    assert.ok(next);
    assert.equal(next.k, viewport.k);
    assertClose(next.x, -200);
    assertClose(next.y, 0);
    assertClose(next.x + rect.x * next.k, 700);
    assertClose(next.x + (rect.x + rect.width) * next.k, 800);
});

test("revealViewportForRect keeps the rect inside the usable area with overlay and dock insets", () => {
    const viewport = { x: 0, y: 0, k: 1 };
    const size = { width: 800, height: 600 };
    const frame = { above: 40, below: 120, bottomInset: 80 };
    const rect = { x: 760, y: 400, width: 100, height: 120 };
    const next = revealViewportForRect(rect, viewport, size, frame);
    assert.ok(next);
    assert.equal(next.k, 1);
    const left = next.x + rect.x * next.k;
    const top = next.y + rect.y * next.k;
    const right = left + rect.width * next.k;
    const bottom = top + rect.height * next.k;
    assertClose(left, 800 - 100);
    assertClose(right, 800);
    assertClose(bottom, 600 - 80 - 120);
    assert.ok(top >= 40);
    assert.ok(bottom - top <= 600 - 80 - 120 - 40);
});

test("revealViewportForRect pans horizontally so an overlay wider than the node stays inside the usable area", () => {
    const viewport = { x: 0, y: 0, k: 1 };
    const size = { width: 1600, height: 900 };
    // 340px node at the right edge with a 600px panel centered below it: 130px overhang on both sides.
    const rightEdgeNode = { x: 1260, y: 100, width: 340, height: 240 };
    const rightFrame = { left: 130, right: 130, below: 400, bottomInset: 80 };
    assert.equal(revealViewportForRect(rightEdgeNode, viewport, size), null);
    const rightNext = revealViewportForRect(rightEdgeNode, viewport, size, rightFrame);
    assert.ok(rightNext);
    assert.equal(rightNext.k, viewport.k);
    assertClose(rightNext.x, -130);
    const panelLeft = rightNext.x + rightEdgeNode.x - rightFrame.left;
    const panelRight = rightNext.x + rightEdgeNode.x + rightEdgeNode.width + rightFrame.right;
    assertClose(panelLeft, 1000);
    assertClose(panelRight, 1600);

    // 220px node near the left edge with a 600px panel: 190px overhang on both sides.
    const leftEdgeNode = { x: 10, y: 100, width: 220, height: 120 };
    const leftFrame = { left: 190, right: 190 };
    const leftNext = revealViewportForRect(leftEdgeNode, viewport, size, leftFrame);
    assert.ok(leftNext);
    assert.equal(leftNext.k, viewport.k);
    assertClose(leftNext.x, 180);
    assertClose(leftNext.x + leftEdgeNode.x - leftFrame.left, 0);
    assertClose(leftNext.x + leftEdgeNode.x + leftEdgeNode.width + leftFrame.right, 600);
});

test("revealViewportForRect returns null when node and side overlays are already fully visible", () => {
    const viewport = { x: 0, y: 0, k: 1 };
    const size = { width: 1600, height: 900 };
    const rect = { x: 400, y: 100, width: 340, height: 240 };
    const frame = { left: 130, right: 130, below: 400, bottomInset: 80 };
    assert.equal(revealViewportForRect(rect, viewport, size, frame), null);
});

test("revealViewportForRect keeps the left and top edges of a node larger than the viewport visible", () => {
    const viewport = { x: 0, y: 0, k: 1 };
    const size = { width: 800, height: 600 };
    const rect = { x: 5000, y: 5000, width: 1200, height: 900 };
    const next = revealViewportForRect(rect, viewport, size);
    assert.ok(next);
    assert.equal(next.k, 1);
    assertClose(next.x + rect.x, 0);
    assertClose(next.y + rect.y, 0);

    const leftNext = revealViewportForRect({ x: -200, y: -150, width: 1200, height: 900 }, viewport, size);
    assert.ok(leftNext);
    assertClose(leftNext.x + -200, 0);
    assertClose(leftNext.y + -150, 0);
});

test("minimapWorldBounds unions nodes and the visible viewport without the old 500px padding", () => {
    const viewport = { x: 0, y: 0, k: 1 };
    const viewportSize = { width: 800, height: 600 };
    const nodes = [
        { position: { x: 5000, y: 4000 }, width: 100, height: 100 },
        { position: { x: -500, y: -300 }, width: 50, height: 50 },
    ];
    const bounds = minimapWorldBounds(nodes, viewport, viewportSize);
    assert.deepEqual(bounds, { x: -500, y: -300, w: 5600, h: 4400 });

    const tight = minimapWorldBounds([{ position: { x: 0, y: 0 }, width: 100, height: 100 }], { x: 0, y: 0, k: 1 }, { width: 100, height: 100 });
    assert.deepEqual(tight, { x: 0, y: 0, w: 100, h: 100 });
});

test("minimapWorldBounds falls back to the visible viewport rectangle on an empty canvas", () => {
    const bounds = minimapWorldBounds([], { x: -200, y: -100, k: 2 }, { width: 800, height: 600 });
    assert.deepEqual(bounds, { x: 100, y: 50, w: 400, h: 300 });
});
