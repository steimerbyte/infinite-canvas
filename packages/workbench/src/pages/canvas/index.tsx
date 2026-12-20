import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Download, FileUp, LoaderCircle, Plus } from "lucide-react";

import { Eyebrow } from "@workbench/components/ui/functional/primitives";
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

    if (hydrated && (mode === "new" || mode === "recent") && (!scope || failedAutoScope !== scope)) return <main className="flex h-full items-center justify-center bg-transparent text-muted-foreground"><Eyebrow className="text-label">Opening canvas</Eyebrow></main>;

    return (
        <main
            className="canvas-library h-full overflow-auto bg-transparent text-foreground"
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
        >
            <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10">
                <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
                    <div className="min-w-0">
                        <Eyebrow className="text-label">Canvas library</Eyebrow>
                        <h1 className="fd-display mt-3 text-4xl leading-none text-foreground sm:text-5xl">Infinite Canvas</h1>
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
                    <section role="status" aria-label="Loading canvases" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        <span className="sr-only">Loading canvases…</span>
                        {[0, 1, 2].map((index) => (
                            <div key={index} className="flex min-h-44 flex-col justify-between border border-border bg-surface p-5" aria-hidden="true">
                                <div className="space-y-3">
                                    <div className="fd-skeleton h-5 w-2/3" />
                                    <div className="fd-skeleton h-3 w-1/2" />
                                </div>
                                <div className="mt-8 flex items-center justify-between">
                                    <div className="fd-skeleton h-3 w-24" />
                                    <div className="fd-skeleton h-4 w-16" />
                                </div>
                            </div>
                        ))}
                    </section>
                ) : projects.length ? (
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {projects.map((project) => (
                            <CanvasProjectCard key={project.id} project={project} />
                        ))}
                    </div>
                ) : (
                    <section className="flex min-h-[360px] flex-col items-center justify-center border-y border-border px-6 text-center">
                        <Eyebrow className="text-label">Empty library</Eyebrow>
                        <h2 className="fd-display mt-4 text-2xl leading-tight text-foreground">No canvases yet</h2>
                        <p className="mt-3 max-w-md text-sm text-muted-foreground">Create a canvas to independently store its nodes, connections, and appearance.</p>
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
                <div className="pointer-events-none fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-scrim p-6">
                    <div className="flex border border-dashed border-highlight-border bg-popover px-8 py-5 text-center">
                        <span className="fd-eyebrow text-highlight">Drop a .zip canvas package to import</span>
                    </div>
                </div>
            ) : null}
            <input ref={inputRef} type="file" accept={CANVAS_IMPORT_ACCEPT} className="hidden" onChange={(event) => void importCanvas(event.target.files?.[0])} />
            <CanvasDeleteProjectsDialog />
        </main>
    );
}
