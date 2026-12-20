import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { SidePanelSearch } from "./search";
import { Check, ChevronRight, Download, Eye, FileText, LayoutGrid, ListChecks, Rows3 } from "lucide-react";
import type { PluginCanvasSideTab, ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import { nodePreviewImage } from "@infinite-canvas/plugin-sdk/builtin";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";
import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Eyebrow } from "@workbench/components/ui/functional/primitives";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { getNodeDefinition, listNodeDefinitions, readNodeResource, useNodeRegistryVersion } from "@workbench/lib/canvas/node-registry";
import { loadImagePreview, previewUrlFor, subscribeImagePreviews, getImagePreviewRevision } from "@workbench/services/image-storage";
import { useCanvasSidePanelStore } from "@workbench/stores/use-canvas-side-panel-store";
import { hostActions } from "@workbench/lib/canvas/host-actions";
import { imageExportErrorMessage } from "@workbench/lib/canvas/image-export";
import { OrientedImage, nodeImageTransform } from "../oriented-image";

function nodePreviewText(node: ReadonlyCanvasNode) {
    if (node.type === CanvasNodeType.Text || node.type === CanvasNodeType.Tags) return node.metadata?.content || node.metadata?.prompt || "";
    return getNodeDefinition(node.type)?.title || node.type;
}

export function CanvasNodesTab({ ctx, view }: ComponentProps<PluginCanvasSideTab["Content"]>) {
    const statusClass: Record<string, string> = { success: "bg-highlight", loading: "bg-warning", error: "bg-error", idle: "" };
    const canvas = useMemo(() => ctx.canvas(), [ctx]);
    const snapshot = useSyncExternalStore(canvas.subscribe, canvas.getSnapshot);
    const nodes = snapshot.nodes;
    const registryVersion = useNodeRegistryVersion((state) => state.version);
    const definitions = useMemo(() => listNodeDefinitions(), [registryVersion]);
    const definitionsByType = useMemo(() => new Map(definitions.map((definition) => [definition.type, definition])), [definitions]);
    const nodeFilters = useMemo(() => {
        const options: [string, string][] = [["all", "All"]];
        for (const definition of definitions) if (definition.sidePanelFilter !== undefined) options.push([definition.type, definition.sidePanelFilter]);
        return options;
    }, [definitions]);
    const resources = useMemo(() => new Map(nodes.map((node) => [node.id, readNodeResource(node, "render", ctx.scope)])), [nodes, ctx.scope, registryVersion]);
    const [failedPreviews, setFailedPreviews] = useState<Record<string, string>>({});
    useEffect(() => { for (const resource of resources.values()) if (resource?.kind === "image") void loadImagePreview(resource.storageKey); }, [resources]);
    const selectedNodeIds = new Set(snapshot.selection.nodeIds);
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const [keyword, setKeyword] = useState("");
    const [typeFilter, setTypeFilter] = useState<string>("all");
    const [selectMode, setSelectMode] = useState(false);
    const [checked, setChecked] = useState<Set<string>>(new Set());
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
    const [exporting, setExporting] = useState(false);
    const exportImagesBusyRef = useRef(false);
    const nodeViewMode = useCanvasSidePanelStore((state) => state.nodeViewMode);
    const setNodeViewMode = useCanvasSidePanelStore((state) => state.setNodeViewMode);
    const filtered = useMemo(() => {
        const query = keyword.toLowerCase();
        return nodes.filter((node) => (typeFilter === "all" || node.type === typeFilter) && (!query || [node.title, node.metadata?.content, node.metadata?.prompt].filter(Boolean).join(" ").toLowerCase().includes(query)));
    }, [nodes, keyword, typeFilter]);
    const treeRows = useMemo(() => {
        const filteredIds = new Set(filtered.map((node) => node.id));
        const groups = new Set(nodes.filter((node) => node.type === CanvasNodeType.Group).map((node) => node.id));
        const children = new Map<string, ReadonlyCanvasNode[]>();
        filtered.forEach((node) => {
            const groupId = node.metadata?.groupId;
            if (groupId && groups.has(groupId)) children.set(groupId, [...(children.get(groupId) || []), node]);
        });
        return nodes.flatMap((node) => {
            if (node.metadata?.groupId && groups.has(node.metadata.groupId)) return [];
            if (node.type !== CanvasNodeType.Group) return filteredIds.has(node.id) ? [{ node, depth: 0, hasChildren: false }] : [];
            const groupChildren = children.get(node.id) || [];
            if (!filteredIds.has(node.id) && !groupChildren.length) return [];
            return [{ node, depth: 0, hasChildren: groupChildren.length > 0 }, ...(collapsedGroups.has(node.id) ? [] : groupChildren.map((child) => ({ node: child, depth: 1, hasChildren: false })))];
        });
    }, [collapsedGroups, filtered, nodes]);
    const exitSelect = () => { setSelectMode(false); setChecked(new Set()); };
    const toggleChecked = (id: string) => setChecked((previous) => {
        const next = new Set(previous);
        next.has(id) ? next.delete(id) : next.add(id);
        return next;
    });
    const allChecked = filtered.length > 0 && filtered.every((node) => checked.has(node.id));
    const imageCheckedIds = useMemo(() => [...checked].filter((id) => {
        const resource = resources.get(id);
        return resource?.kind === "image" && Boolean(resource.storageKey || resource.url);
    }), [checked, resources]);
    const focusTimerRef = useRef<number | null>(null);
    useEffect(() => {
        const cancel = () => { if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current); focusTimerRef.current = null; };
        ctx.signal.addEventListener("abort", cancel, { once: true });
        return () => { ctx.signal.removeEventListener("abort", cancel); cancel(); };
    }, [ctx]);
    const hoverNode = (nodeId: string | null) => {
        if (ctx.signal.aborted) return;
        try { view.setHoverNode(nodeId); }
        catch (error) { if (!ctx.signal.aborted) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error); }
    };
    const activateNode = (node: ReadonlyCanvasNode) => {
        if (ctx.signal.aborted) return;
        if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
        const focus = () => { void view.focusNode(node.id).catch((error) => { if (!ctx.signal.aborted && !(error instanceof PluginError && (error.code === "PLUGIN_INACTIVE" || error.code === "PLUGIN_SCOPE_CLOSED"))) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error); }); };
        const kind = resources.get(node.id)?.kind;
        const hasPreview = kind === "image" || kind === "video";
        if (!hasPreview) { focus(); return; }
        hoverNode(null);
        focusTimerRef.current = window.setTimeout(() => {
            focusTimerRef.current = null;
            if (!ctx.signal.aborted) focus();
        }, 180);
    };
    const handleExport = async () => {
        if (ctx.signal.aborted) return;
        const nodeIds = [...checked];
        if (!nodeIds.length) return;
        setExporting(true);
        const notice = toast.loading("Exporting selected elements…", { className: "workbench-message", duration: Infinity });
        try {
            await hostActions.canvasExportNodes({ nodeIds }, ctx.signal);
            if (ctx.signal.aborted) return;
            toast.success(`Exported ${nodeIds.length} element${nodeIds.length === 1 ? "" : "s"}`, workbenchMessageOptions.success);
            exitSelect();
        } catch (error) {
            if (!ctx.signal.aborted) {
                console.error("[canvas] export selected nodes", error);
                toast.error("Selected elements could not be fully exported. Please make sure the elements and source files are still available, then try again.", workbenchMessageOptions.error);
            }
        } finally {
            toast.dismiss(notice);
            if (!ctx.signal.aborted) setExporting(false);
        }
    };
    const handleExportImages = async () => {
        if (ctx.signal.aborted || exportImagesBusyRef.current) return;
        const nodeIds = imageCheckedIds;
        if (!nodeIds.length) return;
        exportImagesBusyRef.current = true;
        setExporting(true);
        const notice = toast.loading("Exporting images…", { className: "workbench-message", duration: Infinity });
        try {
            await hostActions.canvasExportImages({ nodeIds }, ctx.signal);
            if (ctx.signal.aborted) return;
            toast.success(`Exported ${nodeIds.length} image${nodeIds.length === 1 ? "" : "s"}`, workbenchMessageOptions.success);
            exitSelect();
        } catch (error) {
            if (!ctx.signal.aborted) {
                console.error("[canvas] export selected images", error);
                toast.error(imageExportErrorMessage(error), workbenchMessageOptions.error);
            }
        } finally {
            toast.dismiss(notice);
            exportImagesBusyRef.current = false;
            if (!ctx.signal.aborted) setExporting(false);
        }
    };

    return <div className="flex h-full flex-col" onMouseLeave={() => hoverNode(null)}>
        <div className="flex items-center gap-2 px-3 pb-1.5 pt-2.5">
            <Eyebrow>Canvas elements</Eyebrow>
            {filtered.length ? <span className="shrink-0 font-mono text-[11px] fd-nums text-faint">{filtered.length}</span> : null}
            <button type="button" onClick={() => (selectMode ? exitSelect() : setSelectMode(true))} aria-pressed={selectMode} className={cn("ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap rounded-none px-1.5 py-1 text-xs font-medium transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)", selectMode ? "text-highlight" : "text-muted-foreground hover:text-foreground")}>
                <ListChecks className="size-3.5" />{selectMode ? "Cancel" : "Select"}
            </button>
        </div>
        <div className="flex items-center gap-1.5 px-3 pb-2.5">
            <SidePanelSearch placeholder="Search nodes" value={keyword} onChange={setKeyword} />
            {selectMode ? null : <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger size="sm" aria-label="Node type" className="h-8 w-24 shrink-0 px-2 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent position="popper" className="z-[var(--z-popover)]">
                    {nodeFilters.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
            </Select>}
            <button type="button" onClick={() => setNodeViewMode(nodeViewMode === "grid" ? "list" : "grid")} className="grid size-8 shrink-0 place-items-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" title={nodeViewMode === "grid" ? "Switch to list" : "Switch to thumbnails"} aria-label={nodeViewMode === "grid" ? "Switch to list" : "Switch to thumbnails"}>
                {nodeViewMode === "grid" ? <Rows3 className="size-3.5" /> : <LayoutGrid className="size-3.5" />}
            </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {nodeViewMode === "grid" ? filtered.length ? <div className="grid gap-2 px-1 [grid-template-columns:repeat(auto-fill,minmax(88px,1fr))]">
                {filtered.map((node) => {
                    const definition = definitionsByType.get(node.type);
                    const resource = resources.get(node.id);
                    const preview = resource?.kind === "image" ? previewUrlFor(resource.storageKey) : undefined;
                    const isChecked = checked.has(node.id);
                    const active = selectMode ? isChecked : selectedNodeIds.has(node.id);
                    const verifiedPreview = preview && failedPreviews[node.id] !== preview ? preview : undefined;
                    return <button key={node.id} type="button" data-node-item onClick={() => (selectMode ? toggleChecked(node.id) : activateNode(node))} onMouseEnter={() => hoverNode(node.id)} onMouseLeave={(event) => {
                        const to = event.relatedTarget as Element | null;
                        if (!to || !to.closest("[data-node-item]")) hoverNode(null);
                    }} className={cn("group relative flex min-w-0 flex-col rounded-none p-1 text-left transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)", active && "bg-(--fd-selected)")} title={selectMode ? undefined : "Locate node"}>
                        <span className={cn("relative grid aspect-square w-full place-items-center overflow-hidden rounded-none", verifiedPreview && "border border-border bg-surface-2")}>
                            {verifiedPreview ? <OrientedImage src={verifiedPreview} alt={node.title} transform={nodeImageTransform(node)} onError={() => setFailedPreviews((value) => ({ ...value, [node.id]: verifiedPreview }))} className="size-full object-cover" /> : <span className="grid size-6 place-items-center text-muted-foreground [&_svg]:size-6">{definition?.icon ?? <FileText />}</span>}
                            {selectMode ? <span className="absolute left-1 top-1"><CheckMark checked={isChecked} /></span> : null}
                            {node.metadata?.status && node.metadata.status !== "idle" ? <span className={cn("absolute right-1 top-1 size-1.5", statusClass[node.metadata.status] || "")} aria-hidden /> : null}
                        </span>
                        <span className="mt-1 block truncate text-xs font-medium leading-snug text-foreground">{node.title || definition?.title || "Untitled node"}</span>
                    </button>;
                })}
            </div> : <div className="pt-16 text-center"><span className="fd-micro text-faint">No nodes on canvas</span></div> : treeRows.length ? <div className="space-y-0.5">
                {treeRows.map(({ node, depth, hasChildren }) => {
                    const definition = definitionsByType.get(node.type);
                    const resource = resources.get(node.id);
                    const isImage = resource?.kind === "image";
                    const preview = isImage ? previewUrlFor(resource.storageKey) : undefined;
                    const isChecked = checked.has(node.id);
                    const active = selectMode ? isChecked : selectedNodeIds.has(node.id);
                    const verifiedPreview = preview && failedPreviews[node.id] !== preview ? preview : undefined;
                    return <div key={node.id} data-node-item className={cn("group relative flex items-center rounded-none transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover)", depth && "ml-5", active && "bg-(--fd-selected)")} onMouseEnter={() => hoverNode(node.id)} onMouseLeave={(event) => {
                        const to = event.relatedTarget as Element | null;
                        if (!to || !to.closest("[data-node-item]")) hoverNode(null);
                    }}>
                        {depth ? <span aria-hidden className="pointer-events-none absolute -left-3 top-[calc(-50%-0.4rem)] h-[calc(100%+0.4rem)] w-3 border-b border-l border-border" /> : null}
                        {node.type === CanvasNodeType.Group && hasChildren ? <button type="button" onClick={() => setCollapsedGroups((previous) => previous.has(node.id) ? new Set([...previous].filter((id) => id !== node.id)) : new Set(previous).add(node.id))} className="ml-1 grid size-6 shrink-0 place-items-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" aria-label={node.title} aria-expanded={!collapsedGroups.has(node.id)}>
                            <ChevronRight className={cn("size-3.5 transition-transform duration-200 ease-[var(--ease-terminal)] motion-reduce:transition-none", !collapsedGroups.has(node.id) && "rotate-90")} />
                        </button> : null}
                        <button type="button" onClick={() => (selectMode ? toggleChecked(node.id) : activateNode(node))} className={cn("flex min-w-0 flex-1 items-center gap-3 py-2 pr-2 text-left rounded-none focus-visible:outline-1 focus-visible:outline-offset-[-1px] focus-visible:outline-(--fd-ring)", node.type === CanvasNodeType.Group && hasChildren ? "pl-0" : "pl-2")} title={selectMode ? undefined : "Locate node"}>
                            {selectMode ? <CheckMark checked={isChecked} /> : null}
                            <span className={cn("grid size-10 shrink-0 place-items-center overflow-hidden rounded-none", verifiedPreview && "border border-border bg-surface-2")}>{verifiedPreview ? <OrientedImage src={verifiedPreview} alt={node.title} transform={nodeImageTransform(node)} onError={() => setFailedPreviews((value) => ({ ...value, [node.id]: verifiedPreview }))} className="size-full object-cover" /> : <span className="grid size-5 place-items-center text-muted-foreground [&_svg]:size-5">{definition?.icon ?? <FileText />}</span>}</span>
                            <span className="min-w-0 flex-1 space-y-0.5"><span className="block truncate text-sm font-medium leading-snug text-foreground">{node.title || definition?.title || "Untitled node"}</span><span className="block truncate text-xs leading-snug text-muted-foreground">{nodePreviewText(node)}</span></span>
                            {node.metadata?.status && node.metadata.status !== "idle" ? <span className={cn("size-1.5 shrink-0", statusClass[node.metadata.status] || "")} aria-hidden /> : null}
                        </button>
                        {selectMode || !isImage ? null : <div className="flex shrink-0 flex-col items-center gap-0.5 pr-1.5"><button type="button" onClick={() => { void ctx.commands.execute(nodePreviewImage, { nodeId: node.id }, { scope: ctx.scope }).catch((error) => { if (!ctx.signal.aborted && !(error instanceof PluginError && ["PLUGIN_INACTIVE", "PLUGIN_SCOPE_CLOSED", "PLUGIN_PROJECT_CHANGED"].includes(error.code))) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error); }); }} className="grid size-7 place-items-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" aria-label="Enlarge preview" title="Enlarge preview"><Eye className="size-3.5" /></button></div>}
                    </div>;
                })}
            </div> : <div className="pt-16 text-center"><span className="fd-micro text-faint">No nodes on canvas</span></div>}
        </div>
        {selectMode ? <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5">
            <button type="button" onClick={() => setChecked(allChecked ? new Set() : new Set(filtered.map((node) => node.id)))} className="rounded-none px-2 py-1 text-xs font-medium text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)">{allChecked ? "Deselect all" : "Select all"}</button>
            <span className="font-mono text-[11px] fd-nums text-faint">{`Selected ${checked.size}`}</span>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
                <Button variant="ghost" size="xs" onClick={() => void handleExport()} disabled={!checked.size || exporting}><Download className="size-3.5" />Export selected</Button>
                <Button variant="ghost" size="xs" onClick={() => void handleExportImages()} disabled={!imageCheckedIds.length || exporting}><Download className="size-3.5" />Export images</Button>
            </div>
        </div> : null}
    </div>;
}

function CheckMark({ checked }: { checked: boolean }) {
    return <span className={cn("grid size-4 shrink-0 place-items-center rounded-none border transition-colors duration-200 ease-[var(--ease-terminal)]", checked ? "border-highlight bg-highlight text-highlight-fg" : "border-border-strong bg-transparent text-transparent")}>{checked ? <Check className="size-3" aria-hidden="true" /> : null}</span>;
}
