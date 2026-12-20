import { useRef, useState } from "react";
import { Image as ImageIcon, Video } from "lucide-react";
import type { ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { transformDimensions } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { fitNodeSize } from "@workbench/lib/canvas/canvas-node-size";
import { hasNodeMedia } from "@workbench/lib/media-source";
import { useImageDisplaySource } from "@workbench/hooks/use-image-display-source";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { OrientedImage, nodeImageTransform } from "./oriented-image";

export function CanvasHoverPreview({ node, size }: { node: ReadonlyCanvasNode | null; size: { width: number; height: number } }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const [failedDisplayUrl, setFailedDisplayUrl] = useState<string | null>(null);
    const media = node && (node.type === CanvasNodeType.Image || node.type === CanvasNodeType.Video) && hasNodeMedia(node) ? node : null;
    const imageMedia = media?.type === CanvasNodeType.Image ? media : null;
    const storageKey = imageMedia?.metadata?.storageKey;
    const naturalWidth = media?.metadata?.naturalWidth || media?.width || 1;
    const naturalHeight = media?.metadata?.naturalHeight || media?.height || 1;
    const transform = imageMedia ? nodeImageTransform(imageMedia) : undefined;
    const orientedSize = transformDimensions(naturalWidth, naturalHeight, transform);
    const previewSize = fitNodeSize(orientedSize.width, orientedSize.height, size.width * 0.9, size.height * 0.9);
    // Same tier selection as the canvas node, in screen pixels (viewport k = 1, max 90% of the hover surface).
    const display = useImageDisplaySource({
        storageKey,
        enabled: Boolean(imageMedia && storageKey),
        nodeSize: media ? previewSize : { width: 1, height: 1 },
        naturalSize: media?.metadata?.naturalWidth && media?.metadata?.naturalHeight ? orientedSize : undefined,
        mimeType: imageMedia?.metadata?.mimeType,
        viewportK: 1,
        visible: Boolean(media),
    });
    const retainedPreviewRef = useRef<{ video: boolean; src?: string; displaySrc?: string; title: string; width: number; height: number; naturalWidth?: number; naturalHeight?: number; transform?: Partial<ImageTransform> } | null>(null);
    // Keep the last frame when collapsing so the existing opacity and scale animations finish cleanly.
    if (media) {
        retainedPreviewRef.current = {
            video: media.type === CanvasNodeType.Video,
            src: display.previewUrl,
            displaySrc: display.displayUrl,
            title: media.title,
            ...previewSize,
            naturalWidth: media.metadata?.naturalWidth,
            naturalHeight: media.metadata?.naturalHeight,
            transform,
        };
    }
    const retained = retainedPreviewRef.current;
    const Placeholder = retained?.video ? Video : ImageIcon;
    return (
        <div
            className="pointer-events-none absolute inset-0 z-[var(--z-hover-preview)] flex items-center justify-center transition-opacity duration-200 ease-[var(--ease-terminal)] motion-reduce:transition-none"
            style={{ background: `color-mix(in srgb, ${theme.canvas.background} 76%, transparent)`, opacity: media ? 1 : 0 }}
        >
            <div
                className="flex flex-col overflow-hidden rounded-none border border-border bg-popover text-popover-foreground shadow-popup transition-transform duration-200 ease-[var(--ease-terminal)] motion-reduce:transition-none"
                style={{ transform: media ? "scale(1)" : "scale(0.95)" }}
            >
                {retained ? (
                    <>
                        <div className="max-w-full truncate px-3.5 py-2 text-sm font-medium text-popover-foreground">
                            {retained.title || (retained.video ? "Video" : "Image")}
                        </div>
                        <div className="relative overflow-hidden" style={{ width: retained.width, height: retained.height }}>
                            {retained.src && retained.src !== failedUrl ? (
                                <OrientedImage
                                    src={retained.src}
                                    alt={retained.title}
                                    decoding="async"
                                    width={retained.naturalWidth}
                                    height={retained.naturalHeight}
                                    draggable={false}
                                    transform={retained.transform}
                                    box={{ width: retained.width, height: retained.height }}
                                    onDragStart={(event) => event.preventDefault()}
                                    className="size-full object-contain"
                                    onError={() => setFailedUrl(retained.src!)}
                                />
                            ) : (
                                <div className="flex size-full flex-col items-center justify-center gap-2 text-muted-foreground">
                                    <Placeholder className="size-8" />
                                    <span className="text-sm">No preview</span>
                                </div>
                            )}
                            {retained.displaySrc && retained.displaySrc !== failedDisplayUrl ? (
                                <OrientedImage
                                    src={retained.displaySrc}
                                    alt=""
                                    aria-hidden="true"
                                    decoding="async"
                                    width={retained.naturalWidth}
                                    height={retained.naturalHeight}
                                    draggable={false}
                                    transform={retained.transform}
                                    box={{ width: retained.width, height: retained.height }}
                                    onDragStart={(event) => event.preventDefault()}
                                    className="pointer-events-none absolute inset-0 block size-full object-contain"
                                    onError={() => setFailedDisplayUrl(retained.displaySrc!)}
                                />
                            ) : null}
                        </div>
                    </>
                ) : null}
            </div>
        </div>
    );
}
