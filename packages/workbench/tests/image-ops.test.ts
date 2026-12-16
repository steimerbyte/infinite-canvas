import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLutToRgba, parseCubeLut, type Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";
import { applyImageOpToPixelRef, applyPointOpsToRgba, IMAGE_LUMA_WEIGHTS, IMAGE_SEPIA_MATRIX, type RgbPixelRef } from "@infinite-canvas/shared/canvas/image-ops/color";
import {
    IMAGE_ADJUST_DEFAULTS, IMAGE_ADJUST_KINDS, IMAGE_ADJUST_RANGES, imageAdjustOpsFromParams, normalizeImageOps, segmentImageOps, type ImageAdjustParams,
} from "@infinite-canvas/shared/canvas/image-ops/params";
import { normalizeProcessingOps, processingMetadataFromOps } from "@infinite-canvas/shared/canvas/image-ops/normalize";
import { processingOpsSignature } from "@infinite-canvas/shared/canvas/image-ops/signature";
import {
    composeImageTransform, displayTransformStyle, isIdentityImageTransform, mapPoint, normalizeImageTransform, transformCropRect, transformDimensions, transformPixelData,
} from "@infinite-canvas/shared/canvas/image-ops/transform";
import {
    assertExportDimensions, exportFileName, exportFormatFromMimeType, IMAGE_EXPORT_DEFAULT_BACKGROUND, IMAGE_EXPORT_DEFAULT_QUALITY,
    IMAGE_EXPORT_MAX_EDGE, IMAGE_EXPORT_MAX_PIXELS, ImageExportError, normalizeExportSpec, resolveExportDimensions,
} from "@infinite-canvas/shared/canvas/image-ops/export-spec";
import { canvasLutReferenceSchema, CanvasNodeType, nodeMetadataSchema, type CanvasDocument, type CanvasLutReference, type ImageOp } from "@infinite-canvas/shared/canvas/schema/canvas";
import { canvasLutReferenceSchema as lutReferenceSchemaFromTypes } from "@infinite-canvas/shared/canvas/image-ops/types";
import { mapCanvasResources } from "@infinite-canvas/shared/canvas/ops/archive-resources";
import { archiveResourceId, archiveResources } from "@infinite-canvas/shared/work-archive";

const identityRows = ["0e0 0e0 0e0", "1e0 0e0 0e0", "0e0 1e0 0e0", "1e0 1e0 0e0", "0e0 0e0 1e0", "1e0 0e0 1e0", "0e0 1e0 1e0", "1e0 1e0 1e0"];
const identityLutText = `LUT_3D_SIZE 2\n${identityRows.join("\n")}\n`;
const identityLut: Lut3D = parseCubeLut(identityLutText);
const fileLut = { kind: "file" as const, key: "lut:abc123", name: "look.cube", size: 17 };
const identityTransform = { rotate: 0 as const, flipH: false, flipV: false };

function assertClose(actual: number, expected: number, tolerance = 1e-9) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

function pixelRef(r = 0, g = 0, b = 0): RgbPixelRef {
    return { r, g, b };
}

test("adjust ops match documented formulas, clamp and preserve alpha", () => {
    let p = pixelRef(0.2, 0.5, 0.9);
    applyImageOpToPixelRef(p, { kind: "brightness", value: 0.25 });
    assertClose(p.r, 0.45); assertClose(p.g, 0.75); assertClose(p.b, 1);
    p = pixelRef(0.1, 0.5, 0.9);
    applyImageOpToPixelRef(p, { kind: "brightness", value: -1 });
    assertClose(p.r, 0); assertClose(p.g, 0); assertClose(p.b, 0);

    p = pixelRef(0.2, 0.5, 0.9);
    applyImageOpToPixelRef(p, { kind: "contrast", value: 0.5 });
    assertClose(p.r, 0.05); assertClose(p.g, 0.5); assertClose(p.b, 1);
    p = pixelRef(0.2, 0.5, 0.9);
    applyImageOpToPixelRef(p, { kind: "contrast", value: -1 });
    assertClose(p.r, 0.5); assertClose(p.g, 0.5); assertClose(p.b, 0.5);

    p = pixelRef(0.2, 0.5, 0.8);
    applyImageOpToPixelRef(p, { kind: "temperature", value: 0.5 });
    assertClose(p.r, 0.225); assertClose(p.g, 0.5); assertClose(p.b, 0.7);
    p = pixelRef(1, 1, 1);
    applyImageOpToPixelRef(p, { kind: "temperature", value: 1 });
    assertClose(p.r, 1); assertClose(p.g, 1); assertClose(p.b, 0.75);

    p = pixelRef(0.8, 0.8, 0.8);
    applyImageOpToPixelRef(p, { kind: "tint", value: 1 });
    assertClose(p.r, 0.9); assertClose(p.g, 0.6); assertClose(p.b, 0.9);
    p = pixelRef(0.8, 0.8, 0.8);
    applyImageOpToPixelRef(p, { kind: "tint", value: -1 });
    assertClose(p.r, 0.7); assertClose(p.g, 1); assertClose(p.b, 0.7);

    const luma = IMAGE_LUMA_WEIGHTS[0] * 0.8 + IMAGE_LUMA_WEIGHTS[1] * 0.2 + IMAGE_LUMA_WEIGHTS[2] * 0.2;
    p = pixelRef(0.8, 0.2, 0.2);
    applyImageOpToPixelRef(p, { kind: "saturation", value: 0.5 });
    assertClose(p.r, 1); assertClose(p.g, luma + (0.2 - luma) * 1.5); assertClose(p.b, p.g);
    p = pixelRef(0.8, 0.2, 0.2);
    applyImageOpToPixelRef(p, { kind: "saturation", value: -1 });
    assertClose(p.r, luma); assertClose(p.g, luma); assertClose(p.b, luma);

    p = pixelRef(0.8, 0.2, 0.2);
    applyImageOpToPixelRef(p, { kind: "grayscale", value: 0.5 });
    assertClose(p.r, 0.8 * 0.5 + luma * 0.5); assertClose(p.g, 0.2 * 0.5 + luma * 0.5);
    p = pixelRef(0.8, 0.2, 0.2);
    applyImageOpToPixelRef(p, { kind: "grayscale", value: 1 });
    assert.equal(p.r, p.g); assert.equal(p.g, p.b); assertClose(p.r, luma);

    const sepia = (channel: number) => IMAGE_SEPIA_MATRIX[channel][0] * 0.5 + IMAGE_SEPIA_MATRIX[channel][1] * 0.5 + IMAGE_SEPIA_MATRIX[channel][2] * 0.5;
    p = pixelRef(0.5, 0.5, 0.5);
    applyImageOpToPixelRef(p, { kind: "sepia", value: 1 });
    assertClose(p.r, Math.min(1, sepia(0))); assertClose(p.g, Math.min(1, sepia(1))); assertClose(p.b, Math.min(1, sepia(2)));
    p = pixelRef(0.5, 0.5, 0.5);
    applyImageOpToPixelRef(p, { kind: "sepia", value: 0.5 });
    assertClose(p.r, 0.5 * 0.5 + Math.min(1, sepia(0)) * 0.5);

    p = pixelRef(0.8, 0.6, 0.4);
    applyImageOpToPixelRef(p, { kind: "vignette", value: 1 }, { uv: { u: 0.5, v: 0.5 } });
    assertClose(p.r, 0.8); assertClose(p.g, 0.6); assertClose(p.b, 0.4);
    p = pixelRef(0.8, 0.6, 0.4);
    applyImageOpToPixelRef(p, { kind: "vignette", value: 1 }, { uv: { u: 0.25, v: 0.25 } });
    assertClose(p.r, 0.8 * 0.75); assertClose(p.g, 0.6 * 0.75); assertClose(p.b, 0.4 * 0.75);

    // LUT op uses resolved LUT data and mixes like sampleLut/applyLutToRgba.
    p = pixelRef(0.4, 0.6, 0.8);
    applyImageOpToPixelRef(p, { kind: "lut", lut: fileLut, mix: 0.5 }, { lut: identityLut });
    assertClose(p.r, 0.4); assertClose(p.g, 0.6); assertClose(p.b, 0.8);
    assert.throws(() => applyImageOpToPixelRef(pixelRef(0.1, 0.2, 0.3), { kind: "lut", lut: fileLut, mix: 1 }), RangeError);

    // Byte reference keeps alpha and equalizes grayscale channels.
    const bytes = new Uint8ClampedArray([200, 100, 50, 77]);
    applyPointOpsToRgba(bytes, [{ kind: "grayscale", value: 1 }]);
    assert.equal(bytes[0], bytes[1]);
    assert.equal(bytes[1], bytes[2]);
    assert.equal(bytes[3], 77);

    // Vignette requires dimensions; pixel centers are (x + 0.5) / width.
    const vignetteBytes = new Uint8ClampedArray([255, 255, 255, 128, 255, 255, 255, 64]);
    applyPointOpsToRgba(vignetteBytes, [{ kind: "vignette", value: 0.5 }], { width: 1, height: 2 });
    assert.equal(vignetteBytes[0], Math.round(255 * (1 - 0.5 * clamp01((((0.5 - 0.5) * 2) ** 2 + ((0.25 - 0.5) * 2) ** 2) / 2))));
    assert.equal(vignetteBytes[3], 128);
    assert.equal(vignetteBytes[7], 64);
    assert.equal(vignetteBytes[4], vignetteBytes[0]);
    assert.throws(() => applyPointOpsToRgba(new Uint8ClampedArray(4), [{ kind: "vignette", value: 0.5 }]), RangeError);
    assert.throws(() => applyPointOpsToRgba(new Uint8ClampedArray(4), [{ kind: "lut", lut: fileLut, mix: 1 }]), RangeError);
});

function clamp01(value: number) {
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

test("defaults and identity are byte-identical; ops compose in canonical segments around LUTs", () => {
    const source = new Uint8ClampedArray(256 * 4);
    for (let value = 0; value < 256; value++) source.set([value, 255 - value, (value * 37) & 255, (value * 11) & 255], value * 4);
    const baseline = source.slice();
    applyPointOpsToRgba(source, []);
    assert.deepEqual(Array.from(source), Array.from(baseline));
    applyPointOpsToRgba(source, imageAdjustOpsFromParams(IMAGE_ADJUST_DEFAULTS));
    assert.deepEqual(Array.from(source), Array.from(baseline));
    applyPointOpsToRgba(source, IMAGE_ADJUST_KINDS.map((kind) => ({ kind, value: 0 })) as ImageOp[]);
    assert.deepEqual(Array.from(source), Array.from(baseline));

    const a = new Uint8ClampedArray([200, 100, 50, 255]);
    const b = a.slice();
    applyPointOpsToRgba(a, [{ kind: "saturation", value: 0.4 }, { kind: "brightness", value: 0.1 }]);
    applyPointOpsToRgba(b, [{ kind: "brightness", value: 0.1 }, { kind: "saturation", value: 0.4 }]);
    assert.deepEqual(Array.from(a), Array.from(b));
    assert.deepEqual(
        segmentImageOps([{ kind: "saturation", value: 0.4 }, { kind: "brightness", value: 0.1 }, { kind: "lut", lut: fileLut, mix: 1 }, { kind: "tint", value: 0.2 }, { kind: "contrast", value: 0.2 }]).map((segment) => segment.kind === "lut" ? "lut" : segment.ops.map((op) => op.kind)),
        [["brightness", "saturation"], "lut", ["contrast", "tint"]],
    );

    const withOps = new Uint8ClampedArray([200, 100, 50, 255]);
    const withLut = withOps.slice();
    const resolveLut = (reference: CanvasLutReference) => reference.key === fileLut.key ? identityLut : undefined;
    applyPointOpsToRgba(withOps, [{ kind: "brightness", value: 0.1 }, { kind: "lut", lut: fileLut, mix: 1 }, { kind: "contrast", value: 0.2 }], { resolveLut });
    applyPointOpsToRgba(withLut, [{ kind: "brightness", value: 0.1 }]);
    applyLutToRgba(withLut, identityLut, 1);
    applyPointOpsToRgba(withLut, [{ kind: "contrast", value: 0.2 }]);
    assert.deepEqual(Array.from(withOps), Array.from(withLut));
});

test("normalization clamps/drops defaults, reads legacy/imageOps metadata and mirrors single LUT stacks", () => {
    assert.equal(IMAGE_ADJUST_RANGES.brightness.min, -1);
    assert.equal(IMAGE_ADJUST_RANGES.brightness.max, 1);
    assert.equal(IMAGE_ADJUST_RANGES.grayscale.min, 0);
    assert.equal(IMAGE_ADJUST_RANGES.vignette.max, 1);
    assert.deepEqual(IMAGE_ADJUST_KINDS, ["brightness", "contrast", "temperature", "tint", "saturation", "grayscale", "sepia", "vignette"]);
    for (const kind of IMAGE_ADJUST_KINDS) assert.equal(IMAGE_ADJUST_DEFAULTS[kind as keyof ImageAdjustParams], 0);

    assert.deepEqual(normalizeImageOps([
        { kind: "saturation", value: -0.25 },
        { kind: "brightness", value: 5 },
        { kind: "contrast", value: Number.NaN },
        { kind: "grayscale", value: 0 },
        { kind: "lut", lut: fileLut, mix: 2 },
    ]), [
        { kind: "brightness", value: 1 },
        { kind: "saturation", value: -0.25 },
        { kind: "lut", lut: fileLut, mix: 1 },
    ]);

    assert.deepEqual(normalizeProcessingOps({ lut: fileLut, lutMix: 0.5 }), [{ kind: "lut", lut: fileLut, mix: 0.5 }]);
    assert.deepEqual(normalizeProcessingOps({ lut: fileLut }), [{ kind: "lut", lut: fileLut, mix: 1 }]);
    assert.deepEqual(normalizeProcessingOps({ imageOps: [], lut: fileLut, lutMix: 1 }), []);
    assert.deepEqual(normalizeProcessingOps(undefined), []);

    const single = processingMetadataFromOps([{ kind: "brightness", value: 0 }, { kind: "lut", lut: fileLut, mix: 0.4 }]);
    assert.deepEqual(single.imageOps, [{ kind: "lut", lut: fileLut, mix: 0.4 }]);
    assert.deepEqual(single.lut, fileLut);
    assert.equal(single.lutMix, 0.4);
    assert.notEqual(single.lut, single.imageOps[0].kind === "lut" ? single.imageOps[0].lut : undefined);

    const mixed = processingMetadataFromOps([{ kind: "brightness", value: 0.2 }, { kind: "lut", lut: fileLut, mix: 1 }]);
    assert.equal(mixed.imageOps?.length, 2);
    assert.equal(mixed.lut, undefined);
    assert.equal(mixed.lutMix, undefined);
    const empty = processingMetadataFromOps([]);
    assert.deepEqual(empty.imageOps, []);
    assert.equal(empty.lut, undefined);
    assert.equal(empty.lutMix, undefined);
});

test("processingOpsSignature is byte-identical to the legacy LUT-only format", () => {
    const legacyMetadata = { lut: fileLut, lutMix: 0.5 };
    const legacy = JSON.stringify(["source-1", "image:abc", "https://example.test/a.png", "file", "", "lut:abc123", 0.5]);
    assert.equal(
        processingOpsSignature({ sourceNodeId: "source-1", storageKey: "image:abc", url: "https://example.test/a.png", ops: normalizeProcessingOps(legacyMetadata) }),
        legacy,
    );
    assert.equal(
        processingOpsSignature({ sourceNodeId: "source-1", storageKey: "image:abc", url: "https://example.test/a.png", sourceTransform: identityTransform, ops: normalizeProcessingOps(legacyMetadata) }),
        legacy,
    );
    assert.equal(
        processingOpsSignature({ sourceNodeId: "source-1", storageKey: "image:abc", url: "https://example.test/a.png", ops: [{ kind: "lut", lut: fileLut, mix: 0.5 }] }),
        legacy,
    );

    const preset = { kind: "preset" as const, preset: "warm", name: "Warm" };
    assert.equal(
        processingOpsSignature({ sourceNodeId: "n", ops: normalizeProcessingOps({ lut: preset }) }),
        JSON.stringify(["n", "", "", "preset", "warm", "", 1]),
    );
    assert.notEqual(
        processingOpsSignature({ sourceNodeId: "source-1", storageKey: "image:abc", url: "https://example.test/a.png", sourceTransform: { rotate: 90, flipH: false, flipV: false }, ops: [{ kind: "lut", lut: fileLut, mix: 0.5 }] }),
        legacy,
    );
    assert.notEqual(
        processingOpsSignature({ sourceNodeId: "source-1", storageKey: "image:abc", url: "https://example.test/a.png", ops: [{ kind: "brightness", value: 0.2 }] }),
        legacy,
    );
    assert.notEqual(
        processingOpsSignature({ sourceNodeId: "other", storageKey: "image:abc", url: "https://example.test/a.png", ops: [{ kind: "lut", lut: fileLut, mix: 0.5 }] }),
        legacy,
    );
    // Canonicalization makes op order irrelevant for the signature.
    assert.equal(
        processingOpsSignature({ sourceNodeId: "s", ops: [{ kind: "brightness", value: 0.2 }, { kind: "saturation", value: 0.1 }] }),
        processingOpsSignature({ sourceNodeId: "s", ops: [{ kind: "saturation", value: 0.1 }, { kind: "brightness", value: 0.2 }] }),
    );
});

test("image transform composition, geometry, CSS style and pixel permutation", () => {
    assert.equal(isIdentityImageTransform(undefined), true);
    assert.equal(isIdentityImageTransform({ rotate: 0, flipH: false, flipV: false }), true);
    assert.deepEqual(normalizeImageTransform({ rotate: 0, flipH: false, flipV: true }), { rotate: 180, flipH: true, flipV: false });
    assert.equal(isIdentityImageTransform({ rotate: 180, flipH: true, flipV: true }), true);

    let rotate = identityTransform;
    const cw = { rotate: 90 as const, flipH: false, flipV: false };
    const ccw = { rotate: 270 as const, flipH: false, flipV: false };
    for (let i = 0; i < 4; i++) rotate = composeImageTransform(rotate, cw);
    assert.deepEqual(rotate, identityTransform);
    assert.deepEqual(composeImageTransform(cw, ccw), identityTransform);
    assert.deepEqual(composeImageTransform(ccw, cw), identityTransform);
    const flipH = { rotate: 0 as const, flipH: true, flipV: false };
    const flipV = { rotate: 0 as const, flipH: false, flipV: true };
    assert.deepEqual(composeImageTransform(flipH, flipH), identityTransform);
    assert.deepEqual(composeImageTransform(flipV, flipV), identityTransform);
    assert.deepEqual(composeImageTransform(flipH, flipV), { rotate: 180, flipH: false, flipV: false });

    // Composition equals sequential point mapping, including dimension swaps.
    const steps = [cw, flipH, ccw, flipV];
    let transform = identityTransform;
    for (const step of steps) {
        const point = { x: 321, y: 123 };
        const width = 1200;
        const height = 800;
        const sequentialWidth = transformDimensions(width, height, transform).width;
        const sequentialHeight = transformDimensions(width, height, transform).height;
        const first = mapPoint(point.x, point.y, width, height, transform);
        const expected = mapPoint(first.x, first.y, sequentialWidth, sequentialHeight, step);
        transform = composeImageTransform(transform, step);
        const actual = mapPoint(point.x, point.y, width, height, transform);
        assertClose(actual.x, expected.x); assertClose(actual.y, expected.y);
    }

    assert.deepEqual(transformDimensions(1200, 800, cw), { width: 800, height: 1200 });
    assert.deepEqual(transformDimensions(1200, 800, ccw), { width: 800, height: 1200 });
    assert.deepEqual(transformDimensions(1200, 800, { rotate: 180, flipH: false, flipV: false }), { width: 1200, height: 800 });
    assert.deepEqual(transformDimensions(1200, 800, flipH), { width: 1200, height: 800 });

    assert.deepEqual(mapPoint(0, 0, 1200, 800, cw), { x: 800, y: 0 });
    assert.deepEqual(mapPoint(1200, 0, 1200, 800, cw), { x: 800, y: 1200 });
    assert.deepEqual(mapPoint(0, 800, 1200, 800, cw), { x: 0, y: 0 });
    assert.deepEqual(mapPoint(0, 0, 1200, 800, flipH), { x: 1200, y: 0 });
    assert.deepEqual(transformCropRect({ x: 100, y: 50, width: 200, height: 100 }, 1200, 800, cw), { x: 650, y: 100, width: 100, height: 200 });
    assert.deepEqual(transformCropRect({ x: 100, y: 50, width: 200, height: 100 }, 1200, 800, flipH), { x: 900, y: 50, width: 200, height: 100 });

    assert.deepEqual(displayTransformStyle(identityTransform), { transform: "none", transformOrigin: "center" });
    assert.deepEqual(displayTransformStyle(flipH), { transform: "scaleX(-1)", transformOrigin: "center" });
    assert.deepEqual(displayTransformStyle(flipV), { transform: "rotate(180deg) scaleX(-1)", transformOrigin: "center" });
    const swappedStyle = displayTransformStyle(cw, { width: 400, height: 300 });
    assert.equal(swappedStyle.transform, "translate(-50%, -50%) rotate(90deg)");
    assert.equal(swappedStyle.position, "absolute");
    assert.equal(swappedStyle.left, "50%");
    assert.equal(swappedStyle.top, "50%");
    assert.equal(swappedStyle.width, "300px");
    assert.equal(swappedStyle.height, "400px");
    assert.equal(displayTransformStyle({ rotate: 180, flipH: false, flipV: false }, { width: 400, height: 300 }).width, undefined);

    // Width 2, height 3 distinct RGBA pixels, including alpha.
    const data = new Uint8ClampedArray([
        1, 2, 3, 10, 4, 5, 6, 20,
        7, 8, 9, 30, 10, 11, 12, 40,
        13, 14, 15, 50, 16, 17, 18, 60,
    ]);
    const rotated = transformPixelData(data, 2, 3, cw);
    assert.equal(rotated.width, 3);
    assert.equal(rotated.height, 2);
    // Source (0,0) -> dest (2,0); (1,0) -> (2,1); (0,1) -> (1,0); (1,1) -> (1,1); (0,2) -> (0,0); (1,2) -> (0,1)
    const destPixel = (x: number, y: number) => Array.from(rotated.data.subarray((y * rotated.width + x) * 4, (y * rotated.width + x) * 4 + 4));
    assert.deepEqual(destPixel(2, 0), [1, 2, 3, 10]);
    assert.deepEqual(destPixel(2, 1), [4, 5, 6, 20]);
    assert.deepEqual(destPixel(1, 0), [7, 8, 9, 30]);
    assert.deepEqual(destPixel(0, 0), [13, 14, 15, 50]);
    assert.deepEqual(destPixel(1, 1), [10, 11, 12, 40]);
    assert.deepEqual(destPixel(0, 1), [16, 17, 18, 60]);

    let four: { data: Uint8ClampedArray; width: number; height: number } = { data, width: 2, height: 3 };
    for (let i = 0; i < 4; i++) four = transformPixelData(four.data, four.width, four.height, cw);
    assert.equal(four.width, 2);
    assert.equal(four.height, 3);
    assert.deepEqual(Array.from(four.data), Array.from(data));
    const roundTrip = transformPixelData(rotated.data, rotated.width, rotated.height, ccw);
    assert.deepEqual(Array.from(roundTrip.data), Array.from(data));
    const doubledFlip = transformPixelData(transformPixelData(data, 2, 3, flipH).data, 2, 3, flipH);
    assert.deepEqual(Array.from(doubledFlip.data), Array.from(data));
    const doubledFlipV = transformPixelData(transformPixelData(data, 2, 3, flipV).data, 2, 3, flipV);
    assert.deepEqual(Array.from(doubledFlipV.data), Array.from(data));
    const flipped = transformPixelData(data, 2, 3, flipV);
    const sourcePixel = (x: number, y: number) => Array.from(data.subarray((y * 2 + x) * 4, (y * 2 + x) * 4 + 4));
    const flippedPixel = (x: number, y: number) => Array.from(flipped.data.subarray((y * 2 + x) * 4, (y * 2 + x) * 4 + 4));
    assert.deepEqual(flippedPixel(0, 0), sourcePixel(0, 2));
});

test("export spec defaults, normalization, filename and dimension limits", () => {
    const defaultSpec = normalizeExportSpec(undefined, "image/webp");
    assert.deepEqual(defaultSpec, { format: "webp", quality: IMAGE_EXPORT_DEFAULT_QUALITY, background: IMAGE_EXPORT_DEFAULT_BACKGROUND, scale: 1 });
    assert.equal(IMAGE_EXPORT_DEFAULT_BACKGROUND, "#ffffff");
    assert.equal(exportFormatFromMimeType("image/jpeg"), "jpeg");
    assert.equal(exportFormatFromMimeType("image/png"), "png");
    assert.equal(exportFormatFromMimeType("image/gif"), "png");
    assert.equal(exportFormatFromMimeType(undefined), "png");

    const jpeg = normalizeExportSpec({ format: "jpeg", quality: 0.5, background: " #000000 ", scale: { width: 100.4, height: 50.6 }, filename: "  out.png  " }, "image/png");
    assert.deepEqual(jpeg, { format: "jpeg", quality: 0.5, background: "#000000", scale: { width: 100, height: 51 }, filename: "out.png" });
    assert.equal(normalizeExportSpec({ format: "jpeg", quality: 2 }).quality, 1);
    assert.equal(normalizeExportSpec({ format: "webp", quality: -4 }).quality, 0);
    assert.equal(normalizeExportSpec({ format: "webp", quality: Number.NaN }).quality, IMAGE_EXPORT_DEFAULT_QUALITY);
    const png = normalizeExportSpec({ format: "png", quality: 0.2, filename: "   " });
    assert.equal("quality" in png, false);
    assert.equal("filename" in png, false);
    assert.equal(png.background, "#ffffff");

    assert.throws(() => normalizeExportSpec({ format: "jpeg", scale: 0 }), (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_INVALID_SCALE");
    assert.throws(() => normalizeExportSpec({ format: "jpeg", scale: { width: -1, height: 10 } }), (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_INVALID_SCALE");
    assert.throws(() => normalizeExportSpec({ format: "bmp" as never }), (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_INVALID_FORMAT");

    assert.deepEqual(resolveExportDimensions(1200, 800, 0.5), { width: 600, height: 400 });
    assert.deepEqual(resolveExportDimensions(1200, 800), { width: 1200, height: 800 });
    assert.deepEqual(resolveExportDimensions(1200, 800, { width: 800, height: 600 }), { width: 800, height: 600 });
    assert.equal(IMAGE_EXPORT_MAX_EDGE, 8192);
    assert.equal(IMAGE_EXPORT_MAX_PIXELS, 40_000_000);
    assert.doesNotThrow(() => assertExportDimensions(8192, 1000));
    assert.doesNotThrow(() => assertExportDimensions(8000, 5000));
    assert.throws(() => assertExportDimensions(8193, 1), (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_TOO_LARGE" && /8193x1/.test(error.message));
    assert.throws(() => assertExportDimensions(8000, 5001), (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_TOO_LARGE");
    assert.throws(() => resolveExportDimensions(5000, 5000, 2), (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_TOO_LARGE");
    assert.throws(() => resolveExportDimensions(0, 10), (error: unknown) => error instanceof ImageExportError && error.code === "IMAGE_EXPORT_INVALID_DIMENSIONS");

    assert.equal(exportFileName("My Photo.PNG", 800, 600, "webp"), "My Photo-800x600.webp");
    assert.equal(exportFileName('a/b:c*d?e"f<g>h|i.jpg', 10, 20, ".JPEG"), "a_b_c_d_e_f_g_h_i-10x20.jpeg");
    assert.equal(exportFileName("", 10, 20, "png"), "image-10x20.png");
    assert.equal(exportFileName("   .png", 10, 20, "png"), "image-10x20.png");
    assert.equal(/[\\/:*?"<>|]/.test(exportFileName('bad\\name:*?"<>|.png', 1, 2, "png")), false);
});

test("archive resources remap LUT file refs in imageOps and legacy lut; schema is additive", () => {
    assert.equal(canvasLutReferenceSchema, lutReferenceSchemaFromTypes);
    const metadata = nodeMetadataSchema.parse({
        mediaKind: "image",
        lut: fileLut,
        lutMix: 1,
        imageOps: [
            { kind: "brightness", value: 0.2 },
            { kind: "lut", lut: { kind: "file", key: "lut:ops456", name: "ops.cube", size: 17 }, mix: 1 },
        ],
        imageTransform: { rotate: 90, flipH: false, flipV: false },
        customField: "kept",
    });
    assert.equal((metadata as Record<string, unknown>).customField, "kept");
    assert.deepEqual(metadata.imageOps?.[1], { kind: "lut", lut: { kind: "file", key: "lut:ops456", name: "ops.cube", size: 17 }, mix: 1 });
    assert.deepEqual(metadata.imageTransform, { rotate: 90, flipH: false, flipV: false });
    assert.equal(nodeMetadataSchema.safeParse({ imageOps: [{ kind: "grayscale", value: 2 }] }).success, false);
    assert.equal(nodeMetadataSchema.safeParse({ imageTransform: { rotate: 45, flipH: false, flipV: false } }).success, false);

    const document: CanvasDocument = {
        schemaVersion: 1, id: "project-image-ops", title: "Image ops", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        nodes: [
            {
                id: "processing-legacy", type: CanvasNodeType.Processing, title: "Legacy LUT", position: { x: 0, y: 0 }, width: 340, height: 240,
                metadata: { content: "", status: "idle", mediaKind: "image", lut: { kind: "file", key: "lut:legacy", name: "legacy.cube", size: 17 }, lutMix: 1 },
            },
            {
                id: "processing-ops", type: CanvasNodeType.Processing, title: "Ops", position: { x: 400, y: 0 }, width: 340, height: 240,
                metadata: {
                    content: "", status: "idle", mediaKind: "image",
                    imageOps: [
                        { kind: "brightness", value: 0.2 },
                        { kind: "lut", lut: { kind: "file", key: "lut:ops456", name: "ops.cube", size: 17 }, mix: 1 },
                        { kind: "saturation", value: -0.1 },
                    ],
                },
            },
            {
                id: "processing-mirror", type: CanvasNodeType.Processing, title: "Mirrored LUT", position: { x: 400, y: 300 }, width: 340, height: 240,
                metadata: { content: "", status: "idle", mediaKind: "image", ...processingMetadataFromOps([{ kind: "lut", lut: { kind: "file", key: "lut:both", name: "both.cube", size: 17 }, mix: 1 }]) },
            },
            {
                id: "image-rotated", type: CanvasNodeType.Image, title: "Rotated", position: { x: 800, y: 0 }, width: 300, height: 200,
                metadata: { imageTransform: { rotate: 90, flipH: true, flipV: false } },
            },
        ],
        connections: [],
    };
    const resources = archiveResources({ kind: "canvas", document, threads: [] });
    const legacyResource = { collection: "plugin-files" as const, owner: "builtin", key: "lut:legacy" };
    const opsResource = { collection: "plugin-files" as const, owner: "builtin", key: "lut:ops456" };
    assert.deepEqual(resources.get(archiveResourceId(legacyResource)), legacyResource);
    assert.deepEqual(resources.get(archiveResourceId(opsResource)), opsResource);
    assert.equal(resources.has(archiveResourceId({ collection: "plugin-files", owner: "builtin", key: "lut:missing" })), false);

    const remapped = mapCanvasResources(document, (resource) => resource.collection === "plugin-files" ? `remapped-${resource.key}` : resource.key);
    assert.equal(remapped.nodes[0].metadata?.lut?.key, "remapped-lut:legacy");
    const remappedOps = remapped.nodes[1].metadata?.imageOps ?? [];
    assert.equal(remappedOps[0].kind === "brightness" ? remappedOps[0].value : undefined, 0.2);
    assert.equal(remappedOps[1].kind === "lut" ? remappedOps[1].lut.key : undefined, "remapped-lut:ops456");
    const mirrored = remapped.nodes[2].metadata;
    assert.equal(mirrored?.lut?.key, "remapped-lut:both");
    assert.equal(mirrored?.imageOps?.[0].kind === "lut" ? mirrored.imageOps[0].lut.key : undefined, "remapped-lut:both");
    assert.deepEqual(remapped.nodes[3].metadata?.imageTransform, { rotate: 90, flipH: true, flipV: false });
    // Original document stays untouched.
    assert.equal(document.nodes[0].metadata?.lut?.key, "lut:legacy");
    assert.equal(document.nodes[1].metadata?.imageOps?.[1].kind === "lut" ? document.nodes[1].metadata.imageOps[1].lut.key : undefined, "lut:ops456");
});
