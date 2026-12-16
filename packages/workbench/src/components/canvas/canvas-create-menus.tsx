import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, Puzzle } from "lucide-react";
import { getNodePluginId, listNodeDefinitions } from "@workbench/lib/canvas/node-registry";

import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { CanvasMenuContent } from "./canvas-menu-content";
import type { Position } from "@infinite-canvas/shared/canvas/schema/canvas";
import { type ConnectionHandle } from "@workbench/types/canvas";

export type PendingConnectionCreate = {
    connection: ConnectionHandle;
    position: Position;
};

function useCanvasMenuBehavior(onClose: () => void) {
    const containerRef = useRef<HTMLDivElement>(null);
    const previousFocusRef = useRef<HTMLElement | null>(null);
    useEffect(() => {
        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        containerRef.current?.focus({ preventScroll: true });
        return () => {
            const previous = previousFocusRef.current;
            if (previous?.isConnected) previous.focus({ preventScroll: true });
        };
    }, []);
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            onClose();
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [onClose]);
    const handleMenuKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled])"));
        if (!items.length) return;
        const currentIndex = items.indexOf(document.activeElement as HTMLElement);
        let nextIndex: number | null = null;
        if (event.key === "ArrowDown") nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
        else if (event.key === "ArrowUp") nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = items.length - 1;
        if (nextIndex === null) return;
        event.preventDefault();
        items[nextIndex]?.focus();
    }, []);
    return { containerRef, handleMenuKeyDown };
}

export function ConnectionCreateMenu({ pending, scale = 1, onClose }: { pending: PendingConnectionCreate; scale?: number; onClose: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const { containerRef, handleMenuKeyDown } = useCanvasMenuBehavior(onClose);

    return (
        <div
            ref={containerRef}
            role="menu"
            aria-label="Generate using this node"
            tabIndex={-1}
            className="absolute z-[var(--z-create-menu)] w-[240px] rounded-xl border p-1.5 shadow-lg backdrop-blur outline-none"
            data-connection-create-menu
            style={{ left: pending.position.x, top: pending.position.y, transform: `scale(${1 / scale})`, transformOrigin: "top left", background: theme.node.panel, borderColor: theme.node.stroke, color: theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={handleMenuKeyDown}
        >
            <CanvasMenuContent
                title="Generate using this node"
                itemRole="menuitem"
                target={{ location: "canvas.connectionCreate", position: pending.position, ...pending.connection }}
                items={[]}
                onClose={onClose}
            />
        </div>
    );
}

export function NodeCreateMenu({ position, scale = 1, onClose }: { position: Position; scale?: number; onClose: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    const menuRef = useRef<HTMLDivElement>(null);
    const rowRef = useRef<HTMLButtonElement>(null);
    const { containerRef, handleMenuKeyDown } = useCanvasMenuBehavior(onClose);
    const [extensions, setExtensions] = useState(false);
    const [flyoutBottom, setFlyoutBottom] = useState(0);
    const [shift, setShift] = useState({ x: 0, y: 0 });
    // When the menu nears the screen edge, move it back into view as a whole, reserving toolbar height at the bottom and including the side panel width when it is open.
    useLayoutEffect(() => {
        const menu = menuRef.current;
        if (!menu) return;
        const rect = menu.getBoundingClientRect();
        const screenPerPixel = rect.height / menu.offsetHeight;
        const localToScreen = screenPerPixel * scale;
        // Reset the existing offset before measuring so repeated runs are idempotent.
        const top = rect.top - shift.y * localToScreen;
        const bottom = rect.bottom - shift.y * localToScreen;
        const right = rect.right - shift.x * localToScreen + (extensions ? 248 * screenPerPixel : 0);
        const dx = Math.min(0, window.innerWidth - 12 - right);
        const dy = Math.max(12 - top, Math.min(0, window.innerHeight - 96 - bottom));
        setShift({ x: dx / localToScreen, y: dy / localToScreen });
    }, [position, extensions, scale]);
    // Align the right panel's bottom edge with the bottom edge of the "Extensions" entry.
    useLayoutEffect(() => {
        const row = rowRef.current;
        const menu = menuRef.current;
        if (extensions && row && menu) setFlyoutBottom(menu.offsetHeight - row.offsetTop - row.offsetHeight);
    }, [extensions]);
    const hasExtensions = listNodeDefinitions().some((definition) => getNodePluginId(definition.type) !== "builtin" && definition.showInCreateMenu !== false);
    // Close automatically when clicking outside the menu.
    useEffect(() => {
        const handlePointerDown = (event: PointerEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) onClose();
        };
        document.addEventListener("pointerdown", handlePointerDown, true);
        return () => document.removeEventListener("pointerdown", handlePointerDown, true);
    }, [onClose]);
    const panelClass = "max-h-[70vh] w-[240px] overflow-x-hidden overflow-y-auto rounded-xl border p-1.5 shadow-lg backdrop-blur thin-scrollbar";
    const panelStyle = { background: theme.node.panel, borderColor: theme.node.stroke, color: theme.node.text };
    return (
        <div
            ref={menuRef}
            className="absolute z-[var(--z-create-menu)]"
            data-canvas-no-zoom
            style={{ left: position.x + shift.x, top: position.y + shift.y, transform: `scale(${1 / scale})`, transformOrigin: "top left" }}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={handleMenuKeyDown}
        >
            <div ref={containerRef} role="menu" aria-label="Create node" tabIndex={-1} className={`${panelClass} relative outline-none`} style={panelStyle}>
                <CanvasMenuContent title="Select Node" itemRole="menuitem" target={{ location: "canvas.create", position, extensions: false }} items={[]} onClose={onClose} />
                {hasExtensions ? <button ref={rowRef} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={extensions} className={`mt-0.5 flex min-h-14 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-black/5 dark:hover:bg-white/10 ${extensions ? "bg-black/5 dark:bg-white/10" : ""}`} onClick={() => setExtensions(!extensions)}>
                    <span className="grid size-5 shrink-0 place-items-center [&>svg]:size-4" style={{ color: theme.node.muted }}><Puzzle /></span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium leading-5">Extensions</span>
                        <span className="mt-0.5 block text-xs leading-4" style={{ color: theme.node.muted }}>More nodes from plugins</span>
                    </span>
                    <ChevronRight className="size-4 opacity-45" />
                </button> : null}
            </div>
            {extensions ? <div role="menu" aria-label="Extensions" tabIndex={-1} className={`${panelClass} absolute left-full ml-2 outline-none`} style={{ ...panelStyle, bottom: flyoutBottom }}>
                <CanvasMenuContent title="Extensions" itemRole="menuitem" target={{ location: "canvas.create", position, extensions: true }} items={[]} onClose={onClose} />
            </div> : null}
        </div>
    );
}
