import { Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import type { CreateSession } from "@workbench/services/create/logs";

export function CreateHistory({ sessions, activeId, onSelect, onCreate, onDelete, className }: {
    sessions: CreateSession[];
    activeId: string;
    onSelect: (id: string) => void;
    onCreate: () => void;
    onDelete: (id: string) => void;
    className?: string;
}) {
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const trigger = useRef<HTMLButtonElement | null>(null);
    const target = sessions.find((session) => session.id === deleteId);

    return (
        <TooltipProvider>
            <aside className={cn("flex h-full min-h-0 flex-col px-3 py-4", className)}>
                <div className="flex h-10 items-center justify-between px-2">
                    <h1 className="font-heading text-[15px] font-normal tracking-tight">Creation history</h1>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label="New conversation" onClick={onCreate}><Plus /></Button>
                        </TooltipTrigger>
                        <TooltipContent>New conversation</TooltipContent>
                    </Tooltip>
                </div>
                <div className="thin-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pt-3">
                    {sessions.map((session) => (
                        <div key={session.id} className="group relative">
                            <button
                                type="button"
                                className={cn(
                                    "flex h-11 w-full items-center gap-2 rounded-none px-3 pr-9 text-left text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
                                    session.id === activeId && "bg-(--fd-selected) text-foreground",
                                )}
                                onClick={() => onSelect(session.id)}
                            >
                                {session.id === activeId ? <span className="absolute inset-y-3 left-0 w-0.5 bg-highlight" aria-hidden="true" /> : null}
                                <span className="min-w-0 flex-1 truncate text-sm font-medium">{session.title || "New conversation"}</span>
                                <span className="fd-micro fd-nums text-label group-hover:invisible group-focus-within:invisible">{session.count}</span>
                            </button>
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 transition-opacity duration-200 ease-[var(--ease-terminal)] group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
                                aria-label={`Delete ${session.title || "New conversation"}`}
                                onClick={(event) => {
                                    trigger.current = event.currentTarget;
                                    setDeleteId(session.id);
                                }}
                            >
                                <Trash2 />
                            </Button>
                        </div>
                    ))}
                </div>
            </aside>
            <Dialog open={Boolean(deleteId)} onOpenChange={(open) => { if (!open) setDeleteId(null); }}>
                <DialogContent
                    className="w-[calc(100%-32px)] max-w-[420px] sm:max-w-[420px]"
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
                    }}
                >
                    <DialogTitle>Delete creation history?</DialogTitle>
                    <DialogDescription>{`"${target?.title || "New conversation"}" and all its generation records will be permanently deleted. This action cannot be undone.`}</DialogDescription>
                    <footer className="mt-2 flex justify-end gap-2">
                        <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
                        <Button type="button" variant="destructive" onClick={() => {
                            if (deleteId) onDelete(deleteId);
                            setDeleteId(null);
                        }}>Confirm delete</Button>
                    </footer>
                </DialogContent>
            </Dialog>
        </TooltipProvider>
    );
}
