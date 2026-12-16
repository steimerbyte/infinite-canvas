import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Download, FileUp, LoaderCircle, Plus } from "lucide-react";

import { CanvasDeleteProjectsDialog } from "@workbench/components/canvas/canvas-delete-projects-dialog";
import { CanvasProjectCard } from "@workbench/components/canvas/canvas-project-card";
import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { useCanvasUiStore } from "@workbench/stores/canvas/use-canvas-ui-store";
import { useProjectExport } from "@workbench/hooks/use-project-export";
import { useCanvasProjectActions } from "@workbench/hooks/use-canvas-project-actions";
import { CANVAS_IMPORT_ACCEPT, hasDraggedFiles, useCanvasImport } from "@workbench/hooks/use-canvas-import";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import "./canvas-library.css";

export default function CanvasPage() {
    const exportProjects = useProjectExport();

    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { scope, createProject, creating } = useCanvasProjectActions(`canvas-library:${searchParams.toString()}`);
    const { inputRef, importing, importCanvas, openImportPicker } = useCanvasImport(scope);
    const autoOpenRef = useRef<ScopeBinding | null>(null);
    const [failedAutoScope, setFailedAutoScope] = useState<ScopeBinding | null>(null);
    const [dragging, setDragging] = useState(false);
    const hydrated = useCanvasStore((state) => state.hydrated);
    const projects = useCanvasStore((state) => state.projects);
    const selectedIds = useCanvasUiStore((state) => state.selectedProjectIds);
    const setDeleteIds = useCanvasUiStore((state) => state.setDeleteProjectIds);

    const mode = searchParams.get("mode");
    const agentMode = mode === "new" || mode === "recent" || mode === "choose";
    const agentQuery = agentMode ? `?${searchParams.toString()}` : "";
    const createAndEnter = useCallback(async () => {
        if (!scope || scope.signal.aborted) return;
        const query = agentQuery;
        const id = await createProject(`Infinite Canvas ${useCanvasStore.getState().projects.length + 1}`);
        if (id && !scope.signal.aborted) navigate(`/canvas/${id}${query}`);
    }, [agentQuery, createProject, navigate, scope]);
    const handleDragEnter = (event: DragEvent<HTMLElement>) => {
        if (!hydrated || importing || !hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        setDragging(true);
    };
    const handleDragOver = (event: DragEvent<HTMLElement>) => {
        if (!hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = hydrated && !importing ? "copy" : "none";
    };
    const handleDragLeave = (event: DragEvent<HTMLElement>) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragging(false);
    };
    const handleDrop = (event: DragEvent<HTMLElement>) => {
        if (!hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        setDragging(false);
        if (!hydrated || importing) return;
        const file = event.dataTransfer.files?.[0];
        if (file) void importCanvas(file);
    };

    useEffect(() => {
        if (!hydrated || !scope || autoOpenRef.current === scope || (mode !== "new" && mode !== "recent")) return;
        autoOpenRef.current = scope;
        const recent = mode === "recent" ? projects[0]?.id : undefined;
        const query = agentQuery;
        void Promise.resolve().then(async () => {
            if (scope.signal.aborted) return;
            const id = recent ?? await createProject(`Infinite Canvas ${useCanvasStore.getState().projects.length + 1}`);
            if (scope.signal.aborted) return;
            if (id) navigate(`/canvas/${id}${query}`);
            else setFailedAutoScope(scope);
        });
    }, [agentQuery, createProject, hydrated, mode, navigate, projects, scope]);

    if (hydrated && (mode === "new" || mode === "recent") && (!scope || failedAutoScope !== scope)) return <main className="flex h-full items-center justify-center bg-background text-sm text-muted-foreground">Opening canvas...</main>;

    return (
        <main
            className="canvas-library generation-workspace-controls h-full overflow-auto bg-background text-foreground"
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
        >
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10">
                <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
                    <div>
                        <p className="text-xs text-muted-foreground">Canvas library</p>
                        <h1 className="mt-3 text-3xl font-semibold">Infinite Canvas</h1>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {selectedIds.length ? (
                            <>
                                <Button variant="outline" disabled={!hydrated} onClick={() => void exportProjects(projects.filter((project) => selectedIds.includes(project.id)), `Infinite Canvas-${selectedIds.length}`)}>
                                    <Download className="size-4" />Export selected
                                </Button>
                                <Button variant="outline" disabled={!hydrated} onClick={() => setDeleteIds(selectedIds)}>
                                    Delete selected
                                </Button>
                            </>
                        ) : null}
                        {projects.length ? (
                            <Button variant="outline" disabled={!hydrated} onClick={() => setDeleteIds(projects.map((project) => project.id))}>
                                Delete all
                            </Button>
                        ) : null}
                        <Button variant="outline" disabled={!hydrated || importing} aria-busy={importing} onClick={openImportPicker}>
                            {importing ? <LoaderCircle className="size-4 animate-spin" /> : <FileUp className="size-4" />}Import canvas
                        </Button>
                        <Button disabled={!hydrated || creating} aria-busy={creating} onClick={createAndEnter}>
                            {creating ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}New canvas
                        </Button>
                    </div>
                </header>

                {!hydrated ? (
                    <section className="flex min-h-[360px] items-center justify-center border-y border-border text-sm text-muted-foreground">Loading canvases...</section>
                ) : projects.length ? (
                    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                        {projects.map((project) => (
                            <CanvasProjectCard key={project.id} project={project} />
                        ))}
                    </div>
                ) : (
                    <section className="flex min-h-[360px] flex-col items-center justify-center border-y border-border text-center">
                        <h2 className="text-xl font-medium">No canvases yet</h2>
                        <p className="mt-3 text-sm text-muted-foreground">Create a canvas to independently store its nodes, connections, and appearance.</p>
                        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                            <Button disabled={creating} aria-busy={creating} onClick={createAndEnter}>
                                {creating ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}New canvas
                            </Button>
                            <Button variant="outline" disabled={importing} aria-busy={importing} onClick={openImportPicker}>
                                {importing ? <LoaderCircle className="size-4 animate-spin" /> : <FileUp className="size-4" />}Import canvas
                            </Button>
                        </div>
                    </section>
                )}
            </div>

            {dragging ? (
                <div className="pointer-events-none fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-background/80 p-6">
                    <div className="flex h-full w-full items-center justify-center rounded-2xl border-2 border-dashed border-primary text-base font-medium">Drop a .zip canvas package to import</div>
                </div>
            ) : null}
            <input ref={inputRef} type="file" accept={CANVAS_IMPORT_ACCEPT} className="hidden" onChange={(event) => void importCanvas(event.target.files?.[0])} />
            <CanvasDeleteProjectsDialog />
        </main>
    );
}
