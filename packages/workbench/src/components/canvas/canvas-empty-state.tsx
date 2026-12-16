import { Keyboard, Plus, Upload } from "lucide-react";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import type { Position } from "@infinite-canvas/shared/canvas/schema/canvas";

const buttonClass = "pointer-events-auto inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current dark:hover:bg-white/10";

export function CanvasEmptyState({ view, onAddNode, onUpload, onOpenShortcuts }: {
    view: CanvasViewController;
    onAddNode: (position: Position) => void;
    onUpload: (position: Position) => void;
    onOpenShortcuts: () => void;
}) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    return (
        <div className="pointer-events-none absolute inset-0 z-[var(--z-node)] flex items-center justify-center p-6">
            <div className="flex max-w-[420px] flex-col items-center gap-4 text-center">
                <div className="flex flex-col gap-1">
                    <h2 className="text-base font-semibold" style={{ color: theme.node.text }}>Start on a blank canvas</h2>
                    <p className="text-sm" style={{ color: theme.node.muted }}>Add a node or upload media to get going.</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1">
                    <button type="button" data-canvas-no-zoom className={buttonClass} style={{ color: theme.node.text }} onClick={() => onAddNode(view.getCenter())}>
                        <Plus className="size-4" aria-hidden />
                        Add node
                    </button>
                    <button type="button" data-canvas-no-zoom className={buttonClass} style={{ color: theme.node.text }} onClick={() => onUpload(view.getCenter())}>
                        <Upload className="size-4" aria-hidden />
                        Upload
                    </button>
                    <button type="button" data-canvas-no-zoom className={buttonClass} style={{ color: theme.node.text }} onClick={onOpenShortcuts}>
                        <Keyboard className="size-4" aria-hidden />
                        Shortcuts
                    </button>
                </div>
                <p className="text-xs" style={{ color: theme.node.muted }}>Drag to pan · Scroll to zoom · F to fit</p>
            </div>
        </div>
    );
}
