import { type ReactNode, type RefObject, useRef } from "react";
import { CheckSquare, Plus, Trash2, X } from "lucide-react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@workbench/components/ui/sheet";
import "./generation-history.css";

type HistoryProps<T> = {
    logs: T[];
    selectedLogIds: string[];
    activeLogId?: string;
    onSelectedLogIdsChange: (ids: string[]) => void;
    onCreateSession: () => void;
    onDeleteSelected: (trigger: HTMLButtonElement) => void;
    onPreviewLog: (log: T) => void;
    renderLog: (log: T) => ReactNode;
};

export function GenerationHistory<T extends { id: string; title: string; status: string }>({ logs, selectedLogIds, activeLogId, onSelectedLogIdsChange, onCreateSession, onDeleteSelected, onPreviewLog, renderLog }: HistoryProps<T>) {
    const deletable = logs.filter((log) => log.status !== "pending");
    const allSelected = deletable.length > 0 && selectedLogIds.length === deletable.length;
    const toggleAll = () => onSelectedLogIdsChange(allSelected ? [] : deletable.map((log) => log.id));

    return (
        <div className="generation-workspace-controls">
            <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="fd-display text-lg">Generation history</h2>
                <span className="generation-history-tag fd-nums">{logs.length}</span>
            </div>
            <div className="mb-4 flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="xs" onClick={onCreateSession}><Plus className="size-3.5" />New</Button>
                <Button type="button" variant="outline" size="xs" disabled={!deletable.length} onClick={toggleAll}><CheckSquare className="size-3.5" />{allSelected ? "Clear" : "Select all"}</Button>
                <Button type="button" variant="outline" size="xs" className="generation-history-delete" disabled={!selectedLogIds.length} onClick={(event) => onDeleteSelected(event.currentTarget)}><Trash2 className="size-3.5" />Delete</Button>
            </div>
            <div className="space-y-3">
                {logs.map((log) => (
                    <div key={log.id} className="relative">
                        <button type="button" aria-current={activeLogId === log.id || undefined} onClick={() => onPreviewLog(log)}
                            className={`block w-full rounded-none border p-2 text-left transition-colors duration-200 ease-[var(--ease-default)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover ${activeLogId === log.id ? "border-highlight-border bg-highlight-soft" : "border-border bg-surface hover:border-border-strong hover:bg-(--fd-hover)"}`}>
                            {renderLog(log)}
                        </button>
                        <input type="checkbox" className="workbench-checkbox absolute top-3 left-[9px] size-4" aria-label={`Select record: ${log.title}`} checked={selectedLogIds.includes(log.id)} disabled={log.status === "pending"} onChange={(event) => onSelectedLogIdsChange(event.target.checked ? [...selectedLogIds, log.id] : selectedLogIds.filter((id) => id !== log.id))} />
                    </div>
                ))}
                {!logs.length ? <div className="flex min-h-48 items-center justify-center rounded-none border border-dashed border-border bg-well text-center text-sm text-muted-foreground">No generation history yet</div> : null}
            </div>
        </div>
    );
}

export function GenerationWorkspaceSheet({ title, open, height, onOpenChange, onClosed, children }: { title: string; open: boolean; height: string; onOpenChange: (open: boolean) => void; onClosed?: () => void; children: ReactNode }) {
    const trigger = useRef<HTMLElement | null>(null);
    const panel = useRef<HTMLDivElement>(null);
    return <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" ref={panel} tabIndex={-1} style={{ height }} showCloseButton={false} aria-describedby={undefined}
            className="generation-history-sheet gap-0 outline-none"
            onOpenAutoFocus={(event) => {
                event.preventDefault();
                trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                panel.current?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (trigger.current?.isConnected && (document.activeElement === document.body || event.currentTarget instanceof HTMLElement && event.currentTarget.contains(document.activeElement))) {
                    trigger.current.focus({ preventScroll: true });
                }
                onClosed?.();
            }}>
            <SheetHeader className="h-[57px] shrink-0 flex-row items-center gap-2 border-b border-border px-6 py-4">
                <SheetClose asChild>
                    <Button type="button" variant="ghost" size="icon-xs" aria-label="Close"><X className="size-4" /></Button>
                </SheetClose>
                <SheetTitle className="fd-display text-lg">{title}</SheetTitle>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto p-6">{children}</div>
        </SheetContent>
    </Sheet>;
}

export function DeleteGenerationDialog({ open, count, busy, trigger, onClose, onConfirm }: { open: boolean; count: number; busy: boolean; trigger: RefObject<HTMLButtonElement | null>; onClose: () => void; onConfirm: () => void }) {
    return (
        <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
            <DialogContent className="w-[calc(100%-32px)] max-w-[520px] sm:max-w-[520px]"
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    const opener = trigger.current;
                    if (opener?.isConnected && (document.activeElement === document.body || event.currentTarget instanceof HTMLElement && event.currentTarget.contains(document.activeElement))) {
                        (opener.disabled ? opener.parentElement?.querySelector("button") : opener)?.focus({ preventScroll: true });
                    }
                }}>
                <DialogTitle>Delete generation history</DialogTitle>
                <DialogDescription>{count === 1 ? "Delete the selected generation record?" : `Delete the ${count} selected generation records?`}</DialogDescription>
                <footer className="mt-2 flex justify-end gap-2">
                    <DialogClose asChild><Button type="button" variant="outline" aria-label="Cancel">Cancel</Button></DialogClose>
                    <Button type="button" variant="destructive" aria-label="Delete" disabled={busy} onClick={onConfirm}>Delete</Button>
                </footer>
            </DialogContent>
        </Dialog>
    );
}
