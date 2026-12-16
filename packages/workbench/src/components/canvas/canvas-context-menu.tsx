import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { CanvasMenuContent } from "./canvas-menu-content";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import type { ContextMenuState } from "@workbench/types/canvas";

const VIEWPORT_MARGIN = 8;

export function CanvasContextMenuShell({
    x,
    y,
    label,
    resetKey,
    onClose,
    children,
}: {
    x: number;
    y: number;
    label: string;
    resetKey: string;
    onClose: () => void;
    children: ReactNode;
}) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const containerRef = useRef<HTMLDivElement>(null);
    const previousFocusRef = useRef<HTMLElement | null>(null);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

    useEffect(() => {
        // The menu and its React Portal stop pointerdown propagation at the container below; other clicks close the menu.
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            onClose();
        };
        window.addEventListener("pointerdown", onClose);
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            window.removeEventListener("pointerdown", onClose);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [onClose]);

    useEffect(() => {
        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        containerRef.current?.focus({ preventScroll: true });
        return () => {
            const previous = previousFocusRef.current;
            if (previous?.isConnected) previous.focus({ preventScroll: true });
        };
    }, []);

    useLayoutEffect(() => {
        const element = containerRef.current;
        if (!element) return;
        const clampToViewport = () => {
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;
            const rect = element.getBoundingClientRect();
            const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - VIEWPORT_MARGIN - rect.width);
            const maxTop = Math.max(VIEWPORT_MARGIN, viewportHeight - VIEWPORT_MARGIN - rect.height);
            setPosition({
                left: Math.min(Math.max(x, VIEWPORT_MARGIN), maxLeft),
                top: Math.min(Math.max(y, VIEWPORT_MARGIN), maxTop),
            });
        };
        clampToViewport();
        window.addEventListener("resize", clampToViewport);
        return () => window.removeEventListener("resize", clampToViewport);
    }, [x, y, resetKey]);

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

    return (
        <div
            ref={containerRef}
            role="menu"
            aria-label={label}
            tabIndex={-1}
            className="fixed z-[var(--z-context-menu)] min-w-44 max-h-[calc(100vh-16px)] max-w-[calc(100vw-16px)] overflow-x-hidden overflow-y-auto rounded-xl border p-1 shadow-2xl outline-none"
            data-canvas-no-zoom
            style={{
                left: position?.left ?? x,
                top: position?.top ?? y,
                background: theme.toolbar.panel,
                borderColor: theme.toolbar.border,
                color: theme.node.text,
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={handleMenuKeyDown}
        >
            {children}
        </div>
    );
}

export function CanvasNodeContextMenu({ menu, onClose }: { menu: Exclude<ContextMenuState, { type: "canvas" }>; onClose: () => void }) {
    return (
        <CanvasContextMenuShell
            x={menu.x}
            y={menu.y}
            label={menu.type === "node" ? "Node actions" : "Connection actions"}
            resetKey={menu.type === "node" ? `node:${menu.nodeId}` : `connection:${menu.connectionId}`}
            onClose={onClose}
        >
            <CanvasMenuContent
                itemRole="menuitem"
                target={menu.type === "node" ? { location: "canvas.nodeContext", position: { x: menu.x, y: menu.y }, nodeId: menu.nodeId } : { location: "canvas.connectionContext", position: { x: menu.x, y: menu.y }, connectionId: menu.connectionId }}
                items={[]}
                onClose={onClose}
            />
        </CanvasContextMenuShell>
    );
}
