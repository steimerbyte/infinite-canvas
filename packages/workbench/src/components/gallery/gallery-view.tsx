import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ImageOff, Images, LoaderCircle, Search, Sparkles, X } from "lucide-react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import type { GallerySort } from "@infinite-canvas/shared/gallery";
import { Eyebrow, Toolbar } from "@workbench/components/ui/functional/primitives";
import { useGeneratedGallery } from "@workbench/hooks/use-generated-gallery";
import type { GalleryItem } from "@workbench/services/gallery/runtime";
import {
    formatGalleryDate,
    formatGalleryDimensions,
    formatGalleryFileSize,
    formatGalleryMime,
    galleryEmptyState,
    galleryErrorMessage,
    galleryItemPromptExcerpt,
    galleryItemTitle,
    galleryOriginLabel,
    galleryThumbnailFit,
    resolveGallerySelection,
} from "@workbench/services/gallery/format";
import {
    GALLERY_ORIGIN_ALL,
    GALLERY_PROJECT_ALL,
    GALLERY_PROJECT_CREATE,
    GALLERY_PROJECT_UNASSIGNED,
    hasActiveGalleryFilters,
    type GalleryOriginFilter,
    type HomeSearchPatch,
    type HomeSearchState,
    type SearchUpdateOptions,
} from "@workbench/services/gallery/url-state";
import { GalleryImagePlaceholder, useGalleryImage, useGalleryVisibility } from "./gallery-image";
import { GalleryLightbox } from "./gallery-lightbox";

export type GalleryProjectOption = { id: string; title?: string | null };

type GalleryViewProps = {
    state: HomeSearchState;
    projects: readonly GalleryProjectOption[];
    onChange: (patch: HomeSearchPatch, options?: SearchUpdateOptions) => void;
    onNavigate: (to: string) => void;
};

const ORIGIN_OPTIONS: ReadonlyArray<{ value: GalleryOriginFilter; label: string }> = [
    { value: GALLERY_ORIGIN_ALL, label: "All sources" },
    { value: "generated", label: "Generated" },
    { value: "uploaded", label: "Uploaded" },
];

const SORT_OPTIONS: ReadonlyArray<{ value: GallerySort; label: string }> = [
    { value: "newest", label: "Newest first" },
    { value: "oldest", label: "Oldest first" },
];

const BUILT_IN_PROJECT_VALUES = new Set<string>([GALLERY_PROJECT_ALL, GALLERY_PROJECT_CREATE, GALLERY_PROJECT_UNASSIGNED]);

export function GalleryView({ state, projects, onChange, onNavigate }: GalleryViewProps) {
    const [searchInput, setSearchInput] = useState(state.query);
    const [selectedId, setSelectedId] = useState<string | null>(null);

    useEffect(() => {
        setSearchInput((current) => (current.trim() === state.query ? current : state.query));
    }, [state.query]);

    const deferredQuery = useDeferredValue(state.query);
    const { query, items, total } = useGeneratedGallery({
        q: deferredQuery,
        project: state.project,
        origin: state.origin,
        sort: state.sort,
    });
    const filtersActive = hasActiveGalleryFilters(state);

    const projectOptions = useMemo(() => {
        const options = new Map<string, string>();
        for (const project of projects) {
            const id = project.id?.trim();
            if (!id || BUILT_IN_PROJECT_VALUES.has(id)) continue;
            options.set(id, project.title?.trim() || "Untitled canvas");
        }
        if (state.project !== GALLERY_PROJECT_ALL && state.project !== GALLERY_PROJECT_CREATE && state.project !== GALLERY_PROJECT_UNASSIGNED && !options.has(state.project)) {
            const linkedTitle = items.find((item) => item.project?.id === state.project)?.project?.title?.trim();
            options.set(state.project, linkedTitle || "Selected project");
        }
        return [...options.entries()].map(([id, title]) => ({ id, title }));
    }, [projects, state.project, items]);

    const projectLabels = useMemo(() => {
        const labels = new Map<string, string>([
            [GALLERY_PROJECT_ALL, "All projects"],
            [GALLERY_PROJECT_CREATE, "Create"],
            [GALLERY_PROJECT_UNASSIGNED, "Unassigned"],
        ]);
        for (const option of projectOptions) labels.set(option.id, option.title);
        return labels;
    }, [projectOptions]);

    const changeSearch = (value: string) => {
        setSearchInput(value);
        const next = value.trim();
        if (next !== state.query) onChange({ query: next }, { replace: true });
    };

    const clearFilters = useCallback(() => {
        setSearchInput("");
        onChange({ query: "", project: GALLERY_PROJECT_ALL, origin: GALLERY_ORIGIN_ALL });
    }, [onChange]);

    const selectedIndex = resolveGallerySelection(items, selectedId);
    useEffect(() => {
        if (selectedId && selectedIndex < 0) setSelectedId(null);
    }, [selectedId, selectedIndex]);

    const lightboxOpen = selectedIndex >= 0;
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const wasLightboxOpenRef = useRef(false);

    const openLightbox = useCallback((itemId: string, trigger: HTMLButtonElement) => {
        triggerRef.current = trigger;
        setSelectedId(itemId);
    }, []);

    // Restores keyboard focus to the card button that opened the lightbox after the dialog unmounts.
    const restoreTriggerFocus = useCallback(() => {
        const trigger = triggerRef.current;
        triggerRef.current = null;
        if (!trigger) return;
        const focusTrigger = () => {
            if (trigger.isConnected) trigger.focus({ preventScroll: true });
        };
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(focusTrigger);
        else queueMicrotask(focusTrigger);
    }, []);

    useEffect(() => {
        if (wasLightboxOpenRef.current && !lightboxOpen) restoreTriggerFocus();
        wasLightboxOpenRef.current = lightboxOpen;
    }, [lightboxOpen, restoreTriggerFocus]);

    const sentinelRef = useRef<HTMLDivElement | null>(null);
    const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
    useEffect(() => {
        const node = sentinelRef.current;
        if (!node || !hasNextPage || typeof IntersectionObserver === "undefined") return;
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
        }, { rootMargin: "320px 0px" });
        observer.observe(node);
        return () => observer.disconnect();
    }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

    const emptyKind = galleryEmptyState({ total, itemCount: items.length, hasFilters: filtersActive });
    const activeFilterLabels: string[] = [];
    if (state.query) activeFilterLabels.push(`search "${state.query}"`);
    if (state.origin !== GALLERY_ORIGIN_ALL) activeFilterLabels.push(`source ${state.origin === "generated" ? "Generated" : "Uploaded"}`);
    if (state.project !== GALLERY_PROJECT_ALL) activeFilterLabels.push(`project ${projectLabels.get(state.project) ?? state.project}`);

    const countLabel = query.isPending
        ? "Loading gallery"
        : query.isError && items.length === 0
            ? "Gallery unavailable"
            : `${total} ${total === 1 ? "image" : "images"}${filtersActive ? " · filtered" : ""}`;

    const handleLightboxIndex = (nextIndex: number) => {
        const next = items[nextIndex];
        if (next) setSelectedId(next.id);
    };

    return (
        <div>
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
                <div className="min-w-0">
                    <Eyebrow>Image archive</Eyebrow>
                    <h2 className="fd-display mt-2 text-2xl leading-tight font-light text-foreground sm:text-[28px]">Gallery</h2>
                    <p className="mt-1.5 text-sm text-muted-foreground">Every generated and uploaded image across your workspace.</p>
                </div>
                <p className="fd-micro fd-nums text-label" aria-live="polite">{countLabel}</p>
            </div>

            <Toolbar className="mt-4 flex-wrap" aria-label="Gallery filters">
                <form role="search" className="relative min-w-[200px] flex-1" onSubmit={(event) => event.preventDefault()}>
                    <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        value={searchInput}
                        onChange={(event) => changeSearch(event.target.value)}
                        placeholder="Search title, prompt, or project"
                        aria-label="Search generated and uploaded images"
                        autoComplete="off"
                        spellCheck={false}
                        className="pl-9 pr-9"
                    />
                    {searchInput ? (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => changeSearch("")}
                            className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 cursor-pointer place-items-center text-muted-foreground outline-none transition-colors duration-200 ease-[var(--ease-default)] hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                            <X aria-hidden className="size-3.5" />
                        </button>
                    ) : null}
                </form>

                <Select value={state.origin} onValueChange={(value) => onChange({ origin: value as GalleryOriginFilter })}>
                    <SelectTrigger aria-label="Filter by origin" className="w-[164px] max-w-full">
                        <SelectValue placeholder="All sources" />
                    </SelectTrigger>
                    <SelectContent>
                        {ORIGIN_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                <Select value={state.project} onValueChange={(value) => onChange({ project: value })}>
                    <SelectTrigger aria-label="Filter by project" className="w-[188px] max-w-full">
                        <SelectValue placeholder="All projects" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={GALLERY_PROJECT_ALL}>All projects</SelectItem>
                        <SelectItem value={GALLERY_PROJECT_CREATE}>Create</SelectItem>
                        <SelectItem value={GALLERY_PROJECT_UNASSIGNED}>Unassigned</SelectItem>
                        {projectOptions.map((project) => (
                            <SelectItem key={project.id} value={project.id}>{project.title}</SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                <Select value={state.sort} onValueChange={(value) => onChange({ sort: value as GallerySort })}>
                    <SelectTrigger aria-label="Sort order" className="w-[148px] max-w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {SORT_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                {filtersActive ? (
                    <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                        <X aria-hidden className="size-4" />Clear filters
                    </Button>
                ) : null}
            </Toolbar>

            {query.isPending ? (
                <GallerySkeletonGrid />
            ) : query.isError && items.length === 0 ? (
                <div role="alert" className="mt-4 flex flex-col items-center gap-3 border border-border bg-surface px-6 py-12 text-center">
                    <ImageOff aria-hidden className="size-5 text-error" />
                    <div className="max-w-md space-y-1">
                        <p className="text-sm font-medium text-foreground">Could not load the gallery</p>
                        <p className="text-sm text-muted-foreground">{galleryErrorMessage(query.error)}</p>
                    </div>
                    <Button type="button" variant="outline" size="sm" disabled={query.isFetching} aria-busy={query.isFetching} onClick={() => void query.refetch()}>
                        {query.isFetching ? <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" /> : null}
                        Try again
                    </Button>
                </div>
            ) : emptyKind === "no-match" ? (
                <div className="mt-4 flex flex-col items-center gap-3 border border-dashed border-border px-6 py-14 text-center">
                    <Images aria-hidden className="size-5 text-muted-foreground" />
                    <div className="max-w-md space-y-1">
                        <p className="text-sm font-medium text-foreground">No images match your filters</p>
                        <p className="text-sm text-muted-foreground">
                            {activeFilterLabels.length > 0 ? `Active filters: ${activeFilterLabels.join(", ")}.` : "No images match the current filters."} Try a different search, source, or project.
                        </p>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>
                </div>
            ) : emptyKind === "empty" ? (
                <div className="mt-4 flex flex-col items-center gap-3 border border-dashed border-border px-6 py-14 text-center">
                    <Images aria-hidden className="size-5 text-muted-foreground" />
                    <div className="max-w-md space-y-1">
                        <p className="text-sm font-medium text-foreground">No images yet</p>
                        <p className="text-sm text-muted-foreground">Generate an image in Create, on a canvas, or upload one to your assets and it will show up here.</p>
                    </div>
                    <Button type="button" size="sm" onClick={() => onNavigate("/create")}>
                        <Sparkles aria-hidden className="size-4" />Create image
                    </Button>
                </div>
            ) : (
                <ul className="mt-4 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-3 xl:grid-cols-4">
                    {items.map((item) => (
                        <GalleryCard key={item.id} item={item} onOpen={(trigger) => openLightbox(item.id, trigger)} />
                    ))}
                </ul>
            )}

            {items.length > 0 ? (
                <div className="mt-6 flex flex-col items-center gap-2">
                    <p className="fd-micro fd-nums text-faint" aria-live="polite">{items.length} of {total} shown</p>
                    {query.isFetchNextPageError ? (
                        <div role="alert" className="flex flex-wrap items-center justify-center gap-2 text-sm text-error">
                            <span>Could not load more images.</span>
                            <Button type="button" variant="outline" size="xs" onClick={() => void fetchNextPage()}>Try again</Button>
                        </div>
                    ) : null}
                    {hasNextPage ? (
                        <>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isFetchingNextPage}
                                aria-busy={isFetchingNextPage}
                                onClick={() => void fetchNextPage()}
                            >
                                {isFetchingNextPage ? <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" /> : null}
                                {isFetchingNextPage ? "Loading images…" : "Load more"}
                            </Button>
                            <div ref={sentinelRef} aria-hidden className="h-1 w-full" />
                        </>
                    ) : (
                        <p className="fd-micro text-faint">End of gallery</p>
                    )}
                </div>
            ) : null}

            <GalleryLightbox
                items={items}
                index={selectedIndex}
                onIndexChange={handleLightboxIndex}
                onClose={() => setSelectedId(null)}
                onRestoreFocus={restoreTriggerFocus}
                onNavigate={(to) => {
                    triggerRef.current = null;
                    onNavigate(to);
                }}
            />
        </div>
    );
}

function GallerySkeletonGrid() {
    return (
        <div role="status" aria-busy="true" className="mt-4">
            <span className="sr-only">Loading gallery…</span>
            <div aria-hidden className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                {Array.from({ length: 8 }, (_, index) => (
                    <div key={index} className="border border-border bg-surface">
                        <div className="fd-skeleton aspect-[4/3] w-full border-b border-border" />
                        <div className="space-y-2 p-3">
                            <div className="fd-skeleton h-3 w-2/3" />
                            <div className="fd-skeleton h-2.5 w-1/2" />
                            <div className="fd-skeleton h-2 w-full" />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

function GalleryCard({ item, onOpen }: { item: GalleryItem; onOpen: (trigger: HTMLButtonElement) => void }) {
    const [ref, visible] = useGalleryVisibility<HTMLButtonElement>();
    const image = useGalleryImage(item, "thumbnail", visible);
    const [broken, setBroken] = useState(false);

    useEffect(() => {
        setBroken(false);
    }, [image.url]);

    const title = galleryItemTitle(item);
    const excerpt = galleryItemPromptExcerpt(item);
    const origin = galleryOriginLabel(item);
    const model = item.model?.trim() ?? "";
    const projectTitle = item.project?.title?.trim() ?? "";
    const dimensions = formatGalleryDimensions(item.width, item.height);
    const format = formatGalleryMime(item.mimeType);
    const date = formatGalleryDate(item.createdAt);
    const fit = galleryThumbnailFit(item.width, item.height);
    const meta = [projectTitle, dimensions, format, date === "Unknown date" ? "" : date].filter(Boolean).join(" · ");

    return (
        <li className="min-w-0">
            <article className="relative flex h-full flex-col border border-border bg-surface transition-[border-color,background-color] duration-200 ease-[var(--ease-default)] hover:border-border-strong hover:bg-surface-2">
                <button
                    ref={ref}
                    type="button"
                    onClick={(event) => onOpen(event.currentTarget)}
                    aria-haspopup="dialog"
                    aria-label={`Open image details: ${title}`}
                    className="absolute inset-0 z-10 cursor-pointer outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring"
                />
                <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-border bg-well">
                    {image.status === "ready" && !broken ? (
                        <img
                            src={image.url}
                            alt={item.title?.trim() || "Generated or uploaded image"}
                            loading="lazy"
                            decoding="async"
                            onError={() => setBroken(true)}
                            className={cn("h-full w-full", fit === "contain" ? "object-contain" : "object-cover")}
                        />
                    ) : image.status === "error" || broken ? (
                        <GalleryImagePlaceholder label="Preview unavailable" />
                    ) : (
                        <div className="fd-skeleton h-full w-full" aria-hidden />
                    )}
                    {item.origin === "generated" && item.generationType === "edit" ? (
                        <span className="fd-micro absolute left-2 top-2 border border-border bg-background/85 px-1.5 py-0.5 text-label">Edit</span>
                    ) : null}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
                    <div className="min-w-0">
                        <h3 className="truncate text-sm font-medium leading-5 text-foreground">{title}</h3>
                        {excerpt ? <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{excerpt}</p> : null}
                    </div>
                    <div className="mt-auto flex min-w-0 flex-col gap-1">
                        <div className="fd-micro flex min-w-0 items-center justify-between gap-2">
                            <span className="truncate text-label">{origin}</span>
                            {model ? <span className="max-w-[55%] shrink-0 truncate text-faint">{model}</span> : null}
                        </div>
                        {meta ? <span className="fd-micro fd-nums truncate text-faint">{meta}</span> : null}
                    </div>
                </div>
            </article>
        </li>
    );
}
