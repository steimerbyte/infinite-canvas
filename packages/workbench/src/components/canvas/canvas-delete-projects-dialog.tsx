import { useRef } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@infinite-canvas/plugin-sdk/ui/alert-dialog";
import { LoaderCircle, X } from "lucide-react";

import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { useCanvasUiStore } from "@workbench/stores/canvas/use-canvas-ui-store";
import { useCanvasProjectActions } from "@workbench/hooks/use-canvas-project-actions";

export function CanvasDeleteProjectsDialog() {
    const ids = useCanvasUiStore((state) => state.deleteProjectIds);
    const setDeleteIds = useCanvasUiStore((state) => state.setDeleteProjectIds);
    const removeSelectedIds = useCanvasUiStore((state) => state.removeSelectedProjectIds);
    const { deleteProjects } = useCanvasProjectActions(`delete-projects:${JSON.stringify(ids)}`);
    const deletions = useCanvasStore((state) => state.projectDeletions);
    const deleting = ids.some((id) => deletions[id] === "pending");
    const failed = ids.some((id) => deletions[id] === "error");
    const opener = useRef<HTMLElement | null>(null);
    const confirm = async () => {
        if (!await deleteProjects(ids) || useCanvasUiStore.getState().deleteProjectIds !== ids) return;
        removeSelectedIds(ids);
        setDeleteIds([]);
    };

    return (
        <AlertDialog open={ids.length > 0} onOpenChange={(open) => {
            if (open) return;
            if (deleting) return;
            setDeleteIds([]);
        }}>
            <AlertDialogContent size="default"
                style={{ maxWidth: 520 }}
                className="w-[calc(100%_-_16px)] gap-0 px-6 py-5"
                onEscapeKeyDown={(event) => { if (deleting) event.preventDefault(); }}
                onOpenAutoFocus={() => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    if (opener.current?.isConnected && (document.activeElement === document.body || event.currentTarget instanceof HTMLElement && event.currentTarget.contains(document.activeElement))) opener.current.focus({ preventScroll: true });
                }}>
                <button type="button" aria-label="Close" disabled={deleting} className="absolute right-3 top-3 grid size-8 cursor-pointer place-items-center rounded-none border border-transparent text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:border-border hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring) disabled:cursor-not-allowed disabled:opacity-40" onClick={() => { if (!deleting) setDeleteIds([]); }}>
                    <X aria-hidden className="size-5" strokeWidth={1.7} />
                </button>
                <AlertDialogTitle className="mb-2 pr-8">Delete canvases?</AlertDialogTitle>
                <AlertDialogDescription className="leading-6">
                    {failed ? "Some canvases were not deleted. Please try again." : `This will delete ${ids.length} canvas${ids.length === 1 ? "" : "es"}. Nodes, connections, and chat history will also be removed. Ongoing chats will stop.`}
                </AlertDialogDescription>
                <footer className="mt-3 flex justify-end gap-2">
                    <AlertDialogCancel variant="outline" disabled={deleting} aria-label={deleting || failed ? "Close" : "Cancel"}>{deleting || failed ? "Close" : "Cancel"}</AlertDialogCancel>
                    <Button variant="destructive" aria-label={failed ? "Retry delete" : "Delete"} aria-busy={deleting} disabled={deleting} onClick={confirm}>
                        {deleting && <LoaderCircle aria-hidden className="size-4 animate-spin" />}{failed ? "Retry delete" : "Delete"}
                    </Button>
                </footer>
            </AlertDialogContent>
        </AlertDialog>
    );
}
