import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import { registerCanvasZoomControls } from "./builtin-zoom-controls";
import { CanvasToolbarContent } from "./canvas-toolbar-content";

export function CanvasZoomControls({ session, view, shortcutsOpen }: { session: CanvasSession; view: CanvasViewController; shortcutsOpen: boolean }) {
    const shortcuts = useRef(shortcutsOpen);
    shortcuts.current = shortcutsOpen;
    useSyncExternalStore(view.subscribe, view.getSnapshot);
    useLayoutEffect(() => registerCanvasZoomControls(session, view, () => shortcuts.current), [session, view]);
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const dockStyle = { background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.item, boxShadow: theme.toolbar.shadow };

    return (
        <div className="pointer-events-auto max-w-full" data-canvas-zoom-controls onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
            <div className="thin-scrollbar flex h-14 max-w-full items-center gap-1 overflow-x-auto rounded-xl border px-2 shadow-lg backdrop-blur [&_[data-canvas-content]]:gap-1" style={dockStyle}>
                <CanvasToolbarContent target={{ location: "canvas.zoomControls" }} items={[]} showLabels={false} />
            </div>
        </div>
    );
}
