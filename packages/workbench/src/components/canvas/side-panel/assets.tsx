import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@infinite-canvas/plugin-sdk/ui/popover";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { ListEmpty } from "@workbench/components/ui/list-empty";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { SidePanelSearch } from "./search";
import { Folder, Image as ImageIcon, Music2, Plus, Trash2, Video } from "lucide-react";
import type { PluginCanvasSideTab } from "@infinite-canvas/plugin-sdk";
import { canvasInsertAsset } from "@infinite-canvas/plugin-sdk/builtin";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { assetKindLabels } from "@workbench/constant/labels";
import { toCanvasAssetInput } from "@workbench/lib/asset-utils";
import { runPluginCallback } from "@workbench/lib/plugins/runtime";
import { saveMediaAsset } from "@workbench/services/asset-upload";
import { getImagePreviewRevision, loadImagePreview, previewUrlFor, subscribeImagePreviews } from "@workbench/services/image-storage";
import { useAssetStore, type Asset } from "@workbench/stores/use-asset-store";
import { allAssetsFolderId, assetFolderId, assetFolderTreeCounts, defaultAssetFolder, folderChildren, folderPath } from "@workbench/lib/asset-folders";
import { defaultAssetFolderId } from "@infinite-canvas/shared/sync-records";

export function CanvasAssetsTab({ ctx, view }: ComponentProps<PluginCanvasSideTab["Content"]>) {
    const assets = useAssetStore((state) => state.assets);
    const folders = useAssetStore((state) => state.folders);
    const removeAsset = useAssetStore((state) => state.removeAsset);
    const [keyword, setKeyword] = useState("");
    const [folderId, setFolderId] = useState(allAssetsFolderId);
    const [uploading, setUploading] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const query = keyword.trim().toLowerCase();
    const counts = useMemo(() => assetFolderTreeCounts(assets, folders), [assets, folders]);
    const breadcrumb = useMemo(() => folderId === allAssetsFolderId ? [] : folderPath(folders, folderId), [folderId, folders]);
    useEffect(() => {
        if (folderId !== allAssetsFolderId && folderId !== defaultAssetFolderId && !folders.some((folder) => folder.id === folderId)) setFolderId(allAssetsFolderId);
    }, [folderId, folders]);
    const currentFolders = useMemo(() => {
        const roots = folderId === allAssetsFolderId
            ? [defaultAssetFolder, ...folderChildren(folders, null)].sort((a, b) => a.name.localeCompare(b.name, "en-US"))
            : folderChildren(folders, folderId);
        return query ? roots.filter((folder) => folder.name.toLowerCase().includes(query)) : roots;
    }, [folders, folderId, query]);
    const filtered = useMemo(() => {
        const source = folderId === allAssetsFolderId
            ? (query ? assets : [])
            : assets.filter((asset) => assetFolderId(asset, folders) === folderId);
        return source.filter((asset) => !query || asset.title.toLowerCase().includes(query));
    }, [assets, folders, folderId, query]);
    const openFolder = (id: string) => {
        setFolderId(id);
        setKeyword("");
    };
    const handleFiles = async (fileList: FileList | null) => {
        const files = Array.from(fileList || []);
        if (!files.length || ctx.signal.aborted) return;
        setUploading(true);
        const notice = toast.loading("Adding assets…", { className: "workbench-message", duration: Infinity });
        try {
            const added = await runPluginCallback(ctx, "builtin:assets", "upload", async () => {
                let count = 0;
                for (const file of files) {
                    ctx.signal.throwIfAborted();
                    const kind = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : null;
                    if (!kind) continue;
                    await saveMediaAsset(file, kind, { title: file.name || assetKindLabels[kind], folderId: folderId === allAssetsFolderId ? undefined : folderId }, ctx.signal);
                    count += 1;
                }
                return count;
            });
            if (ctx.signal.aborted) return;
            if (added) toast.success(`Added ${added} asset${added === 1 ? "" : "s"}`, workbenchMessageOptions.success);
            else toast.warning("Only image, video, or audio files are supported", workbenchMessageOptions.warning);
        } catch (error) {
            if (!ctx.signal.aborted) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
        } finally {
            toast.dismiss(notice);
            if (!ctx.signal.aborted) {
                setUploading(false);
                if (fileInputRef.current) fileInputRef.current.value = "";
            }
        }
    };
    const insertAsset = async (asset: Asset) => {
        if (ctx.signal.aborted) return;
        try { await ctx.commands.execute(canvasInsertAsset, { asset: toCanvasAssetInput(asset), position: view.getCenter() }, { scope: ctx.scope }); }
        catch (error) { if (!ctx.signal.aborted) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error); }
    };

    return <div className="flex h-full flex-col">
        <div className="flex items-center gap-1.5 px-3 pb-2 pt-2.5">
            <SidePanelSearch placeholder="Search assets" value={keyword} onChange={setKeyword} />
            <Button type="button" variant="ghost" size="sm" disabled={uploading} onClick={() => { if (!ctx.signal.aborted) fileInputRef.current?.click(); }} className="shrink-0 px-2"><Plus className="size-3.5" />Add</Button>
            <input ref={fileInputRef} type="file" accept="image/*,video/*,audio/*" multiple className="hidden" onChange={(event) => void handleFiles(event.target.files)} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {folderId !== allAssetsFolderId ? <div className="flex flex-wrap items-center gap-1 px-1.5 pb-1 pt-0.5 font-mono text-[11px] text-muted-foreground">
                <button type="button" className="rounded-none transition-colors duration-200 ease-[var(--ease-terminal)] hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" onClick={() => openFolder(allAssetsFolderId)}>All assets</button>
                {breadcrumb.map((folder) => <span key={folder.id} className="flex min-w-0 items-center gap-1">
                    <span aria-hidden className="text-faint">/</span>
                    <button type="button" aria-current={folder.id === folderId ? "page" : undefined} className="max-w-28 truncate rounded-none transition-colors duration-200 ease-[var(--ease-terminal)] hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" onClick={() => openFolder(folder.id)}>{folder.name}</button>
                </span>)}
            </div> : null}
            {currentFolders.length ? <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2 px-1 pb-2 pt-1">{currentFolders.map((folder) => <button key={folder.id} type="button" onClick={() => openFolder(folder.id)} className="relative flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-none border border-border bg-surface p-2 text-center transition-colors duration-200 ease-[var(--ease-terminal)] hover:border-border-strong hover:bg-surface-2 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)">
                <span className="absolute right-2 top-1.5 font-mono text-[10px] fd-nums text-faint">{counts.get(folder.id) ?? 0} items</span><Folder className="size-5 text-muted-foreground" /><span className="w-full truncate text-xs font-medium text-foreground">{folder.name}</span>
            </button>)}</div> : null}
            {filtered.length ? <div className="grid grid-cols-2 gap-2 px-1 pb-2 pt-1">{filtered.map((asset) => <AssetCard key={asset.id} asset={asset} onInsert={() => void insertAsset(asset)} onRemove={() => {
                if (ctx.signal.aborted) return;
                removeAsset(asset.id);
                toast.success("Asset removed", workbenchMessageOptions.success);
            }} />)}</div> : null}
            {!currentFolders.length && !filtered.length ? <ListEmpty text={query ? "No assets found" : folderId === allAssetsFolderId ? "No assets yet" : "This folder has no assets"} className="pt-16" /> : null}
        </div>
    </div>;
}

function AssetCard({ asset, onInsert, onRemove }: { asset: Asset; onInsert: () => void; onRemove: () => void }) {
    const [confirming, setConfirming] = useState(false);
    return <div className="group relative aspect-square overflow-hidden rounded-none border border-border bg-surface transition-colors duration-200 ease-[var(--ease-terminal)] hover:border-border-strong">
        <AssetCover asset={asset} />
        <div className="absolute inset-0 flex items-center justify-center gap-2.5 opacity-0 transition-opacity duration-200 ease-[var(--ease-terminal)] group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
            <button type="button" onClick={onInsert} className="grid size-8 place-items-center rounded-none border border-border bg-popover text-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" aria-label="Insert into canvas"><Plus className="size-4" /></button>
            <Popover open={confirming} onOpenChange={setConfirming}>
                <PopoverTrigger asChild>
                <button type="button" className="grid size-8 place-items-center rounded-none border border-border bg-popover text-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-error focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" aria-label="Remove asset"><Trash2 className="size-4" /></button>
                </PopoverTrigger>
                <PopoverContent side="top" role="alertdialog" aria-label="Remove this asset?" data-canvas-shortcuts-ignore className="z-[var(--z-popover)] w-auto p-3">
                    <p className="text-sm font-medium text-foreground">Remove this asset?</p>
                    <div className="mt-3 flex justify-end gap-2">
                        <Button variant="outline" size="xs" onClick={() => setConfirming(false)}>Cancel</Button>
                        <Button variant="destructive" size="xs" onClick={() => { onRemove(); setConfirming(false); }}>Remove</Button>
                    </div>
                </PopoverContent>
            </Popover>
        </div>
    </div>;
}

function AssetCover({ asset }: { asset: Asset }) {
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const [failed, setFailed] = useState<string>();
    const storageKey = asset.kind === "image" ? asset.data.storageKey : undefined;
    useEffect(() => { if (asset.kind === "image") void loadImagePreview(storageKey); }, [asset.kind, storageKey]);
    if (asset.kind === "text") return <div className="size-full overflow-hidden whitespace-pre-wrap break-words p-2.5 text-[11px] leading-snug text-muted-foreground">{asset.data.content}</div>;
    const Icon = asset.kind === "video" ? Video : asset.kind === "audio" ? Music2 : ImageIcon;
    const preview = asset.coverUrl || previewUrlFor(storageKey);
    return preview && preview !== failed ? <img src={preview} alt="" onError={() => setFailed(preview)} className="size-full object-cover transition-transform duration-300 ease-[var(--ease-terminal)] group-hover:scale-[1.03] motion-reduce:transform-none" /> : <div className="grid size-full place-items-center"><Icon className="size-6 text-muted-foreground" /></div>;
}
