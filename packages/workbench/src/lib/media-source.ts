import type { ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";

export function hasNodeMedia(node: ReadonlyCanvasNode) {
    return Boolean(node.metadata?.storageKey || node.metadata?.content);
}

/**
 * Local model results use same-origin asset URLs and reuse existing files when saved to the canvas.
 */
export function storedAssetFromUrl(url: string) {
    const match = /^\/api\/assets\/(images|media)\/([^/?#]+)$/.exec(url);
    return match ? { collection: match[1] as "images" | "media", key: decodeURIComponent(match[2]) } : undefined;
}
