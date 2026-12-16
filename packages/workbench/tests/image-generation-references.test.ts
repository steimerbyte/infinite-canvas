import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReferenceImage } from "../src/types/image";
import { imageGenerationReferences } from "../src/lib/canvas/image-generation-references";

const own: ReferenceImage[] = [{ id: "node-1", name: "node-1.png", type: "image/png", dataUrl: "asset:own", storageKey: "image:own" }];
const first: ReferenceImage = { id: "node-2", name: "node-2.png", type: "image/png", dataUrl: "asset:first", storageKey: "image:first" };
const second: ReferenceImage = { id: "node-3", name: "node-3.png", type: "image/png", dataUrl: "asset:second", storageKey: "image:second" };

test("connected images replace the node's own image, so the existing picture is not edited", () => {
    assert.deepEqual(imageGenerationReferences(own, [first, second]), [first, second]);
    assert.deepEqual(imageGenerationReferences(own, [first]), [first]);
    assert.deepEqual(imageGenerationReferences([], [first]), [first]);
});

test("without connected images the node's own image stays the reference", () => {
    assert.deepEqual(imageGenerationReferences(own, []), own);
    assert.deepEqual(imageGenerationReferences([], []), []);
});

test("references are unique by id and the newest entry wins", () => {
    assert.deepEqual(imageGenerationReferences(own, [first, { ...first, storageKey: "image:newer" }, second]), [{ ...first, storageKey: "image:newer" }, second]);
});
