import type { CanvasAssetInput, ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import { CanvasNodeType, type CanvasNodeData, type CanvasNodeMetadata } from "@infinite-canvas/shared/canvas/schema/canvas";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { imageMetadata } from "./canvas-node-factory";
import { fitNodeSize, preserveNodeSize } from "./canvas-node-size";

/** Replaces an image node's source with an asset from My Assets without uploading or creating a new asset. */
export function replaceImageNodeWithAsset(node: ReadonlyCanvasNode, asset: CanvasAssetInput): CanvasNodeData {
    if (node.type !== CanvasNodeType.Image || asset.kind !== "image" || !(asset.storageKey || asset.url)) throw new PluginError("PLUGIN_NOT_FOUND");
    const size = preserveNodeSize(node.metadata) ? { width: node.width, height: node.height } : fitNodeSize(asset.width, asset.height);
    const metadata: CanvasNodeMetadata = {
        ...imageMetadata({ url: asset.url, storageKey: asset.storageKey, width: asset.width, height: asset.height, bytes: asset.bytes, mimeType: asset.mimeType }),
        ...(node.metadata?.userSized ? { userSized: true } : {}),
        ...(node.metadata?.freeResize ? { freeResize: true } : {}),
        ...(node.metadata?.groupId === undefined ? {} : { groupId: node.metadata.groupId }),
    };
    return {
        id: node.id,
        type: node.type,
        title: node.title || asset.title?.slice(0, 32) || "Generated Image",
        position: { x: node.position.x, y: node.position.y },
        ...size,
        metadata,
    };
}
