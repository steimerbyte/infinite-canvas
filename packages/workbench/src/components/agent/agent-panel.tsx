import { lazy, Suspense, useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { useMatch } from "react-router-dom";

import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { History, MessageSquare, PanelRightClose, Plug, Plus } from "lucide-react";
import { AgentPanelTabs } from "./agent-panel-tabs";
import { useAgentChatStore } from "@workbench/stores/use-agent-chat-store";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { CANVAS_AGENT_PANEL_MOTION_MS, useAgentStore } from "@workbench/stores/use-agent-store";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import "./agent-panel.css";

const AgentChat = lazy(() => import("./agent-chat").then(({ AgentChat }) => ({ default: AgentChat })));
const AgentHistoryView = lazy(() => import("./agent-history-view").then(({ AgentHistoryView }) => ({ default: AgentHistoryView })));
const ConfigExternalAgent = lazy(() => import("@workbench/components/layout/config-external-agent").then(({ ConfigExternalAgent }) => ({ default: ConfigExternalAgent })));

const PANEL_MOTION_SECONDS = CANVAS_AGENT_PANEL_MOTION_MS / 1000;

export function AgentPanel() {
    const projectId = useMatch("/canvas/:id")?.params.id;
    const activeTab = useAgentStore((state) => state.activeTab);
    const busy = useAgentStore((state) => Boolean(state.runningThreadId));
    const historyReady = useAgentChatStore((state) => state.ready && !state.storageError);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const width = useAgentStore((state) => state.width);
    const [resizing, setResizing] = useState(false);
    const reducedMotion = useReducedMotion();
    const panelOpen = useAgentStore((state) => state.panelOpen);
    const panelClosing = useAgentStore((state) => state.panelClosing);
    const setAgentState = useAgentStore((state) => state.setAgentState);
    const [hasOpened, setHasOpened] = useState(panelOpen);
    // Collapse the assistant panel when entering or switching canvases so it does not automatically take up right-side space when a canvas opens.
    useEffect(() => {
        if (useAgentStore.getState().panelOpen) useAgentStore.getState().closePanel();
    }, [projectId]);
    useEffect(() => {
        if (panelOpen) setHasOpened(true);
    }, [panelOpen]);
    const contentMounted = hasOpened || panelOpen;
    const panelId = useId();
    const panelRef = useRef<HTMLDivElement>(null);
    const focusInPanel = useRef(false);
    const wasOpen = useRef(panelOpen);
    useEffect(() => {
        if (wasOpen.current && !panelOpen && focusInPanel.current) {
            document.querySelector<HTMLElement>("[data-agent-toggle]")?.focus();
        }
        wasOpen.current = panelOpen;
        if (!panelOpen) focusInPanel.current = false;
    }, [panelOpen]);
    useEffect(() => {
        if (!panelOpen) return;
        const onFocusIn = (event: FocusEvent) => {
            const target = event.target;
            if (!(target instanceof Node) || target === document.body || target === document.documentElement) return;
            focusInPanel.current = panelRef.current?.contains(target) ?? false;
        };
        const onPointerDown = (event: PointerEvent) => {
            if (!(event.target instanceof Node)) return;
            if (panelRef.current && !panelRef.current.contains(event.target)) focusInPanel.current = false;
        };
        document.addEventListener("focusin", onFocusIn);
        document.addEventListener("pointerdown", onPointerDown, true);
        return () => {
            document.removeEventListener("focusin", onFocusIn);
            document.removeEventListener("pointerdown", onPointerDown, true);
        };
    }, [panelOpen]);
    const startResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
        event.preventDefault();
        const startX = event.clientX;
        const startWidth = width;
        const onMove = (moveEvent: PointerEvent) => {
            setAgentState({ width: Math.min(760, Math.max(360, startWidth + startX - moveEvent.clientX)) });
        };
        const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            setResizing(false);
        };
        setResizing(true);
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    };

    if (!projectId) return null;
    return (
        <motion.div
            ref={panelRef}
            className="relative z-[70] flex h-full max-w-full shrink-0"
            inert={!panelOpen || panelClosing}
            aria-hidden={!panelOpen || panelClosing}
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: panelOpen ? width + 1 : 0, opacity: panelOpen ? 1 : 0 }}
            transition={{ duration: resizing || reducedMotion ? 0 : PANEL_MOTION_SECONDS, ease: [0.22, 1, 0.36, 1] }}
            style={{ overflow: "clip", pointerEvents: panelOpen && !panelClosing ? undefined : "none" }}
        >
            <motion.aside
                id="agent-panel"
                aria-label="Agent panel"
                className="relative flex h-full max-w-[100dvw] shrink-0 flex-col border-l"
                data-canvas-shortcuts-ignore
                initial={{ x: 48 }}
                animate={{ x: panelClosing ? 28 : 0 }}
                transition={{ duration: resizing || reducedMotion ? 0 : PANEL_MOTION_SECONDS, ease: [0.22, 1, 0.36, 1] }}
                style={{ width, background: theme.node.panel, borderColor: theme.node.stroke, color: theme.node.text }}
            >
                <button type="button" className="absolute inset-y-0 left-0 z-40 w-4 -translate-x-1/2 cursor-col-resize" onPointerDown={startResize} aria-label="Resize right panel" />
                <AgentPanelTabs value={activeTab} panelId={panelId} theme={theme} items={[{ value: "chat", label: "Chat", icon: <MessageSquare className="size-4" /> }, { value: "history", label: "History", icon: <History className="size-4" /> }, { value: "mcp", label: "MCP", icon: <Plug className="size-4" /> }]} onChange={(activeTab) => setAgentState({ activeTab })}
                    right={<>
                        <PanelHeaderAction label="New chat" disabled={busy || !historyReady} onClick={() => { useAgentChatStore.getState().createThread(projectId); setAgentState({ activeTab: "chat" }); }}><Plus className="size-4" /></PanelHeaderAction>
                        <PanelHeaderAction label="Collapse panel" onClick={() => useAgentStore.getState().closePanel()}><PanelRightClose className="size-4" /></PanelHeaderAction>
                    </>}
                />
                <div id={panelId} role="tabpanel" aria-labelledby={`${panelId}-tab-${activeTab}`} className="flex min-h-0 flex-1 flex-col">
                    {contentMounted ? <Suspense fallback={<div role="status" aria-label="Loading agent panel" className="flex min-h-0 flex-1 items-center justify-center"><span className="size-5 animate-spin rounded-full border-2" style={{ borderColor: theme.node.stroke, borderTopColor: theme.node.activeStroke }} /></div>}>
                        {activeTab === "chat" ? <AgentChat key={projectId} /> : activeTab === "history" ? <AgentHistoryView /> : <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5"><p className="text-center text-sm font-medium">Connect Codex, Claude Code, and other agents to work with this canvas</p><ConfigExternalAgent /></div>}
                    </Suspense> : null}
                </div>
            </motion.aside>
        </motion.div>
    );
}

function PanelHeaderAction({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
    const open = useAgentStore((state) => state.panelOpen);
    return <TooltipProvider delayDuration={100}>
        <Tooltip>
            <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" className="agent-panel-action" disabled={disabled} aria-label={label} onClick={onClick}>{children}</Button>
            </TooltipTrigger>
            {open && <TooltipContent className="agent-panel-tip" sideOffset={2}>{label}</TooltipContent>}
        </Tooltip>
    </TooltipProvider>;
}
