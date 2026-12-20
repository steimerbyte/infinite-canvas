import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import { registerCanvasZoomControls } from "./builtin-zoom-controls";
import { CanvasToolbarContent } from "./canvas-toolbar-content";

export function CanvasZoomControls({ session, view, shortcutsOpen }: { session: CanvasSession; view: CanvasViewController; shortcutsOpen: boolean }) {
    const shortcuts = useRef(shortcutsOpen);
    shortcuts.current = shortcutsOpen;
    useSyncExternalStore(view.subscribe, view.getSnapshot);
    useLayoutEffect(() => registerCanvasZoomControls(session, view, () => shortcuts.current), [session, view]);
    return (
        <div className="pointer-events-auto max-w-full" data-canvas-zoom-controls onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
            <div className="thin-scrollbar flex h-12 max-w-full items-center gap-0.5 overflow-x-auto px-1 [&_[data-canvas-content]]:gap-1">
                <CanvasToolbarContent target={{ location: "canvas.zoomControls" }} items={[]} showLabels={false} />
            </div>
        </div>
    );
}
