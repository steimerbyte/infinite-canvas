import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { Ellipsis, LayoutGrid, MessageSquare, PanelLeftClose, PanelLeftOpen, Plus } from "lucide-react";
import type { PluginLayoutProps } from "@infinite-canvas/plugin-sdk";
import { Dialog, DropdownMenu } from "radix-ui";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import type { CreateSession } from "@workbench/services/create/logs";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { useCreateSessionStore } from "@workbench/stores/use-create-session-store";

const RECENT_LIMIT = 5;
const SIDEBAR_MOTION_MS = 260;
const SIDEBAR_MOTION_SECONDS = SIDEBAR_MOTION_MS / 1000;
const SIDEBAR_EASE = [0.16, 1, 0.3, 1] as const;

export function AppSidebar({ items, brand, collapsed = false, onToggle }: Pick<PluginLayoutProps, "items" | "brand"> & { collapsed?: boolean; onToggle: () => void }) {
    const { search, pathname } = useLocation();
    const sessions = useCreateSessionStore((state) => state.sessions);
    const hydrated = useCreateSessionStore((state) => state.hydrated);
    const projects = useCanvasStore((state) => state.projects);
    const projectsHydrated = useCanvasStore((state) => state.hydrated);
    const activeSession = new URLSearchParams(search).get("session");
    const reducedMotion = useReducedMotion();
    const activeProjectId = projects.find((project) => `/canvas/${encodeURIComponent(project.id)}` === pathname)?.id;
    const navigate = useNavigate();
    const renameSession = useCreateSessionStore((state) => state.renameSession);
    const removeSession = useCreateSessionStore((state) => state.removeSession);
    const [renameTarget, setRenameTarget] = useState<CreateSession | null>(null);
    const [renameTitle, setRenameTitle] = useState("");
    const [deleteTarget, setDeleteTarget] = useState<CreateSession | null>(null);
    const [busy, setBusy] = useState(false);
    // Let the width animation finish before switching to the icon layout when collapsing, so text and icons do not shift early.
    const [folded, setFolded] = useState(collapsed);

    useEffect(() => { void useCreateSessionStore.getState().load(); }, []);
    useEffect(() => {
        if (!collapsed) {
            setFolded(false);
            return;
        }
        const timer = window.setTimeout(() => setFolded(true), reducedMotion ? 0 : SIDEBAR_MOTION_MS);
        return () => window.clearTimeout(timer);
    }, [collapsed, reducedMotion]);

    const saveRename = async () => {
        if (!renameTarget || busy || !renameTitle.trim()) return;
        setBusy(true);
        try {
            await renameSession(renameTarget.id, renameTitle);
            toast.success("Chat renamed", workbenchMessageOptions.success);
            setRenameTarget(null);
        } catch (error) {
            console.error("[sidebar] rename session", error);
            toast.error("Could not rename chat. Please try again.", workbenchMessageOptions.error);
        } finally {
            setBusy(false);
        }
    };
    const confirmRemove = async () => {
        if (!deleteTarget || busy) return;
        setBusy(true);
        try {
            await removeSession(deleteTarget.id);
            toast.success("Chat deleted", workbenchMessageOptions.success);
            if (activeSession === deleteTarget.id) navigate("/");
            setDeleteTarget(null);
        } catch (error) {
            console.error("[sidebar] remove session", error);
            toast.error("Could not delete chat. Please try again.", workbenchMessageOptions.error);
        } finally {
            setBusy(false);
        }
    };

    return <>
    <motion.aside
        initial={false}
        animate={{ width: collapsed ? 64 : 220 }}
        transition={{ duration: reducedMotion ? 0 : SIDEBAR_MOTION_SECONDS, ease: SIDEBAR_EASE }}
        className="flex shrink-0 flex-col overflow-hidden border-r border-border bg-bg/60 backdrop-blur-xl"
    >
        <div className={cn("flex h-14 shrink-0 items-center gap-2 pt-1", folded ? "justify-center" : "justify-between px-4")}>
            <div
                className={cn("min-w-0", collapsed && "[&_a]:gap-0 [&_a]:text-[0px]", folded && "grid size-8 cursor-pointer place-items-center rounded-none transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) [&_a]:justify-center")}
                onClickCapture={folded ? (event) => { event.preventDefault(); event.stopPropagation(); onToggle(); } : undefined}
                title={folded ? "Expand sidebar" : undefined}
            >{brand}</div>
            {folded ? null : <button type="button" onClick={onToggle} aria-label="Collapse sidebar" title="Collapse sidebar" className={cn("fd-focus-visible grid size-8 shrink-0 cursor-pointer place-items-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground", collapsed && "pointer-events-none opacity-0")}><PanelLeftClose className="size-4" /></button>}
        </div>
        <nav aria-label="Main navigation" className="shrink-0 space-y-1 px-2">
            {items.map((item) => <Link key={item.id} to={item.to} aria-current={item.active ? "page" : undefined} aria-label={folded ? item.title : undefined} title={folded ? item.title : undefined}
                className={cn("fd-focus-visible flex h-10 min-w-0 items-center overflow-hidden rounded-none border-l border-transparent text-sm text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground [&>span]:min-w-0 [&>span]:truncate [&>span]:transition-opacity [&>span]:duration-150 [&_svg]:size-4",
                    folded ? "justify-center px-0" : "gap-2.5 px-3",
                    collapsed ? "[&>span]:w-0 [&>span]:opacity-0" : "[&>span]:opacity-100 [&>span]:delay-100",
                    item.active && "border-highlight bg-(--fd-selected) font-medium text-foreground")}>
                {item.label}
            </Link>)}
        </nav>
        <div className={cn("thin-scrollbar mt-1 min-h-0 w-[220px] flex-1 overflow-y-auto px-2 pb-3 transition-opacity", collapsed ? "invisible pointer-events-none opacity-0" : "visible opacity-100 duration-150 delay-100")}
            inert={collapsed} aria-hidden={collapsed || undefined}>
            <Section title="Create chats" allTo="/create/history" createTo="/create" createLabel="Start creating">
                {!hydrated ? <Empty>Loading…</Empty> : sessions.length ? sessions.slice(0, RECENT_LIMIT).map((session) => <div key={session.id} className="group relative">
                    <Link to={`/create?session=${encodeURIComponent(session.id)}`}
                        className={cn("fd-focus-visible flex h-8 items-center gap-2 rounded-none border-l border-transparent px-2 pr-7 text-sm text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground",
                            session.id === activeSession && "border-highlight bg-(--fd-selected) font-medium text-foreground")}>
                        <MessageSquare className="size-3.5 shrink-0 text-faint" />
                        <span className="min-w-0 flex-1 truncate">{session.title || "New chat"}</span>
                        <span className="fd-nums shrink-0 text-[11px] text-faint">{session.count}</span>
                    </Link>
                    <DropdownMenu.Root>
                        <DropdownMenu.Trigger asChild>
                            <button type="button" aria-label={`More actions: ${session.title || "New chat"}`}
                                className="fd-focus-visible absolute right-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-none text-muted-foreground opacity-55 transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100">
                                <Ellipsis className="size-4" />
                            </button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                            <DropdownMenu.Content align="end" sideOffset={4} className="z-[1000] min-w-32 rounded-none border border-border bg-popover p-1 font-sans text-sm text-popover-foreground shadow-popup">
                                <DropdownMenu.Item className="cursor-pointer rounded-none px-2.5 py-1.5 text-sm outline-none transition-colors duration-150 ease-[var(--ease-default)] data-[highlighted]:bg-(--fd-hover)" onSelect={() => { setRenameTarget(session); setRenameTitle(session.title || "New chat"); }}>Rename</DropdownMenu.Item>
                                <DropdownMenu.Item className="cursor-pointer rounded-none px-2.5 py-1.5 text-sm text-error outline-none transition-colors duration-150 ease-[var(--ease-default)] data-[highlighted]:bg-error-soft data-[highlighted]:text-error" onSelect={() => setDeleteTarget(session)}>Delete</DropdownMenu.Item>
                            </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                </div>) : <Empty>No chats yet</Empty>}
            </Section>
            <Section title="Canvases" allTo="/canvas" allActive={pathname === "/canvas"} createTo="/canvas?mode=new" createLabel="New canvas">
                {!projectsHydrated ? <Empty>Loading…</Empty> : projects.length ? projects.slice(0, RECENT_LIMIT).map((project) => <Link key={project.id} to={`/canvas/${encodeURIComponent(project.id)}`}
                    aria-current={project.id === activeProjectId ? "page" : undefined}
                    className={cn("fd-focus-visible flex h-8 items-center gap-2 rounded-none border-l border-transparent px-2 text-sm text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground",
                        project.id === activeProjectId && "border-highlight bg-(--fd-selected) font-medium text-foreground")}>
                    <LayoutGrid className="size-3.5 shrink-0 text-faint" />
                    <span className="min-w-0 flex-1 truncate">{project.title || "Untitled canvas"}</span>
                </Link>) : <Empty>No canvases yet</Empty>}
            </Section>
        </div>
        {folded ? <div className="flex shrink-0 justify-center pb-3"><button type="button" onClick={onToggle} aria-label="Expand sidebar" title="Expand sidebar" className="fd-focus-visible grid size-8 cursor-pointer place-items-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground"><PanelLeftOpen className="size-4" /></button></div> : null}
    </motion.aside>
    <Dialog.Root open={Boolean(renameTarget)} onOpenChange={(open) => { if (!open && !busy) setRenameTarget(null); }}>
        <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[1100] bg-scrim" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-[1100] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-none border border-border bg-popover p-5 text-popover-foreground shadow-dialog outline-none">
                <Dialog.Title className="font-heading text-xl leading-tight font-light">Rename chat</Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-muted-foreground">The new name appears in the sidebar and chat history.</Dialog.Description>
                <Input className="mt-4" aria-label="Chat name" value={renameTitle} autoFocus onChange={(event) => setRenameTitle(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) void saveRename(); if (event.key === "Escape" && !busy) setRenameTarget(null); }} />
                <footer className="mt-5 flex justify-end gap-2">
                    <Button type="button" variant="outline" disabled={busy} onClick={() => setRenameTarget(null)}>Cancel</Button>
                    <Button type="button" disabled={busy || !renameTitle.trim()} onClick={() => void saveRename()}>{busy ? "Saving…" : "Save"}</Button>
                </footer>
            </Dialog.Content>
        </Dialog.Portal>
    </Dialog.Root>
    <Dialog.Root open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !busy) setDeleteTarget(null); }}>
        <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[1100] bg-scrim" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-[1100] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-none border border-border bg-popover p-5 text-popover-foreground shadow-dialog outline-none">
                <Dialog.Title className="font-heading text-xl leading-tight font-light">Delete chat?</Dialog.Title>
                <Dialog.Description className="mt-2 text-sm text-muted-foreground">{`"${deleteTarget?.title || "New chat"}" and all its records will be permanently deleted. This cannot be undone.`}</Dialog.Description>
                <footer className="mt-5 flex justify-end gap-2">
                    <Button type="button" variant="outline" disabled={busy} onClick={() => setDeleteTarget(null)}>Cancel</Button>
                    <Button type="button" variant="destructive" disabled={busy} onClick={() => void confirmRemove()}>{busy ? "Deleting…" : "Delete"}</Button>
                </footer>
            </Dialog.Content>
        </Dialog.Portal>
    </Dialog.Root>
    </>;
}

function Section({ title, allTo, allActive, createTo, createLabel, children }: { title: string; allTo: string; allActive?: boolean; createTo?: string; createLabel?: string; children: ReactNode }) {
    return <section className="mt-4">
        <div className="flex h-8 items-center justify-between px-2">
            <h2 className="fd-micro text-label">{title}</h2>
            <div className="flex items-center gap-1">
                <Link to={allTo} aria-label={`View all ${title}`} aria-current={allActive ? "page" : undefined}
                    className={cn("fd-focus-visible rounded-none px-1.5 py-0.5 text-[11px] transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground", allActive ? "font-medium text-foreground" : "text-muted-foreground")}>All</Link>
                {createTo ? <Link to={createTo} aria-label={createLabel} title={createLabel} className="fd-focus-visible grid size-6 place-items-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground"><Plus className="size-3.5" /></Link> : null}
            </div>
        </div>
        <div className="space-y-0.5">{children}</div>
    </section>;
}

function Empty({ children }: { children: ReactNode }) {
    return <p className="px-2 py-1.5 text-xs text-faint">{children}</p>;
}
