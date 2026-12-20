import { Keyboard, Plus, Upload } from "lucide-react";
import { Eyebrow } from "@workbench/components/ui/functional/primitives";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import type { Position } from "@infinite-canvas/shared/canvas/schema/canvas";

const buttonClass = "pointer-events-auto inline-flex h-9 items-center gap-2 rounded-none px-3 text-sm font-medium text-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)";

export function CanvasEmptyState({ view, onAddNode, onUpload, onOpenShortcuts }: {
    view: CanvasViewController;
    onAddNode: (position: Position) => void;
    onUpload: (position: Position) => void;
    onOpenShortcuts: () => void;
}) {
    return (
        <div className="pointer-events-none absolute inset-0 z-[var(--z-node)] flex items-center justify-center p-6">
            <div className="flex max-w-[420px] flex-col items-center gap-4 text-center">
                <div className="flex flex-col items-center gap-2">
                    <Eyebrow>Blank canvas</Eyebrow>
                    <h2 className="fd-display text-2xl leading-tight text-foreground">Start on a blank canvas</h2>
                    <p className="text-sm text-muted-foreground">Add a node or upload media to get going.</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1">
                    <button type="button" data-canvas-no-zoom className={buttonClass} onClick={() => onAddNode(view.getCenter())}>
                        <Plus className="size-4" aria-hidden />
                        Add node
                    </button>
                    <button type="button" data-canvas-no-zoom className={buttonClass} onClick={() => onUpload(view.getCenter())}>
                        <Upload className="size-4" aria-hidden />
                        Upload
                    </button>
                    <button type="button" data-canvas-no-zoom className={buttonClass} onClick={onOpenShortcuts}>
                        <Keyboard className="size-4" aria-hidden />
                        Shortcuts
                    </button>
                </div>
                <p className="font-mono text-[11px] text-muted-foreground">Drag to pan · Scroll to zoom · F to fit</p>
            </div>
        </div>
    );
}
