import { useLayoutEffect, useRef, useState } from "react";
import { Puzzle } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import type { PluginMenuItem } from "@infinite-canvas/plugin-sdk";

import { nodeBounds } from "@infinite-canvas/shared/canvas/ops/groups";
import { usePluginMenu } from "@workbench/hooks/use-plugin-menu";
import type { CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { ViewportTransform } from "@workbench/types/canvas";
import { clampFloatingPosition, floatingBounds, type ChromeInsets } from "@workbench/lib/canvas/floating-position";
import type { ViewportSize } from "@workbench/lib/canvas/view-geometry";

const SELECTION_PAD = 14;

export function CanvasSelectionToolbar({ nodes, viewport, showToolbar, viewportSize, chromeInsets }: {
    nodes: CanvasNodeData[];
    viewport: ViewportTransform;
    showToolbar: boolean;
    viewportSize: ViewportSize;
    chromeInsets?: ChromeInsets;
}) {
    const { items, theme, execute, renderItemContent } = usePluginMenu({ location: "canvas.selectionToolbar", nodeIds: nodes.map((node) => node.id) }, []);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const [toolbarSize, setToolbarSize] = useState<{ width: number; height: number } | null>(null);
    const showActions = showToolbar && items.length > 0 && nodes.length >= 2;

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
    }, [showActions]);

    if (nodes.length < 2) return null;

    const bounds = nodeBounds(nodes);
    const left = viewport.x + bounds.left * viewport.k - SELECTION_PAD;
    const top = viewport.y + bounds.top * viewport.k - SELECTION_PAD;
    const width = (bounds.right - bounds.left) * viewport.k + SELECTION_PAD * 2;
    const height = (bounds.bottom - bounds.top) * viewport.k + SELECTION_PAD * 2;

    let toolbarLeft = 0;
    let toolbarTop = 0;
    let positioned = false;
    if (toolbarSize) {
        const clamped = clampFloatingPosition(
            { left: left + width / 2 - toolbarSize.width / 2, top: top - 8 - toolbarSize.height },
            toolbarSize,
            floatingBounds(viewportSize, chromeInsets),
        );
        toolbarLeft = clamped.left;
        toolbarTop = clamped.top;
        positioned = true;
    }

    return (
        <>
            <svg className="pointer-events-none absolute z-[var(--z-selection-box)] overflow-visible" style={{ left, top, width, height }}>
                <rect
                    x={1}
                    y={1}
                    width={Math.max(width - 2, 0)}
                    height={Math.max(height - 2, 0)}
                    rx={0}
                    ry={0}
                    fill={theme.canvas.selectionFill}
                    stroke={theme.canvas.selectionStroke}
                    strokeOpacity={0.8}
                    strokeWidth={1.5}
                    strokeDasharray="6 4"
                    strokeLinecap="square"
                />
            </svg>
            {showActions ? (
                <div
                    ref={toolbarRef}
                    className="absolute z-[var(--z-selection-toolbar)] flex h-11 items-center overflow-visible rounded-none border border-border bg-popover text-[15px] text-popover-foreground"
                    style={{ left: toolbarLeft, top: toolbarTop, visibility: positioned ? "visible" : "hidden" }}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                >
                    <TooltipProvider delayDuration={200} skipDelayDuration={0}>{items.map((item) => item.type === "separator"
                        ? <div key={item.id} role="separator" className="mx-1 h-5 w-px bg-border" />
                        : item.type === "content" ? <div key={item.id} className="inline-flex min-w-0 items-center" data-canvas-content={item.id}>{renderItemContent(item)}</div>
                        : <SelectionAction key={item.id} item={item} onClick={() => execute(item)} />)}</TooltipProvider>
                </div>
            ) : null}
        </>
    );
}

function SelectionAction({ item, onClick }: { item: Extract<PluginMenuItem, { type: "action" }>; onClick: () => void }) {
    const label = item.tooltip ?? item.title;
    const button = <button type="button" className="group relative flex h-11 items-center whitespace-nowrap px-1.5 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring) disabled:pointer-events-none disabled:opacity-40" onClick={onClick} disabled={item.disabled} aria-label={label} aria-pressed={item.active} data-canvas-action={item.id}>
        <span className={`flex h-9 items-center gap-2 rounded-none px-2.5 text-label transition-colors duration-200 ease-[var(--ease-terminal)] group-hover:bg-(--fd-hover) group-hover:text-foreground group-aria-pressed:bg-highlight-soft group-aria-pressed:text-highlight [&>svg]:size-4 ${item.danger ? "text-error" : ""}`}>
            {item.icon ?? <Puzzle className="size-4" />}
            {item.showLabel !== false ? <span>{item.title}</span> : null}
        </span>
    </button>;
    return (
        <Tooltip>
            <TooltipTrigger asChild data-canvas-no-zoom>
                {item.disabled ? <span className="inline-flex shrink-0 cursor-not-allowed">{button}</span> : button}
            </TooltipTrigger>
            <TooltipContent side="top" className="z-[var(--z-popover)]" data-canvas-no-zoom>{label}</TooltipContent>
        </Tooltip>
    );
}
