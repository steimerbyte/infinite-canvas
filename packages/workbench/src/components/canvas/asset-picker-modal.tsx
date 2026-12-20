import { assetKindLabels } from "@workbench/constant/labels";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, CircleAlert, Folder, LoaderCircle, Music2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { CanvasDialog } from "./canvas-dialog";
import { ListEmpty } from "@workbench/components/ui/list-empty";
import { ListPagination } from "@workbench/components/ui/list-pagination";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";

import type { CanvasAssetInput } from "@infinite-canvas/plugin-sdk";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { getImagePreviewRevision, loadImagePreview, subscribeImagePreviews } from "@workbench/services/image-storage";
import { assetCoverUrl, useAssetStore, type Asset } from "@workbench/stores/use-asset-store";
import { toCanvasAssetInput } from "@workbench/lib/asset-utils";
import { allAssetsFolderId, assetFolderId, assetFolderTreeCounts, defaultAssetFolder, folderChildren, folderPath } from "@workbench/lib/asset-folders";

type Props = {
    open: boolean;
    parentSignal?: AbortSignal;
    onInsert: (payload: CanvasAssetInput, signal: AbortSignal) => Promise<void | boolean>;
    onClose: () => void;
    acceptKinds?: Asset["kind"][];
    title?: string;
    actionLabel?: string;
};

type PickAsset = (asset: Asset) => Promise<void>;

export function AssetPickerModal({ open, parentSignal, onInsert, onClose, acceptKinds, title, actionLabel }: Props) {
    const current = useRef<AbortController | null>(null);
    const pending = useRef<AbortController | null>(null);
    const [view, setView] = useState<{ parentSignal?: AbortSignal; controller: AbortController } | null>(null);
    useLayoutEffect(() => {
        if (!open) return;
        const controller = new AbortController();
        const close = () => controller.abort();
        current.current = controller;
        parentSignal?.addEventListener("abort", close, { once: true });
        if (parentSignal?.aborted) close();
        setView({ parentSignal, controller });
        return () => {
            close();
            parentSignal?.removeEventListener("abort", close);
            if (current.current === controller) current.current = null;
        };
    }, [open, parentSignal]);
    const insert: PickAsset = async (asset) => {
        if (!open || !view || view.parentSignal !== parentSignal || view.controller.signal.aborted) return;
        const { controller } = view;
        pending.current?.abort();
        const choice = new AbortController();
        pending.current = choice;
        const signal = AbortSignal.any([controller.signal, choice.signal]);
        try {
            const accepted = await onInsert(toCanvasAssetInput(asset), signal);
            if (accepted === false || signal.aborted || current.current !== controller) return;
            controller.abort();
            onClose();
        } catch (error) {
            if (!signal.aborted && !(error instanceof PluginError && (error.code === "PLUGIN_INACTIVE" || error.code === "PLUGIN_SCOPE_CLOSED"))) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
        } finally {
            if (pending.current === choice) pending.current = null;
        }
    };
    return (
        <CanvasDialog title={title ?? "Select Assets"} open={open} width={860} top onClose={() => { current.current?.abort(); onClose(); }}>
            <div className="min-h-[min(480px,60dvh)]"><MyAssetsTab onInsert={insert} acceptKinds={acceptKinds} actionLabel={actionLabel} /></div>
        </CanvasDialog>
    );
}

const PAGE_SIZE = 8;

const assetKinds = ["text", "image", "video", "audio"] as const;

function PickerCard({ asset, onPick, actionLabel }: { asset: Asset; onPick: PickAsset; actionLabel?: string }) {
    const [failed, setFailed] = useState<string>();
    const { title, kind } = asset;
    const cover = assetCoverUrl(asset);
    return (
        <button
            type="button"
            className="group relative cursor-pointer overflow-hidden rounded-none border border-border bg-surface text-left transition-colors duration-200 ease-[var(--ease-terminal)] hover:border-border-strong focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)"
            onClick={() => void onPick(asset)}
        >
            {cover && cover !== failed ? (
                <img src={cover} alt={title} onError={() => setFailed(cover)} className="aspect-[4/3] w-full object-cover" />
            ) : (
                <div className="flex aspect-[4/3] items-center justify-center bg-surface-2 p-3 text-center text-xs leading-5 text-muted-foreground">{kind === "audio" ? <Music2 aria-hidden className="size-6" /> : title}</div>
            )}
            <div className="p-2.5">
                <div className="flex items-center justify-between gap-2">
                    <span className="line-clamp-1 text-xs font-medium text-foreground">{title}</span>
                    <span className="shrink-0 border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.6px] text-label">{assetKindLabels[kind]}</span>
                </div>
            </div>
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center border-t border-border bg-popover/90 text-sm font-medium text-foreground opacity-0 transition-opacity duration-200 ease-[var(--ease-terminal)] group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none">{actionLabel ?? "Insert"}</div>
        </button>
    );
}

function MyAssetsTab({ onInsert, acceptKinds, actionLabel }: { onInsert: PickAsset; acceptKinds?: Asset["kind"][]; actionLabel?: string }) {
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const assets = useAssetStore((state) => state.assets);
    const folders = useAssetStore((state) => state.folders);
    const hydrated = useAssetStore((state) => state.hydrated);
    const loadError = useAssetStore((state) => state.loadError);
    const [retrying, setRetrying] = useState(false);
    const retryPending = useRef(false);
    useEffect(() => { for (const asset of assets) if (asset.kind === "image") void loadImagePreview(asset.data.storageKey); }, [assets]);
    const acceptKey = acceptKinds?.join(",") ?? "";
    const allowedKinds = useMemo(() => {
        const accepted = acceptKey ? new Set(acceptKey.split(",")) : null;
        return assetKinds.filter((kind) => !accepted || accepted.has(kind));
    }, [acceptKey]);
    const kindOptions = allowedKinds.length === 1 ? [...allowedKinds] : ["all", ...allowedKinds];
    const [keyword, setKeyword] = useState("");
    const [kindFilter, setKindFilter] = useState<string>(() => allowedKinds.length === 1 ? allowedKinds[0] : "all");
    const [folder, setFolder] = useState<string>(allAssetsFolderId);
    const [page, setPage] = useState(1);

    useEffect(() => {
        setKindFilter(allowedKinds.length === 1 ? allowedKinds[0] : "all");
        setPage(1);
    }, [allowedKinds]);

    const valid = useMemo(() => assets.filter((asset) => allowedKinds.includes(asset.kind)), [assets, allowedKinds]);
    const counts = useMemo(() => assetFolderTreeCounts(valid, folders), [valid, folders]);
    const breadcrumb = useMemo(() => folder === allAssetsFolderId ? [] : folderPath(folders, folder), [folder, folders]);
    const showFolders = kindFilter === "all" || allowedKinds.length === 1;
    const visibleFolders = useMemo(() => {
        if (!showFolders) return [];
        const roots = folder === allAssetsFolderId
            ? [defaultAssetFolder, ...folderChildren(folders, null)].sort((a, b) => a.name.localeCompare(b.name, "en-US"))
            : folderChildren(folders, folder);
        const query = keyword.trim().toLowerCase();
        return query ? roots.filter((item) => item.name.toLowerCase().includes(query)) : roots;
    }, [folders, folder, keyword, showFolders]);

    const filtered = useMemo(() => {
        const query = keyword.trim().toLowerCase();
        const rootOnly = folder === allAssetsFolderId && !query && kindFilter === "all";
        const source = folder === allAssetsFolderId ? valid : valid.filter((asset) => assetFolderId(asset, folders) === folder);
        return (rootOnly ? [] : source)
            .filter((asset) => kindFilter === "all" || asset.kind === kindFilter)
            .filter((asset) => !query || asset.title.toLowerCase().includes(query));
    }, [valid, folders, folder, keyword, kindFilter]);

    const visible = useMemo(() => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [filtered, page]);

    useEffect(() => {
        const maxPage = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
        setPage((value) => Math.min(value, maxPage));
    }, [filtered.length]);

    const openFolder = (id: string) => {
        setFolder(id);
        setKeyword("");
        setPage(1);
    };

    const retryLoad = async () => {
        if (retryPending.current) return;
        retryPending.current = true;
        setRetrying(true);
        try { await useAssetStore.persist.rehydrate(); }
        catch (error) { console.error("[asset-picker] reload", error); }
        finally { retryPending.current = false; setRetrying(false); }
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <label className="relative flex w-56 max-w-full items-center">
                    <Search aria-hidden className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
                    <Input aria-label="Search assets" className="h-8 pl-8 pr-8 text-sm" placeholder="Search assets" value={keyword} onChange={(event) => { setPage(1); setKeyword(event.target.value); }} />
                    {keyword && <button type="button" aria-label="Clear search" className="absolute right-1.5 rounded-none p-0.5 text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" onClick={(event) => { setPage(1); setKeyword(""); event.currentTarget.parentElement?.querySelector("input")?.focus(); }}><X className="size-3.5" /></button>}
                </label>
                <div className="flex gap-1.5">
                    {kindOptions.map((option) => (
                        <button type="button" key={option} aria-pressed={kindFilter === option} className={cn("inline-flex h-7 shrink-0 items-center rounded-none border px-2 font-mono text-[10px] uppercase tracking-[0.6px] transition-colors duration-200 ease-[var(--ease-terminal)] focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)", kindFilter === option ? "border-highlight-border bg-highlight-soft text-highlight" : "border-border text-muted-foreground hover:border-border-strong hover:text-foreground")}
                            onClick={() => { setPage(1); setKindFilter(option); }}>
                            {option === "all" ? "All" : assetKindLabels[option]}
                        </button>
                    ))}
                </div>
            </div>

            {folder !== allAssetsFolderId ? <div className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-muted-foreground">
                <button type="button" className="cursor-pointer rounded-none transition-colors duration-200 ease-[var(--ease-terminal)] hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" onClick={() => { setFolder(allAssetsFolderId); setKeyword(""); setPage(1); }}>All assets</button>
                {breadcrumb.map((item) => <span key={item.id} className="flex min-w-0 items-center gap-1">
                    <span aria-hidden className="text-faint">/</span>
                    <button type="button" aria-current={item.id === folder ? "page" : undefined} className="max-w-40 cursor-pointer truncate rounded-none transition-colors duration-200 ease-[var(--ease-terminal)] hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" onClick={() => openFolder(item.id)}>{item.name}</button>
                </span>)}
            </div> : null}

            {loadError ? (
                <div role="alert" className="flex flex-col items-center gap-2 py-10 text-center text-sm">
                    <CircleAlert aria-hidden className="size-5 text-error" />
                    <p className="font-medium text-foreground">Could not load assets</p>
                    <p className="max-w-md text-muted-foreground">{loadError}</p>
                    <Button type="button" variant="outline" size="sm" aria-busy={retrying} disabled={retrying} onClick={() => void retryLoad()}>
                        {retrying && <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />}
                        Try again
                    </Button>
                </div>
            ) : !hydrated ? (
                <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                    <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />
                    Loading assets…
                </div>
            ) : <>
                {visibleFolders.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {visibleFolders.map((item) => <button type="button" key={item.id} className="flex min-h-[132px] min-w-0 flex-col justify-between rounded-none border border-border bg-surface p-3.5 text-left transition-colors duration-200 ease-[var(--ease-terminal)] hover:border-border-strong hover:bg-surface-2 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" onClick={() => openFolder(item.id)}>
                        <span className="flex min-w-0 items-start justify-between gap-2">
                            <span className="line-clamp-1 text-sm font-medium text-foreground">{item.name}</span>
                            <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        </span>
                        <Folder aria-hidden className="my-2 size-9 self-center text-muted-foreground" strokeWidth={1.4} />
                        <span className="font-mono text-[11px] fd-nums text-muted-foreground">{counts.get(item.id) ?? 0} items</span>
                    </button>)}
                </div> : null}

                {visible.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {visible.map((asset) => <PickerCard key={asset.id} asset={asset} onPick={onInsert} actionLabel={actionLabel} />)}
                </div> : null}

                {!visibleFolders.length && !visible.length ? <ListEmpty text={keyword.trim() ? "No assets found" : folder === allAssetsFolderId ? "No assets yet" : "This folder has no assets"} className="py-10" /> : null}

                {filtered.length > PAGE_SIZE && <div className="flex justify-center">
                    <ListPagination current={page} pageSize={PAGE_SIZE} total={filtered.length} onChange={setPage} showSizeChanger={false} />
                </div>}
            </>}
        </div>
    );
}
