import { useRef } from "react";
import { Check, CopyPlus, Download, LoaderCircle, Pencil, Trash2, X } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";

import { useCanvasStore, type CanvasProject } from "@workbench/stores/canvas/use-canvas-store";
import { useCanvasUiStore } from "@workbench/stores/canvas/use-canvas-ui-store";
import { useProjectExport } from "@workbench/hooks/use-project-export";
import { useCanvasProjectActions } from "@workbench/hooks/use-canvas-project-actions";

export function CanvasProjectCard({ project }: { project: CanvasProject }) {
    const exportProjects = useProjectExport();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { scope, renameProject, duplicateProject, creating } = useCanvasProjectActions(`project-card:${project.id}`);
    const selectedIds = useCanvasUiStore((state) => state.selectedProjectIds);
    const editingId = useCanvasUiStore((state) => state.editingProjectId);
    const editingTitle = useCanvasUiStore((state) => state.editingProjectTitle);
    const startEditing = useCanvasUiStore((state) => state.startEditingProject);
    const setEditingTitle = useCanvasUiStore((state) => state.setEditingProjectTitle);
    const stopEditing = useCanvasUiStore((state) => state.stopEditingProject);
    const toggleSelected = useCanvasUiStore((state) => state.toggleSelectedProjectId);
    const setDeleteIds = useCanvasUiStore((state) => state.setDeleteProjectIds);
    const deletionStatus = useCanvasStore((state) => state.projectDeletions[project.id]);
    const editing = editingId === project.id && !deletionStatus;
    const title = project.title || "Untitled canvas";
    const titleEdit = useRef<{ title: string; pending: boolean } | null>(editing ? { title: editingTitle, pending: false } : null);
    const selected = selectedIds.includes(project.id);
    const open = () => {
        navigate(`/canvas/${project.id}${searchParams.toString() ? `?${searchParams.toString()}` : ""}`);
    };
    const beginTitleEditing = () => {
        titleEdit.current = { title: project.title, pending: false };
        startEditing(project.id, project.title);
    };
    const changeTitle = (title: string) => {
        titleEdit.current = { title, pending: false };
        setEditingTitle(title);
    };
    const cancelTitleEditing = () => {
        titleEdit.current = null;
        stopEditing();
    };
    const saveTitle = async () => {
        const record = titleEdit.current;
        if (!record || record.pending || useCanvasUiStore.getState().editingProjectId !== project.id) return;
        record.pending = true;
        const saved = await renameProject(project.id, record.title);
        if (titleEdit.current !== record || scope?.signal.aborted) return;
        record.pending = false;
        const current = useCanvasUiStore.getState();
        if (saved && current.editingProjectId === project.id && current.editingProjectTitle === record.title) {
            titleEdit.current = null;
            stopEditing();
        }
    };

    return (
        <article className={`group flex min-h-48 cursor-pointer flex-col justify-between border border-border bg-surface p-5 transition-[border-color,background-color] duration-200 ease-[var(--ease-terminal)] hover:border-border-strong hover:bg-surface-2${selected ? " border-border-strong bg-surface-2" : ""}`} onClick={() => !editing && open()}>
            <div className="flex items-start gap-3">
                <input
                    type="checkbox"
                    checked={selected}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => toggleSelected(project.id, event.target.checked)}
                    className="mt-1 size-4 cursor-pointer accent-(--fd-highlight)"
                    aria-label={`Select ${project.title}`}
                />
                {editing ? (
                    <Input
                        aria-label="Canvas name"
                        value={editingTitle}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => changeTitle(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.nativeEvent.isComposing) return;
                            if (event.key === "Enter") void saveTitle();
                            else if (event.key === "Escape") {
                                event.preventDefault();
                                event.stopPropagation();
                                cancelTitleEditing();
                            }
                        }}
                        autoFocus
                    />
                ) : (
                    <button
                        type="button"
                        className="min-w-0 cursor-pointer text-left focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)"
                        onClick={(event) => {
                            event.stopPropagation();
                            open();
                        }}
                    >
                        <h2 className="fd-display truncate text-2xl leading-tight text-foreground">{project.title}</h2>
                        <p className={`mt-2 fd-nums text-xs leading-5 ${deletionStatus === "error" ? "text-error" : "text-muted-foreground"}`}>
                            {deletionStatus === "pending" ? "Deleting canvas…" : deletionStatus === "error" ? "Delete incomplete, please retry" : `${project.nodes.length} nodes · ${project.connections.length} connections`}
                        </p>
                    </button>
                )}
            </div>
            <div className="mt-8 flex items-end justify-between gap-3">
                <p className="fd-nums font-mono text-[11px] text-muted-foreground">{`Updated ${new Date(project.updatedAt).toLocaleString("en-US", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}`}</p>
                <div className="flex items-center gap-0.5" onClick={(event) => event.stopPropagation()}>
                    {editing ? (
                        <>
                            <Button variant="ghost" size="icon-sm" onClick={saveTitle} aria-label="Save name"><Check className="size-4" /></Button>
                            <Button variant="ghost" size="icon-sm" onClick={cancelTitleEditing} aria-label="Cancel rename"><X className="size-4" /></Button>
                        </>
                    ) : (
                        <>
                            <Button variant="ghost" size="icon-sm" disabled={Boolean(deletionStatus)} onClick={() => void exportProjects([project], project.title || "Infinite Canvas")} aria-label={`Export ${title}`}><Download className="size-4" /></Button>
                            <Button variant="ghost" size="icon-sm" disabled={Boolean(deletionStatus) || creating} aria-busy={creating} onClick={() => void duplicateProject(project)} aria-label={`Duplicate ${title}`}>
                                {creating ? <LoaderCircle className="size-4 animate-spin" /> : <CopyPlus className="size-4" />}
                            </Button>
                            <Button variant="ghost" size="icon-sm" disabled={Boolean(deletionStatus)} onClick={beginTitleEditing} aria-label={`Rename ${title}`}><Pencil className="size-4" /></Button>
                            <Button variant="ghost" size="icon-sm" disabled={deletionStatus === "pending"} aria-busy={deletionStatus === "pending"} onClick={() => setDeleteIds([project.id])} aria-label={deletionStatus === "error" ? `Retry delete ${title}` : `Delete ${title}`}>
                                {deletionStatus === "pending" ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                            </Button>
                        </>
                    )}
                </div>
            </div>
        </article>
    );
}
