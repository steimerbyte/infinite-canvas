import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLutToRgba, LutParseError, MAX_LUT_FILE_BYTES, parseCubeLut, sampleLut, toUint8RGBA } from "@infinite-canvas/shared/canvas/lut/cube";
import { mapCanvasResources } from "@infinite-canvas/shared/canvas/ops/archive-resources";
import { CanvasNodeType, type CanvasDocument } from "@infinite-canvas/shared/canvas/schema/canvas";
import { collectStorageReferences } from "@infinite-canvas/shared/resource-references";
import { archiveResourceId, archiveResources } from "@infinite-canvas/shared/work-archive";
import { getPresetLut, LUT_PRESETS } from "../src/lib/canvas/lut/presets";

const identityRows = ["0e0 0e0 0e0", "1e0 0e0 0e0", "0e0 1e0 0e0", "1e0 1e0 0e0", "0e0 0e0 1e0", "1e0 0e0 1e0", "0e0 1e0 1e0", "1e0 1e0 1e0"];

function rowsFor(size: number, sample: (r: number, g: number, b: number) => readonly number[]) {
    const rows: string[] = [];
    for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
        rows.push(sample(r / (size - 1), g / (size - 1), b / (size - 1)).map((value) => value.toFixed(6)).join(" "));
    }
    return rows.join("\n");
}

function assertClose(actual: readonly number[], expected: readonly number[], tolerance = 1e-5) {
    assert.equal(actual.length, expected.length);
    for (let i = 0; i < expected.length; i++) assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance, `channel ${i}: ${actual[i]} != ${expected[i]}`);
}

function expectParseError(input: string | Uint8Array, pattern: RegExp, code?: string) {
    assert.throws(() => parseCubeLut(input), (error: unknown) => {
        assert.ok(error instanceof LutParseError);
        assert.match(error.message, pattern);
        if (code) assert.equal(error.code, code);
        return true;
    });
}

test("parses a 2x2x2 identity LUT with BOM, comments, CRLF, title, domain and scientific notation", () => {
    const text = `\uFEFF# identity LUT\r\nTITLE "Identity LUT" # trailing comment\r\nLUT_3D_SIZE 2\r\nDOMAIN_MIN 0 0 0 # low\r\nDOMAIN_MAX 1e0 1.0 1\r\n# data follows\r\n${identityRows.slice(0, 4).join("\r\n")}\r\n${identityRows.slice(4).map((row, index) => index === 0 ? `${row} # blue` : row).join("\n")}\n`;
    const lut = parseCubeLut(text);
    assert.equal(lut.size, 2);
    assert.equal(lut.title, "Identity LUT");
    assert.deepEqual(lut.domainMin, [0, 0, 0]);
    assert.deepEqual(lut.domainMax, [1, 1, 1]);
    assert.equal(lut.data.length, 24);
    // Row order is red fastest: (r=1,g=0,b=0) is row 1, (r=0,g=0,b=1) is row 4.
    assert.deepEqual(Array.from(lut.data.slice(3, 6)), [1, 0, 0]);
    assert.deepEqual(Array.from(lut.data.slice(12, 15)), [0, 0, 1]);
    assertClose(sampleLut(lut, 0.25, 0.5, 0.75), [0.25, 0.5, 0.75], 1e-4);
});

test("parses a 17-point LUT", () => {
    const text = `LUT_3D_SIZE 17\n${rowsFor(17, (r, g, b) => [r, g, b])}\n`;
    const lut = parseCubeLut(text);
    assert.equal(lut.size, 17);
    assert.equal(lut.data.length, 17 * 17 * 17 * 3);
    assertClose(sampleLut(lut, 0.125, 0.5, 0.875), [0.125, 0.5, 0.875], 1e-4);
});

test("respects data order using channel swap and inversion", () => {
    const swapped = parseCubeLut(`LUT_3D_SIZE 2\n${rowsFor(2, (r, g, b) => [b, g, r])}\n`);
    assert.deepEqual(Array.from(swapped.data.slice(12, 15)), [1, 0, 0]);
    assertClose(sampleLut(swapped, 0.2, 0.4, 0.8), [0.8, 0.4, 0.2]);
    const translated = toUint8RGBA(swapped);
    assert.equal(translated.length, 8 * 4);
    assert.deepEqual(Array.from(translated.slice(16, 20)), [255, 0, 0, 255]);

    const inverted = parseCubeLut(`LUT_3D_SIZE 2\n${rowsFor(2, (r, g, b) => [1 - r, 1 - g, 1 - b])}\n`);
    assertClose(sampleLut(inverted, 0.2, 0.4, 0.8), [0.8, 0.6, 0.2]);
});

test("maps DOMAIN_MIN and DOMAIN_MAX and clamps outside the domain", () => {
    const lut = parseCubeLut(`LUT_3D_SIZE 2\nDOMAIN_MIN 0.25 0.25 0.25\nDOMAIN_MAX 0.75 0.75 0.75\n${rowsFor(2, (r, g, b) => [1 - r, 1 - g, 1 - b])}\n`);
    assertClose(sampleLut(lut, 0, 0.25, 1), [1, 1, 0]);
    assertClose(sampleLut(lut, 0.5, 0.5, 0.5), [0.5, 0.5, 0.5]);
    assertClose(sampleLut(lut, 0.65, 0.35, 0.75), [0.2, 0.8, 0]);
});

test("mixes source and graded values at 0, 0.5 and 1 and preserves alpha", () => {
    const lut = parseCubeLut(`LUT_3D_SIZE 2\n${rowsFor(2, (r, g, b) => [b, g, r])}\n`);
    assertClose(sampleLut(lut, 0.2, 0.4, 0.8, 0), [0.2, 0.4, 0.8]);
    assertClose(sampleLut(lut, 0.2, 0.4, 0.8, 0.5), [0.5, 0.4, 0.5]);
    assertClose(sampleLut(lut, 0.2, 0.4, 0.8, 1), [0.8, 0.4, 0.2]);

    const original = new Uint8ClampedArray([51, 102, 204, 128]);
    const zero = new Uint8ClampedArray(original);
    applyLutToRgba(zero, lut, 0);
    assert.deepEqual(Array.from(zero), [51, 102, 204, 128]);
    const half = new Uint8ClampedArray(original);
    applyLutToRgba(half, lut, 0.5);
    assert.deepEqual(Array.from(half), [128, 102, 128, 128]);
    const full = new Uint8ClampedArray(original);
    applyLutToRgba(full, lut, 1);
    assert.deepEqual(Array.from(full), [204, 102, 51, 128]);
});

test("rejects malformed LUT files with LutParseError", () => {
    expectParseError(identityRows.join("\n"), /LUT_3D_SIZE is missing/, "LUT_SIZE_MISSING");
    expectParseError(`LUT_3D_SIZE 2\nLUT_3D_SIZE 2\n${identityRows.join("\n")}`, /once/, "LUT_SIZE_DUPLICATE");
    expectParseError("LUT_1D_SIZE 2\n0 0 0\n1 0 0\n", /1D LUTs are not supported/i, "LUT_1D_UNSUPPORTED");
    expectParseError("LUT_3D_SIZE 1\n0 0 0\n", /between 2 and 65/, "LUT_SIZE_RANGE");
    expectParseError("LUT_3D_SIZE 66\n", /between 2 and 65/, "LUT_SIZE_RANGE");
    expectParseError(`LUT_3D_SIZE 2\n${identityRows.slice(0, 7).join("\n")}`, /expects 8 data rows, found 7/, "LUT_DATA_COUNT");
    expectParseError(`LUT_3D_SIZE 2\n${[...identityRows, "0 0 0"].join("\n")}`, /found more/, "LUT_DATA_COUNT");
    expectParseError(`LUT_3D_SIZE 2\nNaN 0 0\n${identityRows.slice(1).join("\n")}`, /not a number/, "LUT_DATA_INVALID");
    expectParseError(`LUT_3D_SIZE 2\n1.2 0 0\n${identityRows.slice(1).join("\n")}`, /between 0 and 1/, "LUT_DATA_INVALID");
    expectParseError(`LUT_3D_SIZE 2\n-0.1 0 0\n${identityRows.slice(1).join("\n")}`, /between 0 and 1/, "LUT_DATA_INVALID");
    expectParseError("hello world\n", /Unexpected LUT header/, "LUT_INVALID_HEADER");
    expectParseError(`LUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 0 1 1\n${identityRows.join("\n")}`, /DOMAIN_MAX must be greater/, "LUT_DOMAIN_INVALID");
    expectParseError(new Uint8Array(MAX_LUT_FILE_BYTES + 1), /too large/, "LUT_TOO_LARGE");
});

test("parsing, sampling and applying are deterministic and pure", () => {
    const text = `LUT_3D_SIZE 2\n${rowsFor(2, (r, g, b) => [b, g * 0.5 + r * 0.25, 1 - r])}\n`;
    const first = parseCubeLut(text);
    const second = parseCubeLut(text);
    assert.deepEqual(Array.from(first.data), Array.from(second.data));
    assert.deepEqual(sampleLut(first, 0.3, 0.6, 0.9, 0.4), sampleLut(second, 0.3, 0.6, 0.9, 0.4));
    assert.deepEqual(toUint8RGBA(first), toUint8RGBA(second));
    const before = text;
    const pixelsA = new Uint8ClampedArray([10, 20, 30, 40, 200, 150, 100, 255]);
    const pixelsB = new Uint8ClampedArray(pixelsA);
    applyLutToRgba(pixelsA, first, 0.5);
    applyLutToRgba(pixelsB, second, 0.5);
    assert.deepEqual(Array.from(pixelsA), Array.from(pixelsB));
    assert.deepEqual(Array.from(first.data), Array.from(second.data));
    assert.equal(text, before);
});

test("preset catalog exposes unique looks with bounded values and grayscale noir", () => {
    const ids = LUT_PRESETS.map((preset) => preset.id);
    const names = LUT_PRESETS.map((preset) => preset.name);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(names).size, names.length);

    const identity = getPresetLut("identity");
    for (const preset of LUT_PRESETS) {
        assert.equal(preset.size, 17);
        const lut = getPresetLut(preset.id);
        assert.equal(lut.size, preset.size);
        for (const value of lut.data) {
            assert.ok(Number.isFinite(value) && value >= 0 && value <= 1, `${preset.id} channel out of range: ${value}`);
        }
        if (preset.id === "identity") continue;
        let differs = false;
        for (let i = 0; i < lut.data.length; i += 3) {
            if (lut.data[i] !== identity.data[i] || lut.data[i + 1] !== identity.data[i + 1] || lut.data[i + 2] !== identity.data[i + 2]) differs = true;
        }
        assert.ok(differs, `${preset.id} must not be identical to identity`);
    }

    const noir = getPresetLut("noir");
    for (let i = 0; i < noir.data.length; i += 3) {
        assert.equal(noir.data[i], noir.data[i + 1]);
        assert.equal(noir.data[i], noir.data[i + 2]);
    }
});

test("archive and storage reference collection includes imported LUT files and remaps them", () => {
    const lutResource = { collection: "plugin-files" as const, owner: "builtin", key: "lut:abc123" };
    const document: CanvasDocument = {
        schemaVersion: 1, id: "project-lut", title: "LUT project", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        nodes: [{
            id: "processing-1", type: CanvasNodeType.Processing, title: "Processing", position: { x: 0, y: 0 }, width: 340, height: 240,
            metadata: { content: "", status: "idle", mediaKind: "image", lut: { kind: "file", key: "lut:abc123", name: "look.cube", size: 17 }, lutMix: 1 },
        }],
        connections: [],
    };
    const resources = archiveResources({ kind: "canvas", document, threads: [] });
    assert.deepEqual(resources.get(archiveResourceId(lutResource)), lutResource);

    const remapped = mapCanvasResources(document, (resource) => resource.collection === "plugin-files" ? `remapped-${resource.key}` : resource.key);
    assert.equal(remapped.nodes[0].metadata?.lut?.key, "remapped-lut:abc123");
    assert.equal(document.nodes[0].metadata?.lut?.key, "lut:abc123");

    assert.deepEqual(collectStorageReferences(lutResource, "projects", document.id, document), [{ kind: "project", id: document.id, title: document.title }]);
});
