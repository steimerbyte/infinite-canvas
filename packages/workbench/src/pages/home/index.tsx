import { useEffect, useRef, useState, type DragEvent, type UIEvent } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { FileUp, LoaderCircle, Plus } from "lucide-react";
import type { CanvasAssetInput } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { toast } from "sonner";
import { nanoid } from "nanoid";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { PromptMasonry } from "@workbench/components/prompts/prompt-masonry";
import { usePromptList } from "@workbench/components/prompts/use-prompt-list";
import { PromptDetailDialog } from "@workbench/components/prompts/prompt-detail-dialog";
import { CreateComposer } from "@workbench/pages/create/components/create-composer";
import { CanvasProjectCard } from "@workbench/components/canvas/canvas-project-card";
import { CanvasDeleteProjectsDialog } from "@workbench/components/canvas/canvas-delete-projects-dialog";
import { PromptSelectDialog } from "@workbench/components/prompts/prompt-select-dialog";
import { AssetPickerModal } from "@workbench/components/canvas/asset-picker-modal";
import { ImagePreviewGroup } from "@workbench/components/ui/image-preview-group";
import { useCopyText } from "@workbench/hooks/use-copy-text";
import { useGroupedImagePreview } from "@workbench/hooks/use-grouped-image-preview";
import { useReferenceImages } from "@workbench/hooks/use-reference-images";
import { useReferencePaste } from "@workbench/hooks/use-reference-paste";
import { useCanvasProjectActions } from "@workbench/hooks/use-canvas-project-actions";
import { CANVAS_IMPORT_ACCEPT, hasDraggedFiles, useCanvasImport } from "@workbench/hooks/use-canvas-import";
import { ALL_PROMPTS_OPTION, type Prompt } from "@workbench/services/api/prompts";
import { savePromptAssets } from "@workbench/services/prompt-assets";
import { stageCreateDraft } from "@workbench/services/create/draft";
import { greeting } from "@workbench/lib/greeting";
import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { useConfigStore, useEffectiveConfig } from "@workbench/stores/use-config-store";
import type { CreateMode } from "@workbench/services/create/logs";

type HomeMode = "create" | "canvas";

const HOME_SECTION_EASE = [0.22, 1, 0.36, 1] as const;
const MATERIALS_LOAD_AHEAD = 480;

export default function HomePage() {
    const navigate = useNavigate();
    const config = useEffectiveConfig();
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const projects = useCanvasStore((state) => state.projects);
    const hydrated = useCanvasStore((state) => state.hydrated);
    const { scope: canvasScope } = useCanvasProjectActions("home:canvas-panel");
    const { inputRef: importInputRef, importing, importCanvas, openImportPicker } = useCanvasImport(canvasScope);
    const reducedMotion = useReducedMotion();
    const [mode, setMode] = useState<HomeMode>("create");
    const [canvasDragging, setCanvasDragging] = useState(false);
    const [type, setType] = useState<CreateMode>("agent");
    const [prompt, setPrompt] = useState("");
    const [preparing, setPreparing] = useState(false);
    const [promptDialogOpen, setPromptDialogOpen] = useState(false);
    const [assetPickerOpen, setAssetPickerOpen] = useState(false);
    const { query: promptsQuery, items: prompts } = usePromptList({ keyword: "", tags: [], category: ALL_PROMPTS_OPTION });
    const [selectedPrompt, setSelectedPrompt] = useState<Prompt | null>(null);
    const copyText = useCopyText();
    const pageSignal = useRef(new AbortController());
    const pageAbort = () => pageSignal.current.signal;
    const { references, setReferences, acceptReferences, addReferenceFiles, pasteReferenceImages, readReference } = useReferenceImages(undefined, { registerAssets: true });
    const { preview, open: openPreview } = useGroupedImagePreview();
    useReferencePaste((files) => void addReferenceFiles(files, pageAbort()), () => void pasteReferenceImages(pageAbort()));

    useEffect(() => {
        const controller = new AbortController();
        pageSignal.current = controller;
        return () => controller.abort();
    }, []);

    useEffect(() => {
        if (promptsQuery.isError) console.error("[home] read prompts", promptsQuery.error);
    }, [promptsQuery.error, promptsQuery.isError]);

    const loadMorePrompts = (event: UIEvent<HTMLElement>) => {
        const target = event.currentTarget;
        if (promptsQuery.hasNextPage && !promptsQuery.isFetchingNextPage && target.scrollTop + target.clientHeight >= target.scrollHeight - MATERIALS_LOAD_AHEAD) void promptsQuery.fetchNextPage();
    };

    const startCreate = async () => {
        const text = prompt.trim();
        if (!text || preparing) return;
        setPreparing(true);
        try {
            const files = [];
            for (const item of references) {
                const blob = await readReference(item, pageAbort());
                files.push(new File([blob], item.name, { type: item.type || "image/png" }));
            }
            stageCreateDraft({ type, files });
            navigate(`/create?prompt=${encodeURIComponent(text)}&type=${type}&run=1`);
        } catch (error) {
            console.error("[home] prepare create", error);
            if (!pageAbort().aborted) toast.error("Could not carry the reference image into the creation page. Please try again.", workbenchMessageOptions.error);
        } finally {
            if (!pageAbort().aborted) setPreparing(false);
        }
    };

    const handleCanvasDragEnter = (event: DragEvent<HTMLElement>) => {
        if (!hydrated || importing || !hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        setCanvasDragging(true);
    };
    const handleCanvasDragOver = (event: DragEvent<HTMLElement>) => {
        if (!hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = hydrated && !importing ? "copy" : "none";
    };
    const handleCanvasDragLeave = (event: DragEvent<HTMLElement>) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        event.stopPropagation();
        setCanvasDragging(false);
    };
    const handleCanvasDrop = (event: DragEvent<HTMLElement>) => {
        if (!hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        setCanvasDragging(false);
        if (!hydrated || importing) return;
        const file = event.dataTransfer.files?.[0];
        if (file) void importCanvas(file);
    };

    const insertPickedAsset = async (payload: CanvasAssetInput) => {
        if (payload.kind === "text") setPrompt(payload.content);
        else if (payload.kind === "image") await acceptReferences([{ id: nanoid(), name: payload.title, type: payload.mimeType, dataUrl: payload.url, storageKey: payload.storageKey }], pageAbort(), "append");
        else toast.warning("The home page only accepts text or image assets.", workbenchMessageOptions.warning);
    };
    const savePromptAsset = async (item: Prompt) => {
        try {
            const result = await savePromptAssets(item);
            if (result.imageFailed) toast.warning("Text added, but the cover image could not be saved right now.", workbenchMessageOptions.warning);
            else toast.success("Added to My Assets", workbenchMessageOptions.success);
        } catch (error) {
            console.error("[home] save prompt asset", error);
            toast.error("Could not save the asset right now. Please try again.", workbenchMessageOptions.error);
        }
    };

    return <main className="h-full overflow-y-auto bg-background bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:16px_16px] dark:bg-[radial-gradient(rgba(245,245,244,.16)_1px,transparent_1px)] text-foreground" onScroll={loadMorePrompts}>
        <div className="mx-auto w-full max-w-6xl px-6 pb-16 pt-12 sm:pt-16">
            <header className="text-center">
                <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-[38px]">
                    {greeting()}, what would you like to <span className="text-primary">create</span> today?
                </h1>
                <div className="relative mt-8 inline-flex items-center rounded-full border border-border bg-foreground/[0.03] p-1" aria-label="Home mode">
                    {(["create", "canvas"] as const).map((item) => <button key={item} type="button" aria-pressed={mode === item}
                        className={cn("relative h-9 min-w-32 rounded-full px-6 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current", mode === item ? "font-medium text-background" : "text-muted-foreground hover:text-foreground")}
                        onClick={() => setMode(item)}>
                        {mode === item ? <motion.span layoutId="home-mode-indicator" className="absolute inset-0 rounded-full bg-foreground shadow-sm" transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }} /> : null}
                        <span className="relative">{item === "create" ? "Create" : "Canvas"}</span>
                    </button>)}
                </div>
            </header>

            <motion.section key={mode} initial={reducedMotion ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: HOME_SECTION_EASE }}
                className={cn("relative mt-8", mode === "canvas" && canvasDragging && "rounded-xl ring-2 ring-primary ring-offset-4 ring-offset-background")}
                aria-label={mode === "create" ? "Start creating" : "Recent canvases"}
                onDragEnter={mode === "canvas" ? handleCanvasDragEnter : undefined}
                onDragOver={mode === "canvas" ? handleCanvasDragOver : undefined}
                onDragLeave={mode === "canvas" ? handleCanvasDragLeave : undefined}
                onDrop={mode === "canvas" ? handleCanvasDrop : undefined}
            >
                {mode === "create" ? <CreateComposer
                    inline
                    type={type}
                    onTypeChange={setType}
                    prompt={prompt}
                    onPromptChange={setPrompt}
                    references={references}
                    running={preparing}
                    config={config}
                    updateConfig={updateConfig}
                    onGenerate={() => void startCreate()}
                    onAddFiles={(files) => void addReferenceFiles(files, pageAbort())}
                    onRemoveReference={(id) => setReferences((items) => items.filter((item) => item.id !== id))}
                    onPreviewReference={(item, items = references) => {
                        const list = items.length ? items : [item];
                        const index = Math.max(0, list.findIndex((reference) => reference.id === item.id));
                        void openPreview(list.map((reference, order) => ({
                            id: `reference:${reference.id}`,
                            alt: `Reference image ${order + 1}`,
                            storageKey: reference.storageKey,
                            url: reference.url || reference.dataUrl,
                            signal: pageAbort(),
                            read: (signal) => readReference(reference, signal),
                        })), index);
                    }}
                    onOpenPrompts={() => setPromptDialogOpen(true)}
                    onOpenAssets={() => setAssetPickerOpen(true)}
                    openConfigDialog={openConfigDialog}
                /> : <div>
                    <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                        <div>
                            <h2 className="text-base font-semibold">Canvases</h2>
                            <p className="mt-1 text-xs text-muted-foreground">Continue a recent canvas, or create a new one.</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <Button type="button" variant="ghost" size="sm" onClick={() => navigate("/canvas")}>All canvases</Button>
                            <Button type="button" variant="ghost" size="sm" disabled={importing} aria-busy={importing} onClick={openImportPicker}>
                                {importing ? <LoaderCircle className="size-4 animate-spin" /> : <FileUp className="size-4" />}Import canvas
                            </Button>
                            <Button type="button" size="sm" onClick={() => navigate("/canvas?mode=new")}><Plus className="size-4" />New canvas</Button>
                        </div>
                    </div>
                    {!hydrated ? <p className="py-10 text-center text-sm text-muted-foreground">Loading canvases…</p> : projects.length ? <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {projects.slice(0, 3).map((project) => <CanvasProjectCard key={project.id} project={project} />)}
                    </div> : <div className="mt-5 flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-10 text-center">
                        <p className="text-sm text-muted-foreground">No canvases yet</p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                            <Button type="button" size="sm" onClick={() => navigate("/canvas?mode=new")}><Plus className="size-4" />New canvas</Button>
                            <Button type="button" variant="outline" size="sm" disabled={importing} aria-busy={importing} onClick={openImportPicker}>
                                {importing ? <LoaderCircle className="size-4 animate-spin" /> : <FileUp className="size-4" />}Import canvas
                            </Button>
                        </div>
                    </div>}
                    <CanvasDeleteProjectsDialog />
                </div>}
                {mode === "canvas" && canvasDragging ? (
                    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-background/80 text-sm font-medium">Drop a .zip canvas package to import</div>
                ) : null}
            </motion.section>

            <section className="mt-16" aria-labelledby="home-materials">
                <div className="flex items-end justify-between gap-4">
                    <div>
                        <h2 id="home-materials" className="text-lg font-semibold">Assets</h2>
                        <p className="mt-1 text-xs text-muted-foreground">From the prompt library</p>
                    </div>
                </div>
                {promptsQuery.isLoading ? <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
                    {Array.from({ length: 8 }, (_, item) => <div key={item} className="aspect-square motion-safe:animate-pulse rounded-xl bg-foreground/[0.05]" />)}
                </div> : promptsQuery.isError ? <p className="mt-4 rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">Assets could not be loaded right now.</p> : prompts.length ? <div className="mt-4"><PromptMasonry items={prompts} onOpen={setSelectedPrompt} onCopy={(item) => void copyText(item.prompt, "Prompt copied")} onSave={(item) => void savePromptAsset(item)} /></div> : <p className="mt-4 rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">No assets yet</p>}
                {!promptsQuery.isLoading && !promptsQuery.isError && prompts.length ? <p className="mt-6 text-center text-xs text-muted-foreground">
                    {promptsQuery.isFetchingNextPage ? "Loading…" : promptsQuery.hasNextPage ? "Scroll down to load more" : "You have reached the end"}
                </p> : null}
            </section>
        </div>
        <input ref={importInputRef} type="file" accept={CANVAS_IMPORT_ACCEPT} className="hidden" onChange={(event) => void importCanvas(event.target.files?.[0])} />
        <PromptDetailDialog prompt={selectedPrompt} onClose={() => setSelectedPrompt(null)} onCopy={(text) => void copyText(text, "Prompt copied")} onSaveAsset={(item) => void savePromptAsset(item)} />
        <PromptSelectDialog open={promptDialogOpen} onOpenChange={setPromptDialogOpen} onSelect={setPrompt} />
        <AssetPickerModal open={assetPickerOpen} parentSignal={pageSignal.current.signal} onInsert={insertPickedAsset} onClose={() => setAssetPickerOpen(false)} />
        {preview ? <ImagePreviewGroup items={preview.items} current={preview.index} open onChange={preview.select} onOpenChange={(open) => { if (!open) preview.close(); }} /> : null}
    </main>;
}

