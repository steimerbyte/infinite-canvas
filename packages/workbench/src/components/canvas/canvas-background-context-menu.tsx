import { ClipboardPaste, Compass, Focus, Maximize2, Plus, SquareDashedMousePointer } from "lucide-react";
import type { PluginMenuItem } from "@infinite-canvas/plugin-sdk";
import type { Position } from "@infinite-canvas/shared/canvas/schema/canvas";
import { CanvasMenuContent } from "./canvas-menu-content";
import { CanvasContextMenuShell } from "./canvas-context-menu";

export function CanvasBackgroundContextMenu({
    menu,
    miniMapOpen,
    onAddNodeHere,
    onPaste,
    onSelectAll,
    onFitAll,
    onResetView,
    onToggleMinimap,
    onClose,
}: {
    menu: { x: number; y: number; world: Position };
    miniMapOpen: boolean;
    onAddNodeHere: (position: Position) => void;
    onPaste: (position: Position) => void;
    onSelectAll: () => void;
    onFitAll: () => void;
    onResetView: () => void;
    onToggleMinimap: () => void;
    onClose: () => void;
}) {
    const items: PluginMenuItem[] = [
        { id: "builtin:background:add-node", type: "action", title: "Add node here", icon: <Plus className="size-4" />, run: () => onAddNodeHere(menu.world) },
        { id: "builtin:background:paste", type: "action", title: "Paste", icon: <ClipboardPaste className="size-4" />, run: () => onPaste(menu.world) },
        { id: "builtin:background:separator", type: "separator" },
        { id: "builtin:background:select-all", type: "action", title: "Select all", icon: <SquareDashedMousePointer className="size-4" />, run: onSelectAll },
        { id: "builtin:background:fit-all", type: "action", title: "Fit all", icon: <Maximize2 className="size-4" />, run: onFitAll },
        { id: "builtin:background:reset-view", type: "action", title: "Reset view", icon: <Focus className="size-4" />, run: onResetView },
        { id: "builtin:background:toggle-minimap", type: "action", title: "Toggle minimap", active: miniMapOpen, icon: <Compass className="size-4" />, run: onToggleMinimap },
    ];
    return (
        <CanvasContextMenuShell x={menu.x} y={menu.y} label="Canvas actions" resetKey="canvas" onClose={onClose}>
            <CanvasMenuContent
                itemRole="menuitem"
                target={{ location: "canvas.backgroundContext", position: { x: menu.x, y: menu.y } }}
                items={items}
                onClose={onClose}
            />
        </CanvasContextMenuShell>
    );
}
