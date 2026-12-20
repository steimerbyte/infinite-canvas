import { useLayoutEffect } from "react";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import { bindHostActions } from "@workbench/lib/canvas/host-actions";
import { CanvasDialog } from "./canvas-dialog";
import { CanvasTopBar } from "./canvas-top-bar";

const shortcuts = [
    { keys: ["Drag"], value: "Pan (Pan tool) or box-select (Multi-select)" },
    { keys: ["Ctrl / Space", "Drag"], value: "Temporarily switch pan / box-select" },
    { keys: ["Scroll wheel"], value: "Zoom canvas" },
    { keys: ["Zoom slider"], value: "Adjust zoom precisely" },
    { keys: ["100%"], value: "Reset zoom to 100%" },
    { keys: ["Reset view"], value: "Reset zoom and centering" },
    { keys: ["Shift / Ctrl / Cmd", "Click"], value: "Add or remove node from selection" },
    { keys: ["Ctrl / Cmd", "A"], value: "Select all nodes" },
    { keys: ["Ctrl / Cmd", "C / V"], value: "Copy / paste nodes, or paste clipboard text/images" },
    { keys: ["Ctrl / Cmd", "D"], value: "Duplicate selection" },
    { keys: ["Ctrl / Cmd", "G"], value: "Group selected nodes" },
    { keys: ["Ctrl / Cmd", "Shift", "G"], value: "Ungroup selected groups" },
    { keys: ["Ctrl / Cmd", "Z"], value: "Undo" },
    { keys: ["Ctrl / Cmd", "Shift", "Z"], value: "Redo" },
    { keys: ["Ctrl / Cmd", "Y"], value: "Redo" },
    { keys: ["Delete / Backspace"], value: "Delete selection" },
    { keys: ["F"], value: "Fit all nodes" },
    { keys: ["Shift", "F"], value: "Fit selection" },
    { keys: ["Ctrl / Cmd", "K"], value: "Search nodes and commands" },
    { keys: ["/"], value: "Search nodes and commands" },
    { keys: ["Esc"], value: "Deselect, exit multi-select, and close overlays" },
    { keys: ["Double-click empty canvas"], value: "Open create node menu" },
    { keys: ["Drop image/video/audio"], value: "Upload to canvas" },
];

export function CanvasChrome({ session, view, shortcutsOpen, onShortcutsOpenChange }: {
    session: CanvasSession;
    view: CanvasViewController;
    shortcutsOpen: boolean;
    onShortcutsOpenChange: (open: boolean) => void;
}) {
    useLayoutEffect(() => bindHostActions(session, { canvasOpenShortcuts: () => onShortcutsOpenChange(true) }), [session, onShortcutsOpenChange]);

    return <>
        <CanvasTopBar canvasScope={view.scope} />
        <CanvasDialog title="Shortcuts" width={520} open={shortcutsOpen} onClose={() => onShortcutsOpenChange(false)}>
            <div className="thin-scrollbar mt-2 max-h-[60vh] divide-y divide-border overflow-y-auto border-t border-border text-sm">
                {shortcuts.map(({ keys, value }) => <div key={keys.join("+")} className="grid grid-cols-[minmax(0,1fr)_160px] items-center gap-6 py-2">
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {keys.map((key, index) => <span key={key} className="flex items-center gap-1.5">
                            {index ? <span className="fd-micro text-faint">+</span> : null}
                            <kbd className="min-w-9 border border-border bg-well px-2.5 py-1 text-center font-mono text-[11px] leading-none text-foreground">{key}</kbd>
                        </span>)}
                    </span>
                    <span className="text-right text-sm text-muted-foreground">{value}</span>
                </div>)}
            </div>
        </CanvasDialog>
    </>;
}
