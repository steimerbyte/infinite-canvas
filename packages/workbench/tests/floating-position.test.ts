import assert from "node:assert/strict";
import { test } from "node:test";
import { clampFloatingPosition, flipFloatingY, floatingBounds, FLOATING_VIEWPORT_MARGIN } from "../src/lib/canvas/floating-position";

const bounds = { left: 0, top: 0, width: 1000, height: 800 };
const size = { width: 200, height: 48 };

test("shared viewport margin matches the context menu margin", () => {
    assert.equal(FLOATING_VIEWPORT_MARGIN, 8);
});

test("clampFloatingPosition clamps at the left and right edges", () => {
    assert.deepEqual(clampFloatingPosition({ left: -50, top: 100 }, size, bounds), { left: 8, top: 100 });
    assert.deepEqual(clampFloatingPosition({ left: 950, top: 100 }, size, bounds), { left: 792, top: 100 });
});

test("clampFloatingPosition clamps at the top and bottom edges", () => {
    assert.deepEqual(clampFloatingPosition({ left: 300, top: -20 }, size, bounds), { left: 300, top: 8 });
    assert.deepEqual(clampFloatingPosition({ left: 300, top: 780 }, size, bounds), { left: 300, top: 744 });
});

test("clampFloatingPosition pins oversized boxes to the top-left margin in a small viewport", () => {
    const small = { left: 0, top: 0, width: 120, height: 60 };
    assert.deepEqual(clampFloatingPosition({ left: 100, top: 50 }, { width: 240, height: 90 }, small), { left: 8, top: 8 });
    assert.deepEqual(clampFloatingPosition({ left: -100, top: -50 }, { width: 240, height: 90 }, small), { left: 8, top: 8 });
});

test("flipFloatingY keeps the above position unless it crosses the top margin", () => {
    assert.equal(flipFloatingY(20, 200), 20);
    assert.equal(flipFloatingY(8, 200), 8);
    assert.equal(flipFloatingY(7, 200), 200);
    assert.equal(flipFloatingY(-40, 200), 200);
    assert.equal(flipFloatingY(70, 300, 72), 300);
});

test("floatingBounds applies chrome insets and shrinks to zero instead of going negative", () => {
    assert.deepEqual(floatingBounds({ width: 1000, height: 800 }), { left: 0, top: 0, width: 1000, height: 800 });
    const inset = floatingBounds({ width: 1000, height: 800 }, { left: 20, right: 40, top: 64, bottom: 80 });
    assert.deepEqual(inset, { left: 20, top: 64, width: 940, height: 656 });
    assert.deepEqual(clampFloatingPosition({ left: 0, top: 0 }, size, inset), { left: 28, top: 72 });
    assert.deepEqual(clampFloatingPosition({ left: 999, top: 999 }, size, inset), { left: 752, top: 664 });
    assert.deepEqual(floatingBounds({ width: 100, height: 100 }, { top: 80, bottom: 80 }), { left: 0, top: 80, width: 100, height: 0 });
});
