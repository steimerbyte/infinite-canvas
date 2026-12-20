import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Copy, Download, ImageOff, X } from "lucide-react";
import { saveAs } from "file-saver";
import { Dialog } from "radix-ui";
import { toast } from "sonner";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Eyebrow, Hairline } from "@workbench/components/ui/functional/primitives";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { useCopyText } from "@workbench/hooks/use-copy-text";
import type { GalleryItem } from "@workbench/services/gallery/runtime";
import { galleryDownloadFilename, galleryItemTitle, galleryMetaRows, galleryOriginLabel, stepGalleryIndex } from "@workbench/services/gallery/format";
import { useGalleryImage } from "./gallery-image";

type GalleryLightboxProps = {
    items: readonly GalleryItem[];
    /** Index into `items`; -1 (or out of range) keeps the dialog closed. */
    index: number;
    onIndexChange: (index: number) => void;
    onClose: () => void;
    /** Called after the dialog unmounts so the opener can restore focus to the triggering card button. */
    onRestoreFocus: () => void;
    onNavigate: (to: string) => void;
};

export function GalleryLightbox({ items, index, onIndexChange, onClose, onRestoreFocus, onNavigate }: GalleryLightboxProps) {
    const item = index >= 0 && index < items.length ? items[index] : null;
    return (
        <Dialog.Root open={item !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
            {item ? (
                <LightboxPanel
                    item={item}
                    items={items}
                    index={index}
                    onIndexChange={onIndexChange}
                    onNavigate={onNavigate}
                    onClose={onClose}
                    onRestoreFocus={onRestoreFocus}
                />
            ) : null}
        </Dialog.Root>
    );
}

type LightboxPanelProps = {
    item: GalleryItem;
    items: readonly GalleryItem[];
    index: number;
    onIndexChange: (index: number) => void;
    onClose: () => void;
    onRestoreFocus: () => void;
    onNavigate: (to: string) => void;
};

function LightboxPanel({ item, items, index, onIndexChange, onClose, onRestoreFocus, onNavigate }: LightboxPanelProps) {
    const contentRef = useRef<HTMLDivElement>(null);
    const image = useGalleryImage(item, "original", true);
    const [broken, setBroken] = useState(false);
    const copyText = useCopyText();

    useEffect(() => {
        setBroken(false);
    }, [item.storageKey, image.url]);

    const title = galleryItemTitle(item);
    const prompt = item.prompt?.trim() ?? "";
    const metaRows = galleryMetaRows(item);
    const projectTarget = item.project ? `/canvas/${encodeURIComponent(item.project.id)}` : null;
    const hasPrevious = index > 0;
    const hasNext = index < items.length - 1;
    const originalUrl = image.status === "ready" && !broken ? image.url : null;
    const originalBlob = image.status === "ready" && !broken ? image.blob : null;

    const go = (delta: -1 | 1) => {
        const next = stepGalleryIndex(index, delta, items.length);
        if (next === index || next < 0) return;
        onIndexChange(next);
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const target = event.target;
        if (target instanceof HTMLElement && (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
        event.preventDefault();
        if (event.key === "ArrowLeft" && hasPrevious) go(-1);
        if (event.key === "ArrowRight" && hasNext) go(1);
    };

    const download = () => {
        if (!originalBlob) return;
        try {
            saveAs(originalBlob, galleryDownloadFilename(item, originalBlob.type || item.mimeType));
        } catch (error) {
            console.error("[gallery] download", error);
            toast.error("Could not save the image. Please try again.", workbenchMessageOptions.error);
        }
    };

    const openProject = () => {
        if (!projectTarget) return;
        onClose();
        onNavigate(projectTarget);
    };

    return (
        <Dialog.Portal>
            <Dialog.Overlay
                data-slot="dialog-overlay"
                className="fixed inset-0 z-[var(--z-dialog)] bg-scrim motion-safe:duration-200 motion-safe:ease-[var(--ease-terminal)] motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0"
            />
            <Dialog.Content
                ref={contentRef}
                data-slot="dialog-content"
                tabIndex={-1}
                aria-describedby={undefined}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    contentRef.current?.focus();
                }}
                onCloseAutoFocus={(event) => {
                    // Radix has no Dialog.Trigger here; prevent its fallback focus and restore to the opener instead.
                    event.preventDefault();
                    onRestoreFocus();
                }}
                onKeyDown={handleKeyDown}
                className="fixed inset-0 z-[var(--z-dialog)] flex h-dvh w-screen flex-col overflow-hidden bg-background text-foreground outline-none motion-safe:duration-200 motion-safe:ease-[var(--ease-terminal)] motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0"
            >
                <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border px-4 sm:px-6">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="fd-micro fd-nums shrink-0 text-label">{index + 1} / {items.length}</span>
                        <span aria-hidden className="h-3 w-px shrink-0 bg-border" />
                        <span className="fd-micro truncate text-faint">{galleryOriginLabel(item)}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Previous image"
                            aria-disabled={!hasPrevious}
                            className="aria-disabled:opacity-40"
                            onClick={() => { if (hasPrevious) go(-1); }}
                        >
                            <ChevronLeft aria-hidden className="size-4" />
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Next image"
                            aria-disabled={!hasNext}
                            className="aria-disabled:opacity-40"
                            onClick={() => { if (hasNext) go(1); }}
                        >
                            <ChevronRight aria-hidden className="size-4" />
                        </Button>
                        <Dialog.Close asChild>
                            <Button type="button" variant="outline" size="sm">
                                <X aria-hidden className="size-4" />Close
                            </Button>
                        </Dialog.Close>
                    </div>
                </header>

                <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] md:grid-rows-[minmax(0,1fr)]">
                    <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-well p-4 sm:p-6 md:h-full">
                        {originalUrl ? (
                            <img
                                src={originalUrl}
                                alt={title}
                                decoding="async"
                                className="max-h-full max-w-full object-contain"
                                onError={() => setBroken(true)}
                            />
                        ) : image.status === "error" || broken ? (
                            <div role="alert" className="flex max-w-sm flex-col items-center gap-2 text-center">
                                <ImageOff aria-hidden className="size-6 text-muted-foreground" />
                                <p className="text-sm font-medium text-foreground">This image could not be loaded</p>
                                <p className="text-xs leading-5 text-muted-foreground">The original file may be missing or unreadable. Its details are still shown.</p>
                            </div>
                        ) : (
                            <div role="status" className="flex flex-col items-center gap-3">
                                <div aria-hidden className="fd-skeleton h-40 w-56 max-w-full border border-border" />
                                <span className="fd-micro text-faint">Loading original…</span>
                            </div>
                        )}
                    </div>

                    <aside
                        aria-label="Image details"
                        className="flex max-h-[45dvh] min-h-0 shrink-0 flex-col overflow-hidden border-t border-border bg-surface md:h-full md:max-h-none md:border-l md:border-t-0"
                    >
                        <div className="min-h-0 flex-1 overflow-y-auto p-5">
                            <Eyebrow>Image details</Eyebrow>
                            <Dialog.Title className="fd-display mt-2 break-words text-2xl leading-tight font-light text-foreground">{title}</Dialog.Title>
                            {prompt ? (
                                <div className="mt-4 min-w-0">
                                    <p className="fd-micro text-label">Prompt</p>
                                    <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-6 text-foreground">{prompt}</p>
                                </div>
                            ) : null}
                            <Hairline className="my-4" />
                            <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-xs leading-5">
                                {metaRows.map((row) => (
                                    <div key={row.label} className="contents">
                                        <dt className="fd-micro text-label">{row.label}</dt>
                                        <dd className="fd-nums min-w-0 break-words text-foreground">
                                            {row.label === "Project" && projectTarget ? (
                                                <span className="flex min-w-0 flex-col items-start gap-1">
                                                    <span className="break-words">{row.value}</span>
                                                    <button
                                                        type="button"
                                                        onClick={openProject}
                                                        className="fd-micro inline-flex cursor-pointer items-center gap-1 text-label underline decoration-border underline-offset-2 outline-none transition-colors duration-200 ease-[var(--ease-default)] hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                                    >
                                                        Open canvas<ArrowUpRight aria-hidden className="size-3" />
                                                    </button>
                                                </span>
                                            ) : row.value}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border p-4">
                            {prompt ? (
                                <Button type="button" variant="outline" size="sm" onClick={() => void copyText(prompt, "Prompt copied")}>
                                    <Copy aria-hidden className="size-4" />Copy prompt
                                </Button>
                            ) : null}
                            <Button type="button" size="sm" disabled={!originalBlob} onClick={download}>
                                <Download aria-hidden className="size-4" />Download
                            </Button>
                            <span className="fd-micro ml-auto hidden text-faint lg:inline" aria-hidden>← → navigate</span>
                        </div>
                    </aside>
                </div>
            </Dialog.Content>
        </Dialog.Portal>
    );
}
