import type { ArchiveResource } from "../../work-archive.js";
import { CanvasNodeType, type CanvasDocument, type CanvasLutReference, type CanvasNodeData, type PluginProjectDomainRecord, type PluginStandaloneWork } from "../schema/canvas.js";

type MapResource = (resource: ArchiveResource) => string;
type NodeMedia = Extract<ArchiveResource, { collection: "images" | "media" }>;
const builtinTypes = new Set<string>(Object.values(CanvasNodeType));
const builtinImageMediaTypes = new Set<string>([CanvasNodeType.Image, CanvasNodeType.Video, CanvasNodeType.Audio]);

// Builtin media node types report their own media kind; Signature is always an image; Processing and non-builtin nodes use metadata.mediaKind; other builtin types have no media kind.
function nodeMediaKind(node: CanvasNodeData) {
    if (builtinImageMediaTypes.has(node.type)) return node.type;
    if (node.type === CanvasNodeType.Signature) return "image";
    if (builtinTypes.has(node.type)) return node.type === CanvasNodeType.Processing ? node.metadata?.mediaKind : undefined;
    return node.metadata?.mediaKind;
}

/** Work domain slots are part of the persistent protocol; domain bodies belong to plugins and are preserved in full even when the plugin is disabled. */
function mapDomainFiles(records: PluginProjectDomainRecord[], map: MapResource) {
    for (const record of records) for (const ref of record.resources) {
        ref.key = map({ collection: "plugin-files", owner: ref.owner, key: ref.key });
    }
}

// Handles host media fields only. data: URLs are self-contained and may be omitted only when a saved original file exists.
function withoutTemporaryUrl(url: string, hasFile: boolean, requireFiles: boolean) {
    if (url.startsWith("blob:")) {
        if (requireFiles && !hasFile) throw new Error("ARCHIVE_RESOURCE_MISSING");
        return "";
    }
    return hasFile && url.startsWith("data:") ? "" : url;
}

export function visitNodeMedia(node: CanvasNodeData, visit: (resource: NodeMedia, field: { storageKey?: string }) => void) {
    const meta = node.metadata;
    if (!meta) return;
    const kind = nodeMediaKind(node);
    if (meta.storageKey && (kind === "image" || kind === "video" || kind === "audio")) {
        visit({ collection: kind === "image" ? "images" : "media", key: meta.storageKey }, meta);
    }
    for (const file of meta.attachments ?? []) visit({ collection: "media", key: file.storageKey }, file);
    for (const image of meta.images ?? []) if (image.storageKey) visit({ collection: "images", key: image.storageKey }, image);
    for (const ref of meta.references ?? []) if ("storageKey" in ref) visit({ collection: ref.kind === "image" ? "images" : "media", key: ref.storageKey }, ref);
    if (node.type === CanvasNodeType.Sketch && meta.sketch?.underlay?.storageKey) visit({ collection: "images", key: meta.sketch.underlay.storageKey }, meta.sketch.underlay);
}

export function canvasNodeMedia(nodes: readonly CanvasNodeData[]): NodeMedia[] {
    const resources: NodeMedia[] = [];
    for (const node of nodes) visitNodeMedia(node, (resource) => resources.push(resource));
    return resources;
}

export function mapCanvasResources<T extends CanvasDocument>(doc: T, map: MapResource, requireFiles = true): T {
    const result = structuredClone(doc);
    const mappedLuts = new Set<CanvasLutReference>();
    const mapLut = (lut: CanvasLutReference | undefined) => {
        if (!lut || mappedLuts.has(lut)) return;
        mappedLuts.add(lut);
        if (lut.kind === "file" && lut.key) lut.key = map({ collection: "plugin-files", owner: "builtin", key: lut.key });
    };
    for (const node of result.nodes) {
        const meta = node.metadata;
        if (!meta) continue;
        const kind = nodeMediaKind(node);
        if (kind === "image" || kind === "video" || kind === "audio") {
            if (meta.content !== undefined) meta.content = withoutTemporaryUrl(meta.content, !!meta.storageKey, requireFiles);
        }
        for (const image of meta.images ?? []) {
            image.content = withoutTemporaryUrl(image.content, !!image.storageKey, requireFiles);
        }
        if (meta.references) meta.references = meta.references.filter((ref) => {
            if ("storageKey" in ref) return true;
            return !!withoutTemporaryUrl(ref.url, false, requireFiles);
        });
        visitNodeMedia(node, (resource, field) => { field.storageKey = map(resource); });
        mapLut(meta.lut);
        for (const op of meta.imageOps ?? []) if (op.kind === "lut") mapLut(op.lut);
    }
    if (result.pluginDomains) mapDomainFiles(result.pluginDomains, map);
    return result;
}

export function mapWorkResources(work: PluginStandaloneWork, map: MapResource): PluginStandaloneWork {
    const result = structuredClone(work);
    mapDomainFiles(result.pluginDomains, map);
    return result;
}
