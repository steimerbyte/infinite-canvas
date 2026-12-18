import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutTextLayer, textLayerShadowCanvasSettings } from "@infinite-canvas/shared/canvas/text-layer/layout";
import {
    defaultTextLayer,
    defaultTextLayerShadow,
    normalizeTextLayer,
    TEXT_LAYER_SHADOWS_MAX,
    textLayerMetadataSchema,
} from "@infinite-canvas/shared/canvas/text-layer/schema";

test("text layer defaults include a single disabled default shadow", () => {
    const layer = defaultTextLayer();
    assert.equal(layer.shadowEnabled, false);
    assert.deepEqual(layer.shadows, [defaultTextLayerShadow()]);
    const shadow = defaultTextLayerShadow();
    shadow.color = "#ffffff";
    assert.equal(defaultTextLayerShadow().color, "#000000");
});

test("legacy persisted text layer metadata still parses and normalizes to default shadows", () => {
    const legacy = {
        text: "Hello", x: 0.1, y: 0.2, fontSize: 0.08, fontId: "inter", fontWeight: 600, color: "#ffffff",
        opacity: 1, align: "left", lineHeight: 1.15, wrap: true, maxWidth: 0.84,
    };
    const parsed = textLayerMetadataSchema.safeParse(legacy);
    assert.equal(parsed.success, true);
    const normalized = normalizeTextLayer(parsed.data);
    assert.equal(normalized.shadowEnabled, false);
    assert.equal(normalized.shadows.length, 1);
    assert.deepEqual(normalized.shadows[0], defaultTextLayerShadow());
});

test("normalizeTextLayer tolerates invalid shadows and enforces 1-8 layers", () => {
    const many = Array.from({ length: 12 }, (_, index) => ({ color: "#A1B2C3", alpha: 0.5, offsetX: index, offsetY: -index, blur: index }));
    const normalized = normalizeTextLayer({ shadows: many, shadowEnabled: "yes" });
    assert.equal(normalized.shadowEnabled, false);
    assert.equal(normalized.shadows.length, TEXT_LAYER_SHADOWS_MAX);
    assert.deepEqual(normalized.shadows[0], { color: "#a1b2c3", alpha: 0.5, offsetX: 0, offsetY: 0, blur: 0 });

    const clamped = normalizeTextLayer({
        shadowEnabled: true,
        shadows: [{ color: "red", alpha: 4, offsetX: 9999, offsetY: -9999, blur: -3 }],
    });
    assert.equal(clamped.shadowEnabled, true);
    assert.deepEqual(clamped.shadows, [{ color: "#000000", alpha: 1, offsetX: 500, offsetY: -500, blur: 0 }]);

    assert.equal(normalizeTextLayer({ shadows: [] }).shadows.length, 1);
    assert.equal(normalizeTextLayer({ shadows: "nope" }).shadows.length, 1);
    assert.deepEqual(normalizeTextLayer({ shadows: [{ color: "#112233", alpha: 0.25, offsetX: 4, offsetY: 6, blur: 8 }] }).shadows, [
        { color: "#112233", alpha: 0.25, offsetX: 4, offsetY: 6, blur: 8 },
    ]);
});

test("shadows do not change text layout metrics", () => {
    const base = normalizeTextLayer({ text: "Hello\nWorld", wrap: true });
    const measure = (_font: string, text: string) => text.length * 10;
    const plain = layoutTextLayer(base, 800, 500, "600 40px Inter", measure);
    const shadowed = layoutTextLayer({ ...base, shadowEnabled: true, shadows: [{ color: "#00ff00", alpha: 0.8, offsetX: 12, offsetY: -8, blur: 6 }] }, 800, 500, "600 40px Inter", measure);
    assert.equal(shadowed.originX, plain.originX);
    assert.equal(shadowed.originY, plain.originY);
    assert.equal(shadowed.blockWidth, plain.blockWidth);
    assert.equal(shadowed.blockHeight, plain.blockHeight);
    assert.deepEqual(shadowed.lines, plain.lines);
    assert.equal(shadowed.shadowEnabled, true);
    assert.equal(shadowed.shadows.length, 1);
});

test("canvas shadow settings keep source-image pixel units at any scale", () => {
    const shadows = [{ color: "#ff0080", alpha: 0.5, offsetX: 2, offsetY: -3, blur: 4 }];
    assert.deepEqual(textLayerShadowCanvasSettings(shadows, 1), [{ color: "rgba(255, 0, 128, 0.5)", offsetX: 2, offsetY: -3, blur: 4 }]);
    assert.deepEqual(textLayerShadowCanvasSettings(shadows, 0.5), [{ color: "rgba(255, 0, 128, 0.5)", offsetX: 1, offsetY: -1.5, blur: 2 }]);
    assert.deepEqual(textLayerShadowCanvasSettings([{ ...shadows[0], color: "#00ff00" }], 2), [{ color: "rgba(0, 255, 0, 0.5)", offsetX: 4, offsetY: -6, blur: 8 }]);
});
