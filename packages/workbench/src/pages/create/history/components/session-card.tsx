import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import type { CreateSession } from "@workbench/services/create/logs";

export function SessionCard({ session, selected, onToggle, onRename, onDelete }: {
    session: CreateSession;
    selected: boolean;
    onToggle: (id: string, selected: boolean) => void;
    onRename: (id: string, title: string) => Promise<boolean>;
    onDelete: (session: CreateSession) => void;
}) {
    const navigate = useNavigate();
    const [editing, setEditing] = useState(false);
    const [title, setTitle] = useState(session.title);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!editing) setTitle(session.title);
    }, [session.title, editing]);

    const open = () => { if (!editing) navigate(`/create?session=${encodeURIComponent(session.id)}`); };
    const startEditing = () => { setTitle(session.title || "New conversation"); setEditing(true); };
    const cancel = () => { setTitle(session.title); setEditing(false); };
    const save = async () => {
        if (saving) return;
        setSaving(true);
        if (await onRename(session.id, title)) setEditing(false);
        setSaving(false);
    };

    return <article className={cn(
        "group flex min-h-44 cursor-pointer flex-col justify-between rounded-none border p-5 transition-colors duration-200 ease-[var(--ease-default)]",
        selected ? "border-highlight-border bg-highlight-soft" : "border-border bg-surface hover:border-border-strong hover:bg-surface-2",
    )} onClick={open}>
        <div className="flex items-start gap-3">
            <input
                type="checkbox"
                checked={selected}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => onToggle(session.id, event.target.checked)}
                className="mt-2 size-4 cursor-pointer accent-(--fd-highlight)"
                aria-label={`Select ${session.title || "New conversation"}`}
            />
            <div className="min-w-0 flex-1">
                {editing ? <Input aria-label="Conversation name" value={title} autoFocus onClick={(event) => event.stopPropagation()} onChange={(event) => setTitle(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing) void save();
                        if (event.key === "Escape") cancel();
                    }} /> : <h2 className="fd-display truncate text-2xl">{session.title || "New conversation"}</h2>}
                <p className="fd-nums mt-3 text-sm leading-6 text-muted-foreground">{session.count} records</p>
            </div>
        </div>
        <div className="mt-8 flex items-end justify-between gap-3">
            <p className="fd-micro fd-nums text-label">{`Updated ${formatTime(session.updatedAt)}`}</p>
            <div className="flex items-center gap-1" onClick={(event) => event.stopPropagation()}>
                {editing ? <>
                    <Button variant="ghost" size="icon-xs" disabled={saving || !title.trim()} onClick={() => void save()} aria-label="Save name"><Check className="size-4" /></Button>
                    <Button variant="ghost" size="icon-xs" disabled={saving} onClick={cancel} aria-label="Cancel rename"><X className="size-4" /></Button>
                </> : <>
                    <Button variant="ghost" size="icon-xs" onClick={startEditing} aria-label="Rename"><Pencil className="size-4" /></Button>
                    <Button variant="ghost" size="icon-xs" onClick={() => onDelete(session)} aria-label="Delete" className="text-muted-foreground hover:text-error"><Trash2 className="size-4" /></Button>
                </>}
            </div>
        </div>
    </article>;
}

function formatTime(value: number) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-US", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}
