import { assetKindLabels } from "@workbench/constant/labels";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CanvasDialog } from "./canvas-dialog";
import { CanvasSegments } from "./canvas-segments";
import { Ellipsis } from "lucide-react";

import { canvasThemes } from "@workbench/lib/canvas-theme";
import { getNodeDefinition, readNodeResource } from "@workbench/lib/canvas/node-registry";
import { formatBytes, getDataUrlByteSize } from "@workbench/lib/image-utils";
import { normalizeImageTransform, transformDimensions } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { nodeImageTransform } from "./oriented-image";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { CanvasNodeType, type CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import { type ViewportTransform } from "@workbench/types/canvas";
import { clampFloatingPosition, flipFloatingY, floatingBounds, FLOATING_VIEWPORT_MARGIN, type ChromeInsets } from "@workbench/lib/canvas/floating-position";
import type { ViewportSize } from "@workbench/lib/canvas/view-geometry";
import type { CanvasNodeToolbarItem, PluginMenuItem } from "@infinite-canvas/plugin-sdk";
import { CanvasToolbarContent } from "./canvas-toolbar-content";
import { ImageToolSettingsModal } from "./canvas-image-toolbar-settings-modal";
import { IMAGE_TOOLBAR_PREFERENCES_KEY, isImageToolbarToolVisible, type ImageToolbarPreferences } from "./canvas-image-toolbar-preferences";

type CanvasNodeHoverToolbarProps = {
    node: CanvasNodeData | null;
    viewport: ViewportTransform;
    viewportSize: ViewportSize;
    chromeInsets?: ChromeInsets;
    onKeep?: (nodeId: string) => void;
    onLeave?: () => void;
    extraTools?: CanvasNodeToolbarItem[];
};

export function CanvasNodeHoverToolbar({ node, viewport, viewportSize, chromeInsets, onKeep, onLeave, extraTools = [] }: CanvasNodeHoverToolbarProps) {
    const [preferences, setPreferences] = useState<ImageToolbarPreferences>(() => {
        const stored = window.localStorage.getItem(IMAGE_TOOLBAR_PREFERENCES_KEY);
        return stored ? JSON.parse(stored) : { visibility: {}, showLabels: false };
    });
    const [draftPreferences, setDraftPreferences] = useState(preferences);
    const [imageToolSettingsOpen, setImageToolSettingsOpen] = useState(false);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const toolbarRef = useRef<HTMLDivElement>(null);
    const [toolbarSize, setToolbarSize] = useState<{ width: number; height: number } | null>(null);

    useEffect(() => {
        setImageToolSettingsOpen(false);
    }, [node?.id]);

    useLayoutEffect(() => {
        const element = toolbarRef.current;
        if (!element) return;
        const measure = () => {
            const rect = element.getBoundingClientRect();
            setToolbarSize((current) => current && current.width === rect.width && current.height === rect.height ? current : { width: rect.width, height: rect.height });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [node?.id]);

    if (!node) return null;

    const activeNode = node;
    const bounds = floatingBounds(viewportSize, chromeInsets);
    const nodeLeft = viewport.x + node.position.x * viewport.k;
    const nodeTop = viewport.y + node.position.y * viewport.k;
    const nodeWidth = node.width * viewport.k;
    const nodeHeight = node.height * viewport.k;
    // Fallback keeps overlay measurements sane until the first ResizeObserver/layout pass (toolbar is h-12) while staying hidden.
    let left = nodeLeft + nodeWidth / 2;
    let top = nodeTop - 14 - 48;
    let positioned = false;
    if (toolbarSize) {
        const centeredLeft = nodeLeft + nodeWidth / 2 - toolbarSize.width / 2;
        const aboveTop = nodeTop - 14 - toolbarSize.height;
        const belowTop = nodeTop + nodeHeight + 14;
        const rawTop = flipFloatingY(aboveTop, belowTop, bounds.top + FLOATING_VIEWPORT_MARGIN);
        const clamped = clampFloatingPosition({ left: centeredLeft, top: rawTop }, toolbarSize, bounds);
        left = clamped.left;
        top = clamped.top;
        positioned = true;
    }
    const isImage = node.type === CanvasNodeType.Image;
    const hasImage = isImage && readNodeResource(node, "render")?.kind === "image";

    function openImageToolSettings() {
        onKeep?.(activeNode.id);
        setDraftPreferences(preferences);
        setImageToolSettingsOpen(true);
    }

    const toolbarTools: PluginMenuItem[] = [
        ...extraTools.map((tool): PluginMenuItem => ({ id: tool.id, type: "action", title: tool.label, tooltip: tool.title, icon: tool.icon, active: tool.active, danger: tool.danger, disabled: tool.disabled, hidden: isImage && !isImageToolbarToolVisible(tool, preferences.visibility), run: tool.onClick })),
        { id: "builtin:more", type: "action", title: "More", tooltip: "Configure quick tools", icon: <Ellipsis />, hidden: !hasImage, active: imageToolSettingsOpen, run: openImageToolSettings },
    ];

    const closeImageToolSettings = () => {
        setImageToolSettingsOpen(false);
        onLeave?.();
    };

    const setDraftImageToolVisible = (id: string, visible: boolean) => {
        setDraftPreferences((current) => ({ ...current, visibility: { ...current.visibility, [id]: visible } }));
    };

    const saveImageToolSettings = () => {
        setPreferences(draftPreferences);
        window.localStorage.setItem(IMAGE_TOOLBAR_PREFERENCES_KEY, JSON.stringify(draftPreferences));
        closeImageToolSettings();
    };

    return (
        <>
            <div
                ref={toolbarRef}
                className="absolute z-[var(--z-node-toolbar)] flex h-12 items-center overflow-visible rounded-[18px] border text-[15px] shadow-lg"
                data-node-toolbar={node.id}
                style={{ left, top, visibility: positioned ? "visible" : "hidden", background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                onMouseEnter={() => onKeep?.(node.id)}
                onMouseLeave={() => {
                    if (!imageToolSettingsOpen) onLeave?.();
                }}
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
            >
                <CanvasToolbarContent target={{ location: "canvas.nodeToolbar", nodeId: node.id }} items={toolbarTools} showLabels={!isImage || preferences.showLabels} />
            </div>
            {isImage ? (
                <ImageToolSettingsModal
                    open={imageToolSettingsOpen}
                    tools={extraTools}
                    visibility={draftPreferences.visibility}
                    showLabels={draftPreferences.showLabels}
                    onToggle={setDraftImageToolVisible}
                    onShowLabelsChange={(showLabels) => setDraftPreferences((current) => ({ ...current, showLabels }))}
                    onCancel={closeImageToolSettings}
                    onSave={saveImageToolSettings}
                />
            ) : null}
        </>
    );
}

export function CanvasNodeInfoModal({ node, open, onClose }: { node: CanvasNodeData | null; open: boolean; onClose: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    const [view, setView] = useState<"info" | "json">("info");
    const imageBytes = node?.type === CanvasNodeType.Image && node.metadata?.content ? getDataUrlByteSize(node.metadata.content) : 0;
    const batchCount = node?.type === CanvasNodeType.Image ? node.metadata?.images?.length || 0 : 0;
    const transform = node ? nodeImageTransform(node) : undefined;
    const naturalWidth = node?.metadata?.naturalWidth ?? 0;
    const naturalHeight = node?.metadata?.naturalHeight ?? 0;
    const dimensions = naturalWidth > 0 && naturalHeight > 0 ? transformDimensions(naturalWidth, naturalHeight, transform) : null;
    const mimeType = node?.metadata?.mimeType;
    const fileBytes = node?.metadata?.bytes || imageBytes;
    const transformLabel = transform ? describeImageTransform(transform) : "";
    const model = node?.metadata?.model;
    const json = useMemo(() => {
        if (!node) return "";
        return JSON.stringify(
            node,
            (key, value) => {
                if (key === "content" && typeof value === "string" && value.startsWith("data:image/")) {
                    return "[base64 image]";
                }
                return value;
            },
            2,
        );
    }, [node]);

    useEffect(() => {
        if (open) setView("info");
    }, [node?.id, open]);

    return (
        <CanvasDialog title="Node Info" hideTitle width={520} open={open && Boolean(node)} onClose={onClose}>
            <div className="mb-2 flex items-center justify-between gap-4 pr-12">
                <h2 className="text-base font-semibold">Node Info</h2>
                <CanvasSegments<"info" | "json"> label="Info view" compact value={view} onChange={setView}
                    options={[{ label: "Info", value: "info" }, { label: "JSON", value: "json" }]} />
            </div>
            {node ? (
                <div className="h-[56vh] min-h-[360px] select-text text-sm" data-canvas-shortcuts-ignore>
                    {view === "info" ? (
                        <div className="thin-scrollbar h-full space-y-3 overflow-auto pr-1">
                            <InfoRow label="ID" value={node.id} />
                            <InfoRow label="Name" value={node.title || "Untitled node"} />
                            <InfoRow label="Type" value={node.type === CanvasNodeType.Group ? "Group" : [CanvasNodeType.Image, CanvasNodeType.Video, CanvasNodeType.Audio, CanvasNodeType.Text].includes(node.type as CanvasNodeType) ? assetKindLabels[node.type] : getNodeDefinition(node.type)?.title || node.type} />
                            <InfoRow label="Size" value={`${Math.round(node.width)} x ${Math.round(node.height)}`} />
                            <InfoRow label="Position" value={`${Math.round(node.position.x)}, ${Math.round(node.position.y)}`} />
                            <InfoRow label="Status" value={node.metadata?.status || "idle"} />
                            {batchCount > 1 ? <InfoRow label="Image group" value={`${batchCount} image${batchCount === 1 ? "" : "s"}`} /> : null}
                            {node.metadata?.prompt ? <InfoRow label="Prompt" value={node.metadata.prompt} /> : null}
                            {node.metadata?.webVideoTask ? <InfoRow label="Task ID" value={node.metadata.webVideoTask.id} /> : null}
                            {dimensions ? <InfoRow label="Image dimensions" value={`${Math.round(dimensions.width)} x ${Math.round(dimensions.height)}`} /> : null}
                            {mimeType ? <InfoRow label="Format" value={mimeType} /> : null}
                            {fileBytes > 0 ? <InfoRow label="File size" value={formatBytes(fileBytes)} /> : null}
                            {transformLabel ? <InfoRow label="Transform" value={transformLabel} /> : null}
                            {model ? <InfoRow label="Model" value={model} /> : null}
                            {node.metadata?.errorDetails ? (
                                <div className="rounded-lg border p-3" style={{ borderColor: theme.node.stroke, color: theme.status.error }}>
                                    {node.metadata.errorDetails}
                                </div>
                            ) : null}
                        </div>
                    ) : (
                        <pre className="thin-scrollbar h-full overflow-auto rounded-lg border p-3 text-xs leading-5" style={{ background: theme.node.fill, borderColor: theme.node.stroke, color: theme.node.text }}>
                            {json}
                        </pre>
                    )}
                </div>
            ) : null}
        </CanvasDialog>
    );
}

function describeImageTransform(transform: Partial<ImageTransform>) {
    const { rotate, flipH } = normalizeImageTransform(transform);
    const parts: string[] = [];
    if (rotate) parts.push(`Rotate ${rotate}°`);
    if (flipH) parts.push("Flip H");
    return parts.join(" · ");
}

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
    return (
        <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-3">
            <span className="opacity-50">{label}</span>
            <span className="min-w-0 whitespace-pre-wrap break-words">{value}</span>
        </div>
    );
}
