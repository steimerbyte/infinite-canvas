import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";
import { Eyebrow } from "@workbench/components/ui/functional/primitives";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { useCreateSessionStore } from "@workbench/stores/use-create-session-store";
import { SessionCard } from "./components/session-card";

export default function CreateHistoryPage() {
    const navigate = useNavigate();
    const sessions = useCreateSessionStore((state) => state.sessions);
    const hydrated = useCreateSessionStore((state) => state.hydrated);
    const renameSession = useCreateSessionStore((state) => state.renameSession);
    const removeSessions = useCreateSessionStore((state) => state.removeSessions);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [deleteIds, setDeleteIds] = useState<string[]>([]);
    const [removing, setRemoving] = useState(false);
    const target = sessions.find((session) => session.id === deleteIds[0]);

    useEffect(() => { void useCreateSessionStore.getState().load(); }, []);

    const rename = async (id: string, title: string) => {
        try {
            await renameSession(id, title);
            toast.success("Conversation renamed", workbenchMessageOptions.success);
            return true;
        } catch (error) {
            console.error("[create-history] rename", error);
            toast.error("Could not rename the conversation. Please try again.", workbenchMessageOptions.error);
            return false;
        }
    };
    const toggleSelected = (id: string, selected: boolean) => setSelectedIds((current) => selected ? [...new Set([...current, id])] : current.filter((item) => item !== id));
    const closeDelete = () => { if (!removing) setDeleteIds([]); };
    const confirmRemove = async () => {
        if (!deleteIds.length || removing) return;
        const ids = deleteIds;
        setRemoving(true);
        try {
            await removeSessions(ids);
            setSelectedIds((current) => current.filter((id) => !ids.includes(id)));
            setDeleteIds([]);
            toast.success(ids.length > 1 ? `Deleted ${ids.length} conversations` : "Conversation deleted", workbenchMessageOptions.success);
        } catch (error) {
            console.error("[create-history] remove", error);
            toast.error("Some conversations could not be deleted. Please try again.", workbenchMessageOptions.error);
        } finally {
            setRemoving(false);
        }
    };

    return <main className="h-full overflow-y-auto text-foreground">
        <div className="mx-auto w-full max-w-6xl px-6 py-10">
            <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
                <div>
                    <Eyebrow>Create</Eyebrow>
                    <h1 className="fd-display mt-2 text-3xl leading-tight">Conversation history</h1>
                    <p className="fd-micro fd-nums mt-2 text-label">{hydrated ? `${sessions.length} conversation(s)` : "Loading conversations..."}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {selectedIds.length ? <Button type="button" size="sm" variant="outline" onClick={() => setDeleteIds(selectedIds)}>Delete selected</Button> : null}
                    {sessions.length ? <Button type="button" size="sm" variant="outline" onClick={() => setDeleteIds(sessions.map((session) => session.id))}>Delete all</Button> : null}
                    <Button type="button" size="sm" onClick={() => navigate("/")}><Plus className="size-4" />New conversation</Button>
                </div>
            </header>
            {hydrated && sessions.length ? <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {sessions.map((session) => <SessionCard key={session.id} session={session} selected={selectedIds.includes(session.id)} onToggle={toggleSelected} onRename={rename} onDelete={(item) => setDeleteIds([item.id])} />)}
            </div> : hydrated ? <div className="mt-6 border border-dashed border-border bg-well px-6 py-16 text-center">
                <Eyebrow className="justify-center">History</Eyebrow>
                <p className="fd-display mt-2 text-xl">No creation conversations yet</p>
            </div> : null}
        </div>
        <Dialog open={deleteIds.length > 0} onOpenChange={(open) => { if (!open) closeDelete(); }}>
            <DialogContent className="w-[calc(100%-32px)] max-w-[420px] sm:max-w-[420px]">
                <DialogTitle>Delete conversations?</DialogTitle>
                <DialogDescription>{deleteIds.length > 1 ? `This will delete ${deleteIds.length} conversations and all their records. This action cannot be undone.` : `"${target?.title || "New conversation"}" and all its records will be permanently deleted. This action cannot be undone.`}</DialogDescription>
                <footer className="mt-2 flex justify-end gap-2">
                    <Button type="button" variant="outline" disabled={removing} onClick={closeDelete}>Cancel</Button>
                    <Button type="button" variant="destructive" disabled={removing} aria-busy={removing} onClick={() => void confirmRemove()}>{removing ? "Deleting…" : "Confirm delete"}</Button>
                </footer>
            </DialogContent>
        </Dialog>
    </main>;
}
