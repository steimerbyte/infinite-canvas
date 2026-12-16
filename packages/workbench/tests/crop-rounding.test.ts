import assert from "node:assert/strict";
import { test } from "node:test";
import { cropPixelRect, resolveUpscaleFactorSize } from "../src/lib/canvas/canvas-image-data";

test("cropPixelRect matches canvas crop dimensions for fractional crops", () => {
    const image = { width: 800, height: 1200 };
    const crop = { x: 0.12, y: 0.12, width: 0.5003, height: 0.5 };
    const rect = cropPixelRect(crop, image);
    assert.equal(Math.round(crop.width * image.width), 400);
    assert.deepEqual(rect, { x: 96, y: 144, width: 401, height: 600 });

    const large = cropPixelRect({ x: 0.1337, y: 0.2111, width: 0.3337, height: 0.1231 }, { width: 3000, height: 2000 });
    assert.deepEqual(large, { x: Math.floor(0.1337 * 3000), y: Math.floor(0.2111 * 2000), width: Math.ceil(0.3337 * 3000), height: Math.ceil(0.1231 * 2000) });
    assert.equal(large.width, 1002);

    assert.deepEqual(cropPixelRect({ x: 0, y: 0, width: 0, height: 0 }, image), { x: 0, y: 0, width: 1, height: 1 });
});

test("resolveUpscaleFactorSize returns exact 2x and 4x dimensions", () => {
    assert.deepEqual(resolveUpscaleFactorSize(401, 600, 2), { width: 802, height: 1200 });
    assert.deepEqual(resolveUpscaleFactorSize(401, 600, 4), { width: 1604, height: 2400 });
    assert.deepEqual(resolveUpscaleFactorSize(3000, 2000, 2), { width: 6000, height: 4000 });
    assert.deepEqual(resolveUpscaleFactorSize(3000, 2000, 4), { width: 12000, height: 8000 });
});
