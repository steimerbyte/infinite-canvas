import { useSyncExternalStore } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { toast } from "sonner";
import { Compass, Focus, HelpCircle, Maximize2, ScanSearch, Search } from "lucide-react";
import type { PluginMenu, PluginMenuItemContentProps } from "@infinite-canvas/plugin-sdk";
import { menus } from "@infinite-canvas/plugin-sdk/builtin";
import { PluginError } from "@infinite-canvas/shared/plugins";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import { builtinPlugin } from "@workbench/lib/plugins/registry";
import { hostActions, hostContext } from "@workbench/lib/canvas/host-actions";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";

function CanvasZoomScale({ ctx, canvas, theme, setZoom }: PluginMenuItemContentProps & { setZoom: (scale: number) => void }) {
    const scale = useSyncExternalStore(canvas.subscribe, canvas.getSnapshot).viewport.k;
    const failed = (error: unknown) => {
        console.error("[canvas] viewport controls", error);
        if (!ctx.signal.aborted && !canvas.signal.aborted && !(error instanceof PluginError && ["PLUGIN_INACTIVE", "PLUGIN_SCOPE_CLOSED", "PLUGIN_PROJECT_CHANGED"].includes(error.code))) toast.error("Unable to adjust the canvas view right now. Please try again.", workbenchMessageOptions.error);
    };
    return <>
        <Tooltip>
            <TooltipTrigger asChild data-canvas-no-zoom><input
                type="range"
                min="5"
                max="500"
                step="1"
                value={Math.round(scale * 100)}
                className="w-24"
                style={{ accentColor: theme.node.activeStroke }}
                onChange={(event) => { try { setZoom(Number(event.target.value) / 100); } catch (error) { failed(error); } }}
                aria-label="Zoom canvas in/out"
            /></TooltipTrigger>
            <TooltipContent side="top" className="z-[var(--z-popover)]" data-canvas-no-zoom>Zoom canvas in/out</TooltipContent>
        </Tooltip>
        <button
            type="button"
            className="w-10 cursor-pointer rounded-none px-1 text-right font-mono text-xs fd-nums text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)"
            aria-label="Reset zoom to 100%"
            title="Reset zoom to 100%"
            onClick={() => { try { setZoom(1); } catch (error) { failed(error); } }}
        >{Math.round(scale * 100)}%</button>
    </>;
}

export function registerCanvasZoomControls(session: CanvasSession, view: CanvasViewController, getShortcutsOpen: () => boolean) {
    const signal = AbortSignal.any([session.signal, view.scope.signal]);
    signal.throwIfAborted();
    if (view.scope.projectId !== session.projectId) throw new PluginError("PLUGIN_PROJECT_CHANGED");
    const setZoom = (scale: number) => view.setZoom(scale, hostContext(session).canvas!);
    const Scale = (props: PluginMenuItemContentProps) => <CanvasZoomScale {...props} setZoom={setZoom} />;
    const menu: PluginMenu = {
        id: "builtin:canvas-zoom-controls",
        locations: ["canvas.zoomControls"],
        transform: ({ canvas, items }) => {
            if (signal.aborted || canvas.projectId !== session.projectId) return items;
            const { miniMapOpen } = view.getSnapshot();
            const selectedIds = canvas.getSelectedIds();
            return [
                { id: "builtin:zoom:minimap", type: "action", title: miniMapOpen ? "Close minimap" : "Open minimap", active: miniMapOpen, icon: <Compass className="size-4" />, run: () => view.setMiniMap(!view.getSnapshot().miniMapOpen) },
                { id: "builtin:zoom:fit-all", type: "action", title: "Fit all", icon: <Maximize2 className="size-4" />, run: () => view.fitAll() },
                { id: "builtin:zoom:fit-selection", type: "action", title: "Fit selection", disabled: selectedIds.length === 0, icon: <ScanSearch className="size-4" />, run: () => view.fitSelection(selectedIds) },
                { id: "builtin:zoom:reset", type: "action", title: "Reset view", icon: <Focus className="size-4" />, run: () => view.resetView() },
                { id: "builtin:zoom:scale", type: "content", title: "Canvas zoom", Content: Scale },
                { id: "builtin:zoom:quick-open", type: "action", title: "Search nodes and commands", icon: <Search className="size-4" />, run: () => hostActions.canvasOpenQuickOpen() },
                { id: "builtin:zoom:shortcuts", type: "action", title: "Shortcuts", active: getShortcutsOpen(), icon: <HelpCircle className="size-4" />, run: () => hostActions.canvasOpenShortcuts() },
                ...items,
            ];
        },
    };
    const dispose = builtinPlugin.extensions.contribute(menus, { id: menu.id, value: menu });
    const release = () => {
        signal.removeEventListener("abort", release);
        dispose();
    };
    signal.addEventListener("abort", release, { once: true });
    if (signal.aborted) release();
    return release;
}
