import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps } from "@infinite-canvas/shared/canvas/ops/apply";
import { canvasNodeMedia, mapCanvasResources } from "@infinite-canvas/shared/canvas/ops/archive-resources";
import { CanvasNodeType, canvasNodeSchema, type CanvasDocument } from "@infinite-canvas/shared/canvas/schema/canvas";
import { NODE_DEFAULT_SIZE, NODE_SPECS } from "@infinite-canvas/shared/canvas/schema/node-specs";
import { collectStorageReferences, projectMediaResources } from "@infinite-canvas/shared/resource-references";
import { archiveResourceId, archiveResources } from "@infinite-canvas/shared/work-archive";
import {
    CLEAR_SIGNATURE_METADATA, PNG_SIGNATURE_BYTES, SIGNATURE_ERRORS, SignatureUploadError,
    detectAlphaFromRgba, fitSignatureImageNodeSize, fitSignatureNodeSize, isPngBytes,
    MAX_SIGNATURE_EDGE, MAX_SIGNATURE_FILE_BYTES, MAX_SIGNATURE_PIXELS, signatureDimensionsError,
    signatureErrorMessage, validateSignatureFileBasics,
} from "../src/lib/canvas/signature";

function signatureDocument(): CanvasDocument {
    return {
        schemaVersion: 1, id: "project-signature", title: "Signature project",
        createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        nodes: [
            {
                id: "signature-1", type: CanvasNodeType.Signature, title: "Signature", position: { x: 0, y: 0 }, width: 340, height: 240,
                metadata: { content: "data:image/png;base64,AAAA", status: "success", mediaKind: "image", storageKey: "image:sig", mimeType: "image/png", fileName: "sig.png", hasAlpha: true },
            },
            {
                id: "image-1", type: CanvasNodeType.Image, title: "Image", position: { x: 400, y: 0 }, width: 340, height: 240,
                metadata: { content: "data:image/png;base64,BBBB", status: "success", storageKey: "image:img", mimeType: "image/png" },
            },
            {
                id: "plugin-1", type: "acme.custom", title: "Plugin", position: { x: 800, y: 0 }, width: 340, height: 240,
                metadata: { content: "data:image/png;base64,CCCC", mediaKind: "image", storageKey: "image:plugin" },
            },
            {
                id: "processing-1", type: CanvasNodeType.Processing, title: "Processing", position: { x: 1200, y: 0 }, width: 340, height: 240,
                metadata: { content: "", mediaKind: "image", storageKey: "image:proc", status: "success" },
            },
        ],
        connections: [],
    };
}

test("validates PNG magic, file type, extension and file size limits", () => {
    assert.equal(isPngBytes(PNG_SIGNATURE_BYTES), true);
    assert.equal(isPngBytes([...PNG_SIGNATURE_BYTES]), true);
    assert.equal(isPngBytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]), false);
    assert.equal(isPngBytes(PNG_SIGNATURE_BYTES.slice(0, 7)), false);

    assert.equal(validateSignatureFileBasics({ name: "sig.png", type: "image/png", size: 1024 }), undefined);
    assert.equal(validateSignatureFileBasics({ name: "sig.PNG", type: "", size: 1024 }), undefined);
    assert.equal(validateSignatureFileBasics({ name: "sig.png", type: "image/png; charset=binary", size: MAX_SIGNATURE_FILE_BYTES }), undefined);
    assert.equal(validateSignatureFileBasics({ name: "sig.jpg", type: "image/jpeg", size: 1024 }), SIGNATURE_ERRORS.type);
    assert.equal(validateSignatureFileBasics({ name: "sig.jpg", type: "", size: 1024 }), SIGNATURE_ERRORS.type);
    assert.equal(validateSignatureFileBasics({ name: "sig.png", type: "image/png", size: MAX_SIGNATURE_FILE_BYTES + 1 }), SIGNATURE_ERRORS.tooLarge);
});

test("validates edge and pixel dimension limits", () => {
    assert.equal(signatureDimensionsError(1, 1), undefined);
    assert.equal(signatureDimensionsError(MAX_SIGNATURE_EDGE, 100), undefined);
    assert.equal(signatureDimensionsError(MAX_SIGNATURE_EDGE + 1, 100), SIGNATURE_ERRORS.dimensions);
    assert.equal(signatureDimensionsError(100, MAX_SIGNATURE_EDGE + 1), SIGNATURE_ERRORS.dimensions);
    assert.equal(signatureDimensionsError(6000, 6000), undefined);
    assert.equal(signatureDimensionsError(7000, 6000), SIGNATURE_ERRORS.dimensions);
    assert.equal(signatureDimensionsError(MAX_SIGNATURE_EDGE, MAX_SIGNATURE_EDGE), SIGNATURE_ERRORS.dimensions);
    assert.equal(MAX_SIGNATURE_PIXELS, 40_000_000);
    assert.equal(signatureDimensionsError(0, 10), SIGNATURE_ERRORS.decode);
});

test("detects semitransparent alpha from RGBA pixel data", () => {
    assert.deepEqual(detectAlphaFromRgba(new Uint8ClampedArray([255, 0, 0, 255])), { hasTransparency: false, hasVisible: true, hasAlpha: false });
    assert.deepEqual(detectAlphaFromRgba(new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 0])), { hasTransparency: true, hasVisible: false, hasAlpha: false });
    assert.deepEqual(detectAlphaFromRgba(new Uint8ClampedArray([10, 20, 30, 128, 255, 255, 255, 255])), { hasTransparency: true, hasVisible: true, hasAlpha: true });
    assert.deepEqual(detectAlphaFromRgba(new Uint8ClampedArray([0, 0, 0, 0, 10, 20, 30, 255, 40, 50, 60, 255])), { hasTransparency: true, hasVisible: true, hasAlpha: true });
    assert.equal(detectAlphaFromRgba(new Uint8ClampedArray([])).hasAlpha, false);
});

test("formats signature errors and clears metadata without dropping mediaKind", () => {
    const typedError = new SignatureUploadError("INVALID_FILE", SIGNATURE_ERRORS.type);
    assert.equal(signatureErrorMessage(typedError), SIGNATURE_ERRORS.type);
    assert.equal(signatureErrorMessage(new SignatureUploadError("SAVE", SIGNATURE_ERRORS.save)), SIGNATURE_ERRORS.save);
    assert.equal(signatureErrorMessage(new Error("unexpected")), SIGNATURE_ERRORS.generic);
    assert.equal(signatureErrorMessage("unexpected"), SIGNATURE_ERRORS.generic);

    assert.deepEqual(CLEAR_SIGNATURE_METADATA, {
        content: "", storageKey: undefined, naturalWidth: undefined, naturalHeight: undefined, bytes: undefined, mimeType: undefined,
        fileName: undefined, hasAlpha: undefined, status: "idle", errorDetails: undefined, mediaKind: "image",
    });
    assert.equal(Object.hasOwn(CLEAR_SIGNATURE_METADATA, "storageKey"), true);
});

test("fits signature nodes and created image nodes with a visible minimum size", () => {
    const wide = fitSignatureNodeSize(1200, 400, 340, 240);
    assert.equal(wide.width, 340);
    assert.ok(Math.abs(wide.height - 340 / 3) < 1e-9);
    const square = fitSignatureNodeSize(4, 4);
    assert.deepEqual(square, { width: 240, height: 240 });

    assert.deepEqual(fitSignatureImageNodeSize(4, 4), { width: 240, height: 240 });
    assert.deepEqual(fitSignatureImageNodeSize(64, 32), { width: 240, height: 120 });
    const large = fitSignatureImageNodeSize(1200, 400, 640, 640);
    assert.equal(large.width, 640);
    assert.ok(Math.abs(large.height - 640 / 3) < 1e-9);
    assert.deepEqual(fitSignatureImageNodeSize(4000, 3000, 640, 640), { width: 640, height: 480 });
});

test("archive and storage references collect and remap signature images without changing existing media behavior", () => {
    const document = signatureDocument();
    const resources = archiveResources({ kind: "canvas", document, threads: [] });
    for (const key of ["image:sig", "image:img", "image:plugin", "image:proc"]) {
        assert.equal(resources.has(archiveResourceId({ collection: "images", key })), true, key);
    }
    const signatureResource = { collection: "images" as const, key: "image:sig" };
    assert.deepEqual(canvasNodeMedia([document.nodes[0]]), [signatureResource]);
    assert.deepEqual(projectMediaResources(document).map((item) => item.key).sort(), ["image:img", "image:plugin", "image:proc", "image:sig"]);
    assert.deepEqual(collectStorageReferences(signatureResource, "projects", document.id, document), [{ kind: "project", id: document.id, title: document.title }]);

    const legacySignature: CanvasDocument = {
        ...document,
        nodes: [{ ...document.nodes[0], metadata: { content: "blob:temp", storageKey: "image:sig-no-kind" } }],
    };
    assert.deepEqual(canvasNodeMedia(legacySignature.nodes), [{ collection: "images", key: "image:sig-no-kind" }]);

    const remapped = mapCanvasResources(document, (resource) => resource.collection === "images" ? `remapped-${resource.key}` : resource.key);
    assert.equal(remapped.nodes[0].metadata?.storageKey, "remapped-image:sig");
    assert.equal(remapped.nodes[1].metadata?.storageKey, "remapped-image:img");
    assert.equal(remapped.nodes[2].metadata?.storageKey, "remapped-image:plugin");
    assert.equal(remapped.nodes[3].metadata?.storageKey, "remapped-image:proc");
    assert.equal(remapped.nodes[0].metadata?.content, "");
    assert.equal(remapped.nodes[1].metadata?.content, "");
    assert.equal(remapped.nodes[2].metadata?.content, "");
    assert.equal(document.nodes[0].metadata?.storageKey, "image:sig");
    assert.equal(document.nodes[0].metadata?.content, "data:image/png;base64,AAAA");
    assert.equal(document.nodes[3].metadata?.storageKey, "image:proc");
});

test("schema accepts signature metadata and node specs provide defaults", () => {
    const parsed = canvasNodeSchema.safeParse({
        id: "s1", type: CanvasNodeType.Signature, title: "Signature", position: { x: 0, y: 0 }, width: 340, height: 240,
        metadata: { content: "", status: "idle", mediaKind: "image", fileName: "sig.png", hasAlpha: true },
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
        assert.equal(parsed.data.metadata?.fileName, "sig.png");
        assert.equal(parsed.data.metadata?.hasAlpha, true);
    }
    assert.equal(canvasNodeSchema.safeParse({
        id: "s2", type: CanvasNodeType.Signature, title: "Signature", position: { x: 0, y: 0 }, width: 340, height: 240,
        metadata: { hasAlpha: "yes" },
    }).success, false);

    assert.deepEqual(NODE_DEFAULT_SIZE[CanvasNodeType.Signature], { width: 340, height: 240, title: "Signature" });
    assert.deepEqual(NODE_SPECS[CanvasNodeType.Signature].metadata, { content: "", status: "idle", mediaKind: "image" });
    assert.equal(NODE_SPECS[CanvasNodeType.Signature].width, 340);
    assert.equal(NODE_SPECS[CanvasNodeType.Signature].height, 240);

    const document = signatureDocument();
    const cleared = applyOps(document, [{ type: "update_node", id: "signature-1", metadata: CLEAR_SIGNATURE_METADATA }]);
    assert.equal(cleared.nodes[0].metadata?.content, "");
    assert.equal(cleared.nodes[0].metadata?.storageKey, undefined);
    assert.equal(cleared.nodes[0].metadata?.fileName, undefined);
    assert.equal(cleared.nodes[0].metadata?.hasAlpha, undefined);
    assert.equal(cleared.nodes[0].metadata?.naturalWidth, undefined);
    assert.equal(cleared.nodes[0].metadata?.status, "idle");
    assert.equal(cleared.nodes[0].metadata?.mediaKind, "image");
    assert.equal(document.nodes[0].metadata?.storageKey, "image:sig");
});
