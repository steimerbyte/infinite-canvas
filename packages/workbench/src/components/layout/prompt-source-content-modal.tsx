import { Badge } from "@infinite-canvas/plugin-sdk/ui/badge";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@infinite-canvas/plugin-sdk/ui/table";
import Pagination from "@rc-component/pagination";
import { ChevronLeft, ChevronRight, Copy, Ellipsis, FolderPlus, Inbox, LoaderCircle, RefreshCw, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { PromptDetailDialog } from "@workbench/components/prompts/prompt-detail-dialog";
import { useCopyText } from "@workbench/hooks/use-copy-text";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { fetchSourcePrompts, refreshSource, type Prompt } from "@workbench/services/api/prompts";
import { savePromptAssets } from "@workbench/services/prompt-assets";
import type { PromptSource } from "@workbench/services/api/prompt-source-presets";
import "./prompt-source-content-modal.css";

const pageSize = 10;

export function PromptSourceContentModal({ source, open, signal, trigger, onClose }: { source: PromptSource; open: boolean; signal: AbortSignal; trigger: HTMLButtonElement; onClose: () => void }) {
    const [items, setItems] = useState<Prompt[]>([]);
    const [page, setPage] = useState(1);
    const table = useRef<HTMLTableElement>(null);
    const [loading, setLoading] = useState(false);
    const [detail, setDetail] = useState<{ prompt: Prompt; container: HTMLElement | null } | null>(null);
    const copyText = useCopyText();
    const activeView = useRef<AbortSignal | null>(null);
    const reading = useRef<AbortSignal | null>(null);
    const [saving, setSaving] = useState<string[]>([]);
    const load = useCallback(async (force: boolean) => {
        const view = activeView.current;
        if (!view || view.aborted || reading.current === view) return;
        reading.current = view;
        setLoading(true);
        try {
            if (force) await refreshSource(source.id);
            if (view.aborted) return;
            const next = await fetchSourcePrompts(source.id);
            if (!view.aborted) {
                setItems(next);
                setPage((current) => Math.max(1, Math.min(current, Math.ceil(next.length / pageSize))));
            }
        } catch (error) {
            if (!view.aborted) {
                console.error("[prompts] read source content", error);
                toast.error("Failed to fetch prompts. Please try again.", workbenchMessageOptions.error);
            }
        } finally {
            if (reading.current === view) reading.current = null;
            if (!view.aborted) setLoading(false);
        }
    }, [source]);
    useLayoutEffect(() => {
        setDetail(null);
        setSaving([]);
        setItems([]);
        setPage(1);
        if (!open) return;
        const controller = new AbortController();
        activeView.current = AbortSignal.any([signal, controller.signal]);
        void load(false);
        return () => controller.abort();
    }, [open, signal, load]);

    const copyPrompt = (text: string) => {
        const view = activeView.current;
        if (view) void copyText(text, "Prompt copied", view);
    };

    const saveAsset = async (item: Prompt) => {
        const view = activeView.current;
        if (!view || view.aborted || item.sourceId !== source.id) return;
        setSaving((current) => [...current, item.id]);
        try {
            const result = await savePromptAssets(item, view);
            if (view.aborted) return;
            if (result.imageFailed) toast.warning("Text added, but the cover image could not be saved right now.", workbenchMessageOptions.warning);
            else toast.success("Added to My Assets", workbenchMessageOptions.success);
        } catch (error) {
            console.error("[prompts] save source asset", error);
            if (!view.aborted) toast.error("Unable to save asset right now. Please try again.", workbenchMessageOptions.error);
        } finally {
            if (!view.aborted) setSaving((current) => current.filter((id) => id !== item.id));
        }
    };

    return (
        <>
            <Dialog.Root open={open} onOpenChange={(next) => {
                if (next) return;
                if (detail) setDetail(null);
                else onClose();
            }}>
                <Dialog.Portal container={trigger.closest<HTMLElement>('[role="dialog"]')}>
                    <Dialog.Overlay className="prompt-content-overlay fixed inset-0 z-[1100] overflow-y-auto bg-scrim px-2">
                        <Dialog.Content className="prompt-content settings-network relative mx-auto mb-6 w-full max-w-[980px] rounded-none border border-border bg-popover px-6 py-5 font-sans text-sm leading-[1.57143] text-popover-foreground shadow-dialog outline-none"
                            onEscapeKeyDown={(event) => event.stopPropagation()} onCloseAutoFocus={(event) => {
                                event.preventDefault();
                                if (!signal.aborted && trigger.isConnected && (document.activeElement === document.body || event.currentTarget instanceof HTMLElement && event.currentTarget.contains(document.activeElement))) trigger.focus({ preventScroll: true });
                            }}>
                            <Dialog.Close aria-label="Close" className="fd-focus-visible absolute top-3 right-3 grid size-8 place-items-center rounded-none border border-transparent text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:border-border hover:bg-(--fd-hover) hover:text-foreground"><X aria-hidden className="size-4" /></Dialog.Close>
                            <header className="mb-2 flex flex-wrap items-center justify-between gap-2 pr-6">
                                <div className="min-w-0">
                                    <Dialog.Title className="m-0 break-words font-heading text-xl leading-tight font-light">{source.name} · Prompt content</Dialog.Title>
                                    <Dialog.Description className="fd-nums mt-0.5 text-xs text-muted-foreground">{items.length} items</Dialog.Description>
                                </div>
                                <Button type="button" size="xs" variant="outline" aria-disabled={loading} aria-busy={loading} onClick={() => void load(true)}>
                                    {loading ? <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" /> : <RefreshCw aria-hidden className="size-3.5" />}Refresh now
                                </Button>
                            </header>
                            <div className="relative" aria-busy={loading}>
                                <Table ref={table} className="prompt-content-table table-fixed">
                                    <colgroup><col className="w-[72px]" /><col /><col className="w-[200px]" /><col className="w-[210px]" /></colgroup>
                                    <TableHeader className="sticky top-0 z-1">
                                        <TableRow>{["Cover", "Title", "Tags", "Actions"].map((heading) => <TableHead key={heading} scope="col">{heading}</TableHead>)}</TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {items.slice((page - 1) * pageSize, page * pageSize).map((item) => <TableRow key={item.id}>
                                            <TableCell>{item.coverUrl ? <img src={item.coverUrl} alt="" className="size-12 rounded-none border border-border object-cover" /> : <div className="size-12 rounded-none border border-border bg-well" />}</TableCell>
                                            <TableCell>
                                                <div className="truncate font-medium text-foreground">{item.title}</div>
                                                <p className="mt-0.5 line-clamp-2 whitespace-normal text-xs text-muted-foreground">{item.prompt}</p>
                                            </TableCell>
                                            <TableCell><div className="flex flex-wrap gap-1">{item.tags.slice(0, 4).map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}</div></TableCell>
                                            <TableCell><div className="flex flex-wrap gap-1">
                                                <Button type="button" size="xs" variant="ghost" aria-label="Copy" onClick={() => copyPrompt(item.prompt)}><Copy aria-hidden className="size-3.5" />Copy</Button>
                                                <Button type="button" size="xs" variant="ghost" aria-label="Details" onClick={(event) => setDetail({ prompt: item, container: event.currentTarget.closest<HTMLElement>('[role="dialog"]') })}>Details</Button>
                                                <Button type="button" size="xs" variant="ghost" aria-disabled={saving.includes(item.id)} aria-busy={saving.includes(item.id)} onClick={() => void saveAsset(item)}>
                                                    {saving.includes(item.id) ? <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" /> : <FolderPlus aria-hidden className="size-3.5" />}Add to My Assets
                                                </Button>
                                            </div></TableCell>
                                        </TableRow>)}
                                        {!items.length && <TableRow><TableCell colSpan={4}>
                                            <div className="grid min-h-24 place-content-center justify-items-center gap-2 text-muted-foreground">
                                                <Inbox aria-hidden className="size-9 text-faint" />No prompts
                                            </div>
                                        </TableCell></TableRow>}
                                    </TableBody>
                                </Table>
                                {loading && <div className="absolute inset-0 grid place-items-center bg-page/60" role="status" aria-label="Fetching prompts"><LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" /></div>}
                            </div>
                            {items.length > 0 && <nav aria-label="Prompt content pagination" className="my-4">
                                <Pagination prefixCls="prompt-content-pages" current={page} pageSize={pageSize} total={items.length} showSizeChanger={false}
                                    onChange={(next) => { setPage(next); table.current?.parentElement?.scrollTo({ top: 0 }); }}
                                    prevIcon={<button type="button" tabIndex={-1} aria-label="Previous page"><ChevronLeft /></button>}
                                    nextIcon={<button type="button" tabIndex={-1} aria-label="Next page"><ChevronRight /></button>}
                                    jumpPrevIcon={<Ellipsis />} jumpNextIcon={<Ellipsis />} />
                            </nav>}
                        </Dialog.Content>
                    </Dialog.Overlay>
                </Dialog.Portal>
            </Dialog.Root>
            <PromptDetailDialog container={detail?.container} prompt={detail?.prompt ?? null} onClose={() => setDetail(null)} onCopy={copyPrompt} onSaveAsset={saveAsset} />
        </>
    );
}
