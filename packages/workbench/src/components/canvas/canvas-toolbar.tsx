import type { ReactNode } from "react";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { CanvasMenuContent } from "./canvas-menu-content";
import { CanvasToolbarContent } from "./canvas-toolbar-content";
import { useCallback, useEffect, useRef, useState } from "react";
import { RadioGroup } from "radix-ui";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { Eyebrow } from "@workbench/components/ui/functional/primitives";
import { CircleDot, Grid2x2, Info, Moon, Square, Sun } from "lucide-react";

import type { CanvasBackgroundMode, CanvasColorTheme } from "@workbench/lib/canvas-theme";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import { setCanvasPreferences } from "@workbench/lib/canvas/canvas-view-commands";
import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { AnimatedThemeToggler } from "@workbench/components/ui/animated-theme-toggler";
import { useCanvasToolbar, type CanvasToolbarPanel } from "@workbench/components/canvas/use-canvas-toolbar";

const backgroundOptions = [
    { value: "dots", label: "Dots", Icon: CircleDot },
    { value: "lines", label: "Lines", Icon: Grid2x2 },
    { value: "blank", label: "Blank", Icon: Square },
] as const;

export function CanvasToolbar({ session, view }: { session: CanvasSession; view: CanvasViewController }) {
    const rootRef = useRef<HTMLDivElement>(null);
    const project = useCanvasStore((state) => state.projects.find((item) => item.id === session.projectId));
    const [panel, setPanel] = useState<CanvasToolbarPanel>(null);
    const panelRef = useRef<CanvasToolbarPanel>(null);
    const [panelX, setPanelX] = useState(0);
    const setToolbarPanel = useCallback((next: CanvasToolbarPanel) => {
        if (next && view.scope.signal.aborted) return;
        panelRef.current = next;
        if (next) setPanelX(getPanelX(rootRef.current, `builtin:${next}`));
        setPanel(next);
    }, [view]);
    useCanvasToolbar(session, view, () => panelRef.current, setToolbarPanel);
    const failed = (error: unknown) => {
        console.error("[canvas] preferences", error);
        if (!view.scope.signal.aborted && !(error instanceof PluginError && ["PLUGIN_INACTIVE", "PLUGIN_SCOPE_CLOSED", "PLUGIN_PROJECT_CHANGED"].includes(error.code))) toast.error("Unable to save canvas appearance right now. Please try again.", workbenchMessageOptions.error);
    };

    // Close extension-node and canvas-appearance popovers when clicking outside the toolbar and its panels.
    useEffect(() => {
        if (!panel) return;
        const handlePointerDown = (event: PointerEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
                setToolbarPanel(null);
            }
        };
        document.addEventListener("pointerdown", handlePointerDown, true);
        return () => document.removeEventListener("pointerdown", handlePointerDown, true);
    }, [panel, setToolbarPanel]);

    if (!project) return null;

    return (
        <div ref={rootRef} className="pointer-events-none relative flex min-w-0 max-w-full justify-center" style={{ flex: "1 1 auto" }} data-canvas-bottom-toolbar>
            <div className="thin-scrollbar pointer-events-auto flex h-12 max-w-full items-center gap-0.5 overflow-x-auto px-1 [&>*]:shrink-0">
                <CanvasToolbarContent target={{ location: "canvas.toolbar" }} items={[]} showLabels={false} />
            </div>

            {panel === "extensions" ? (
                <div
                    className="thin-scrollbar pointer-events-auto absolute bottom-[60px] z-30 max-h-[50vh] w-[240px] -translate-x-1/2 overflow-y-auto rounded-none border border-border bg-popover p-1.5 text-popover-foreground shadow-popup"
                    style={{ left: panelX || "50%" }}
                >
                    <CanvasMenuContent
                        title="Extensions and tools"
                        target={{ location: "canvas.extensions" }}
                        items={[]}
                        onClose={() => setToolbarPanel(null)}
                    />
                </div>
            ) : null}

            {panel === "appearance" ? (
                <div
                    className="pointer-events-auto absolute bottom-[60px] z-30 w-[260px] -translate-x-1/2 rounded-none border border-border bg-popover p-3 text-popover-foreground shadow-popup"
                    style={{ left: panelX || "50%" }}
                >
                    <div className="pb-2"><Eyebrow>Canvas appearance</Eyebrow></div>
                    <div className="fd-micro pb-1.5 text-label">Theme mode</div>
                    <div className="grid grid-cols-2 gap-1 border border-border bg-well p-1">
                        <CanvasThemeButton targetTheme="light" signal={view.scope.signal}>
                            <Sun className="size-4" />
                            Light
                        </CanvasThemeButton>
                        <CanvasThemeButton targetTheme="dark" signal={view.scope.signal}>
                            <Moon className="size-4" />
                            Dark
                        </CanvasThemeButton>
                    </div>
                    <div className="mt-3 fd-micro pb-1.5 text-label">Grid style</div>
                    <RadioGroup.Root aria-label="Grid style" orientation="horizontal" value={project.backgroundMode} className="grid grid-cols-3 gap-1 border border-border bg-well p-1"
                        onValueChange={(value) => { void setCanvasPreferences(session, { backgroundMode: value as CanvasBackgroundMode }).catch(failed); }}>
                        {backgroundOptions.map(({ value, label, Icon }) => <RadioGroup.Item key={value} value={value}
                            className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-none text-xs text-label transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring) data-[state=checked]:bg-highlight-soft data-[state=checked]:text-highlight">
                            <Icon className="size-4" />{label}
                        </RadioGroup.Item>)}
                    </RadioGroup.Root>
                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-border px-1 pt-2.5">
                        <span className="fd-micro inline-flex min-w-0 items-center gap-1.5 text-label">
                            <Info className="size-3.5" />
                            Image info
                        </span>
                        <Switch aria-label="Image info" size="sm" checked={project.showImageInfo} onCheckedChange={(showImageInfo) => { void setCanvasPreferences(session, { showImageInfo }).catch(failed); }} />
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function CanvasThemeButton({ targetTheme, signal, children }: { targetTheme: CanvasColorTheme; signal: AbortSignal; children: ReactNode }) {
    const colorTheme = useThemeStore((state) => state.theme);
    const setTheme = useThemeStore((state) => state.setTheme);
    const active = colorTheme === targetTheme;

    const label = targetTheme === "dark" ? "Switch to dark theme" : "Switch to light theme";

    return (
        <AnimatedThemeToggler
            theme={colorTheme}
            signal={signal}
            targetTheme={targetTheme}
            onThemeChange={(value) => { signal.throwIfAborted(); setTheme(value); }}
            className={`inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-none border px-2 text-xs transition-[background-color,border-color,color] duration-200 ease-[var(--ease-terminal)] focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring) ${active ? "border-highlight-border bg-highlight-soft text-highlight" : "border-transparent text-label hover:bg-(--fd-hover) hover:text-foreground"}`}
            aria-label={label}
            title={label}
        >
            {children}
        </AnimatedThemeToggler>
    );
}

function getPanelX(root: HTMLDivElement | null, id: string) {
    const target = root?.querySelector<HTMLElement>(`[data-canvas-action="${id}"]`);
    if (!root || !target) return 0;
    const box = target.getBoundingClientRect();
    return box.left - root.getBoundingClientRect().left + box.width / 2;
}
