import type { CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import type { ViewportSize } from "@workbench/lib/canvas/view-geometry";
import type { ViewportTransform } from "@workbench/types/canvas";
import { CanvasToolbar } from "./canvas-toolbar";
import { CanvasZoomControls } from "./canvas-zoom-controls";
import { Minimap } from "./canvas-mini-map";

export function CanvasBottomChrome({ session, view, nodes, viewport, viewportSize, miniMapOpen, shortcutsOpen, onViewportChange }: {
    session: CanvasSession;
    view: CanvasViewController;
    nodes: CanvasNodeData[];
    viewport: ViewportTransform;
    viewportSize: ViewportSize;
    miniMapOpen: boolean;
    shortcutsOpen: boolean;
    onViewportChange: (viewport: ViewportTransform) => void;
}) {
    return (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[var(--z-canvas-chrome)] flex max-w-full flex-wrap items-end gap-4 p-5">
            <div className="pointer-events-none flex min-w-0 max-w-full flex-col gap-4">
                {miniMapOpen ? <Minimap nodes={nodes} viewport={viewport} viewportSize={viewportSize} onViewportChange={onViewportChange} /> : null}
                <CanvasZoomControls session={session} view={view} shortcutsOpen={shortcutsOpen} />
            </div>
            <CanvasToolbar session={session} view={view} />
        </div>
    );
}
