import { FileText, FolderPlus, Group, Image as ImageIcon, Minus, Music2, PencilLine, PenLine, Plus, SlidersHorizontal, Tags as TagsIcon, Type, Video } from "lucide-react";

import { NODE_SPECS } from "@infinite-canvas/shared/canvas/schema/node-specs";
import { registerNodeDefinitions } from "@workbench/lib/canvas/node-registry";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { CanvasNodeDefinition, CanvasNodeResource, ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import { canvasApply, nodeResources } from "@infinite-canvas/plugin-sdk/builtin";
import { hostActions, runNodeCommand } from "@workbench/lib/canvas/host-actions";
import { builtinPlugin } from "@workbench/lib/plugins/registry";
import { TextContent } from "./text";
import { ImageContent } from "./image";
import { MediaContent } from "./media";
import { GroupContent } from "./group";
import { registerBuiltinImageTools } from "./builtin-image-tools";
import { registerBuiltinMediaTools } from "./builtin-media-tools";
import { registerBuiltinNodeTools } from "./builtin-node-tools";
import { registerBuiltinProcessingTools } from "./builtin-processing-tools";
import { registerBuiltinSignatureTools } from "./builtin-signature-tools";
import { registerBuiltinSketchTools } from "./builtin-sketch-tools";
import { registerBuiltinTagsTools } from "./builtin-tags-tools";
import { registerBuiltinTextLayerTools } from "./builtin-text-layer-tools";
import { SketchContent } from "./sketch";
import { TagsContent } from "./tags";
import { registerBuiltinToolGroup, type BuiltinToolEntry } from "./builtin-tool-registry";
import { ProcessingContent, ProcessingPanel } from "./processing";
import { SignatureContent, SignaturePanel } from "./signature";
import { TextLayerContent, TextLayerPanel } from "./text-layer";
import { hasNodeMedia } from "@workbench/lib/media-source";

const iconClass = "size-4";

const BUILTIN_DEFINITIONS: CanvasNodeDefinition[] = ([
    { type: CanvasNodeType.Text, title: "Text", description: "Scripts, ad copy, brand copy", icon: <FileText className={iconClass} />, connectionCreateTitle: "Text generation", sidePanelFilter: "Text", Content: TextContent, contentOverflow: "visible", useBuiltinPanel: { mode: "text" }, autoOpenPanel: true },
    { type: CanvasNodeType.Image, title: "Image", description: "Posters, illustrations, product shots", icon: <ImageIcon className={iconClass} />, connectionCreateTitle: "Image generation", connectionCreateDescription: "Posters, illustrations, product images", sidePanelFilter: "Images", Content: ImageContent, contentOverflow: "visible", appearance: (node: ReadonlyCanvasNode) => node.metadata?.storageKey || node.metadata?.content ? { background: "transparent", border: "none", bottomGradient: false } : { background: "fill", border: "normal", bottomGradient: true }, minimapColor: "#10b981", keepAspectRatio: (node: ReadonlyCanvasNode) => !node.metadata?.freeResize, useBuiltinPanel: { mode: "image" } },
    { type: CanvasNodeType.Video, title: "Video", description: "Short films, motion ads, animations", icon: <Video className={iconClass} />, connectionCreateTitle: "Video generation", sidePanelFilter: "Videos", Content: MediaContent, appearance: (node: ReadonlyCanvasNode) => ({ background: hasNodeMedia(node) ? "transparent" : "fill", border: "normal", bottomGradient: !hasNodeMedia(node) }), minimapColor: "#f97316", keepAspectRatio: () => true, useBuiltinPanel: { mode: "video" } },
    { type: CanvasNodeType.Audio, title: "Audio", description: "Voiceover, music, sound effects", icon: <Music2 className={iconClass} />, connectionCreateTitle: "Audio generation", sidePanelFilter: "Audio", Content: MediaContent, appearance: (node: ReadonlyCanvasNode) => ({ background: "fill", border: "normal", bottomGradient: !hasNodeMedia(node) }), minimapColor: "#a855f7", useBuiltinPanel: { mode: "audio" } },
    { type: CanvasNodeType.Group, title: "Group", description: "Group multiple nodes together", icon: <Group className={iconClass} />, sidePanelFilter: "Groups", Content: GroupContent, minimapColor: "#94a3b8" },
    { type: CanvasNodeType.Processing, title: "Processing", description: "Apply a LUT to an image", icon: <SlidersHorizontal className={iconClass} />, connectionCreateTitle: "Processing", sidePanelFilter: "Processing", Content: ProcessingContent, Panel: ProcessingPanel, contentOverflow: "visible", appearance: (node: ReadonlyCanvasNode) => node.metadata?.storageKey || node.metadata?.content ? { background: "transparent", border: "none", bottomGradient: false } : { background: "fill", border: "normal", bottomGradient: true }, minimapColor: "#eab308", keepAspectRatio: (node: ReadonlyCanvasNode) => !node.metadata?.freeResize, autoOpenPanel: true },
    { type: CanvasNodeType.Signature, title: "Signature", description: "Upload a handwritten signature PNG", icon: <PenLine className={iconClass} />, sidePanelFilter: "Signatures", Content: SignatureContent, Panel: SignaturePanel, contentOverflow: "visible", appearance: (node: ReadonlyCanvasNode) => node.metadata?.storageKey || node.metadata?.content ? { background: "transparent", border: "none", bottomGradient: false } : { background: "fill", border: "normal", bottomGradient: true }, minimapColor: "#ec4899", keepAspectRatio: (node: ReadonlyCanvasNode) => !node.metadata?.freeResize, autoOpenPanel: true },
    { type: CanvasNodeType.Tags, title: "Tags", description: "Generate descriptive tags from an image", icon: <TagsIcon className={iconClass} />, connectionCreateTitle: "Generate tags", sidePanelFilter: "Tags", Content: TagsContent, contentOverflow: "visible", appearance: () => ({ background: "fill", border: "normal", bottomGradient: false }), minimapColor: "#06b6d4", hidePanel: true },
    { type: CanvasNodeType.Sketch, title: "Sketch", description: "Sketch wireframes and mock-ups", icon: <PencilLine className={iconClass} />, sidePanelFilter: "Sketches", Content: SketchContent, contentOverflow: "hidden", appearance: { background: "fill", border: "normal", bottomGradient: false }, minimapColor: "#0ea5e9", hidePanel: true },
    { type: CanvasNodeType.TextLayer, title: "Text Layer", description: "Place editable text over an image", icon: <Type className={iconClass} />, sidePanelFilter: "Text Layers", Content: TextLayerContent, Panel: TextLayerPanel, contentOverflow: "visible", appearance: () => ({ background: "fill", border: "normal", bottomGradient: false }), minimapColor: "#f43f5e", autoOpenPanel: true },
] satisfies Omit<CanvasNodeDefinition, "defaultSize">[]).map((def) => {
    const spec = NODE_SPECS[def.type];
    return { ...def, title: spec.title, defaultSize: { width: spec.width, height: spec.height }, defaultMetadata: spec.metadata };
});

let registered = false;
export function registerBuiltinNodes() {
    if (registered) return;
    registered = true;
    registerNodeDefinitions(BUILTIN_DEFINITIONS);
    registerBuiltinImageTools();
    registerBuiltinMediaTools();
    registerBuiltinNodeTools();
    registerBuiltinProcessingTools();
    registerBuiltinSignatureTools();
    registerBuiltinSketchTools();
    registerBuiltinTagsTools();
    registerBuiltinTextLayerTools();
    for (const kind of ["text", "image", "video", "audio"] as const) builtinPlugin.extensions.contribute(nodeResources, {
        id: `builtin:${kind}-resource`,
        value: { resolve: (node, slotId): CanvasNodeResource | null => {
            if (node.type !== kind) return null;
            if (slotId !== undefined) {
                if (kind !== "image") return null;
                const image = node.metadata?.images?.find((item) => item.id === slotId);
                return image?.storageKey || image?.content ? { kind, storageKey: image.storageKey, url: image.content } : null;
            }
            if (kind === "text") return node.metadata?.content || node.metadata?.prompt ? { kind, text: node.metadata.content || node.metadata.prompt } : null;
            return node.metadata?.storageKey || node.metadata?.content ? { kind, storageKey: node.metadata.storageKey, url: node.metadata.content } : null;
        } },
    });
    builtinPlugin.extensions.contribute(nodeResources, {
        id: "builtin:processing-resource",
        value: { resolve: (node, slotId): CanvasNodeResource | null => {
            if (node.type !== CanvasNodeType.Processing || slotId !== undefined) return null;
            return node.metadata?.storageKey || node.metadata?.content ? { kind: "image", storageKey: node.metadata.storageKey, url: node.metadata.content } : null;
        } },
    });
    builtinPlugin.extensions.contribute(nodeResources, {
        id: "builtin:signature-resource",
        value: { resolve: (node, slotId): CanvasNodeResource | null => {
            if (node.type !== CanvasNodeType.Signature || slotId !== undefined) return null;
            return node.metadata?.storageKey || node.metadata?.content ? { kind: "image", storageKey: node.metadata.storageKey, url: node.metadata.content } : null;
        } },
    });
    builtinPlugin.extensions.contribute(nodeResources, {
        id: "builtin:tags-resource",
        value: { resolve: (node, slotId): CanvasNodeResource | null => {
            if (node.type !== CanvasNodeType.Tags || slotId !== undefined) return null;
            const text = node.metadata?.content;
            return text ? { kind: "text", text } : null;
        } },
    });
    registerBuiltinTextTools();
}

function registerBuiltinTextTools() {
    const fontTool = (direction: "decrease" | "increase"): BuiltinToolEntry => [`${direction}-font`, (ctx) => {
        const decrease = direction === "decrease";
        const size = ctx.node.metadata?.fontSize || 14;
        return { title: decrease ? "Decrease font size" : "Increase font size", label: decrease ? "Smaller" : "Larger", icon: decrease ? <Minus className={iconClass} /> : <Plus className={iconClass} />, run: runNodeCommand(ctx, canvasApply, { ops: [{ type: "update_node", id: ctx.node.id, metadata: { fontSize: decrease ? Math.max(10, size - 2) : Math.min(32, size + 2) } }] }) };
    }];
    registerBuiltinToolGroup({
        prefix: "text",
        appliesTo: [CanvasNodeType.Text],
        tools: [
            ["save-asset", (ctx) => ({ title: "Add to My Assets", label: "Save asset", icon: <FolderPlus className={iconClass} />, run: () => hostActions.nodeSaveAsset({ nodeId: ctx.node.id }) })],
            fontTool("decrease"),
            fontTool("increase"),
        ],
    });
}
