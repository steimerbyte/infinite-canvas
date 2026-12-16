import { useCallback, useMemo, useRef, useState } from "react";

import { canvasThemes } from "@workbench/lib/canvas-theme";
import { getNodeDefinition } from "@workbench/lib/canvas/node-registry";
import { minimapWorldBounds } from "@workbench/lib/canvas/view-geometry";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { type CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import { type ViewportTransform } from "@workbench/types/canvas";

export function Minimap({ nodes, viewport, viewportSize, onViewportChange }: { nodes: CanvasNodeData[]; viewport: ViewportTransform; viewportSize: { width: number; height: number }; onViewportChange: (viewport: ViewportTransform) => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const containerRef = useRef<HTMLDivElement>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const width = 240;
    const height = 160;

    const { worldBounds, scale, offset } = useMemo(() => {
        const bounds = minimapWorldBounds(nodes, viewport, viewportSize);
        const boundsWidth = Math.max(bounds.w, 1);
        const boundsHeight = Math.max(bounds.h, 1);
        const nextScale = Math.min(width / boundsWidth, height / boundsHeight);
        const mapContentW = boundsWidth * nextScale;
        const mapContentH = boundsHeight * nextScale;

        return {
            worldBounds: bounds,
            scale: nextScale,
            offset: { x: (width - mapContentW) / 2, y: (height - mapContentH) / 2 },
        };
    }, [nodes, viewport.k, viewport.x, viewport.y, viewportSize.height, viewportSize.width]);

    const toMinimap = useCallback(
        (worldX: number, worldY: number) => {
            return {
                x: (worldX - worldBounds.x) * scale + offset.x,
                y: (worldY - worldBounds.y) * scale + offset.y,
            };
        },
        [offset.x, offset.y, scale, worldBounds.x, worldBounds.y],
    );

    const toWorld = useCallback(
        (minimapX: number, minimapY: number) => {
            return {
                x: (minimapX - offset.x) / scale + worldBounds.x,
                y: (minimapY - offset.y) / scale + worldBounds.y,
            };
        },
        [offset.x, offset.y, scale, worldBounds.x, worldBounds.y],
    );

    const viewportRect = useMemo(() => {
        const vx = -viewport.x / viewport.k;
        const vy = -viewport.y / viewport.k;
        const vw = viewportSize.width / viewport.k;
        const vh = viewportSize.height / viewport.k;
        const p1 = toMinimap(vx, vy);
        const p2 = toMinimap(vx + vw, vy + vh);

        return {
            x: p1.x,
            y: p1.y,
            w: Math.max(p2.x - p1.x, 4),
            h: Math.max(p2.y - p1.y, 4),
        };
    }, [toMinimap, viewport.k, viewport.x, viewport.y, viewportSize.height, viewportSize.width]);

    const updateViewportFromEvent = (event: React.PointerEvent) => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;

        const world = toWorld(event.clientX - rect.left, event.clientY - rect.top);
        onViewportChange({
            x: viewportSize.width / 2 - world.x * viewport.k,
            y: viewportSize.height / 2 - world.y * viewport.k,
            k: viewport.k,
        });
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === "Home") {
            event.preventDefault();
            const centerX = worldBounds.x + worldBounds.w / 2;
            const centerY = worldBounds.y + worldBounds.h / 2;
            onViewportChange({
                x: viewportSize.width / 2 - centerX * viewport.k,
                y: viewportSize.height / 2 - centerY * viewport.k,
                k: viewport.k,
            });
            return;
        }
        let x = viewport.x;
        let y = viewport.y;
        if (event.key === "ArrowLeft") x += viewportSize.width * 0.1;
        else if (event.key === "ArrowRight") x -= viewportSize.width * 0.1;
        else if (event.key === "ArrowUp") y += viewportSize.height * 0.1;
        else if (event.key === "ArrowDown") y -= viewportSize.height * 0.1;
        else return;
        event.preventDefault();
        onViewportChange({ x, y, k: viewport.k });
    };

    return (
        <div
            ref={rootRef}
            role="group"
            aria-label="Canvas minimap"
            tabIndex={0}
            onKeyDown={handleKeyDown}
            data-canvas-minimap
            className="pointer-events-auto relative max-w-full overflow-hidden rounded-lg border shadow-2xl backdrop-blur-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{ width, height, background: theme.toolbar.panel, borderColor: theme.toolbar.border, outlineColor: theme.node.activeStroke }}
        >
            <div
                ref={containerRef}
                className="relative h-full w-full cursor-crosshair"
                onPointerDown={(event) => {
                    event.preventDefault();
                    rootRef.current?.focus({ preventScroll: true });
                    event.currentTarget.setPointerCapture(event.pointerId);
                    setIsDragging(true);
                    updateViewportFromEvent(event);
                }}
                onPointerMove={(event) => {
                    if (isDragging) updateViewportFromEvent(event);
                }}
                onPointerUp={() => setIsDragging(false)}
                onPointerLeave={() => setIsDragging(false)}
            >
                {nodes.map((node) => {
                    const pos = toMinimap(node.position.x, node.position.y);
                    const color = getNodeDefinition(node.type)?.minimapColor || theme.node.muted;
                    return (
                        <div
                            key={node.id}
                            className="absolute rounded-[1px]"
                            style={{
                                left: pos.x,
                                top: pos.y,
                                width: Math.max(node.width * scale, 2),
                                height: Math.max(node.height * scale, 2),
                                backgroundColor: color,
                                opacity: 0.8,
                            }}
                        />
                    );
                })}
                <div className="pointer-events-none absolute border" style={{ left: viewportRect.x, top: viewportRect.y, width: viewportRect.w, height: viewportRect.h, borderColor: theme.node.activeStroke, background: `color-mix(in srgb, ${theme.node.activeStroke} 9%, transparent)` }} />
            </div>
        </div>
    );
}
