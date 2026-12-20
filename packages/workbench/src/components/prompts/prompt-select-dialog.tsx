import { type UIEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";
import { ALL_PROMPTS_OPTION } from "@workbench/services/api/prompts";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { PromptCard } from "./prompt-card";
import { PromptFilters, PromptLoading, PromptSearch } from "./prompt-list-controls";
import { ListEmpty } from "@workbench/components/ui/list-empty";
import { usePromptList } from "./use-prompt-list";

export function PromptSelectDialog({ open, onOpenChange, onSelect }: { open: boolean; onOpenChange: (open: boolean) => void; onSelect: (prompt: string) => void }) {
    const trigger = useRef<HTMLElement | null>(null);
    const filterPane = useRef<HTMLElement>(null);
    const resultPane = useRef<HTMLDivElement>(null);
    const scroll = useRef({ filters: 0, results: 0 });
    const [keyword, setKeyword] = useState("");
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [selectedCategory, setSelectedCategory] = useState(ALL_PROMPTS_OPTION);
    const { query, items, tags: promptTags, categories: promptCategories } = usePromptList({ keyword, tags: selectedTags, category: selectedCategory, enabled: open });
    const selectPrompt = (prompt: string) => {
        if (!open) return;
        onSelect(prompt);
        onOpenChange(false);
    };

    useEffect(() => {
        if (open && query.isError) {
            console.error("[prompt picker] Failed to load prompts", query.error);
            toast.error("Failed to fetch prompts", workbenchMessageOptions.error);
        }
    }, [open, query.error, query.isError]);

    const handleListScroll = (event: UIEvent<HTMLDivElement>) => {
        const target = event.currentTarget;
        scroll.current.results = target.scrollTop;
        if (open && query.hasNextPage && !query.isFetchingNextPage && target.scrollTop + target.clientHeight >= target.scrollHeight - 160) void query.fetchNextPage();
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent aria-describedby={undefined} data-canvas-no-zoom
                className="w-[calc(100%-16px)] max-w-[880px] gap-3 p-6 sm:max-w-[880px]"
                onOpenAutoFocus={() => {
                    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                    if (filterPane.current) filterPane.current.scrollTop = scroll.current.filters;
                    if (resultPane.current) resultPane.current.scrollTop = scroll.current.results;
                }}
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    if (trigger.current?.isConnected && (document.activeElement === document.body || event.currentTarget instanceof HTMLElement && event.currentTarget.contains(document.activeElement))) {
                        trigger.current.focus({ preventScroll: true });
                    }
                }}>
                <DialogTitle className="pr-9">Prompt library</DialogTitle>
                <div className="grid h-[62dvh] min-h-0 gap-5 sm:grid-cols-[200px_minmax(0,1fr)]" onWheelCapture={(event) => event.stopPropagation()}>
                    <aside ref={filterPane} onScroll={(event) => { scroll.current.filters = event.currentTarget.scrollTop; }} className="thin-scrollbar min-h-0 overflow-y-auto border-r border-border pr-4">
                        <PromptFilters className="space-y-5" categories={promptCategories} tags={promptTags} selectedCategory={selectedCategory} selectedTags={selectedTags}
                            onCategoryChange={setSelectedCategory} onTagsChange={setSelectedTags} />
                    </aside>
                    <section className="flex min-h-0 min-w-0 flex-col">
                        <PromptSearch value={keyword} onChange={setKeyword} placeholder="Search by title" />
                        <div ref={resultPane} className="thin-scrollbar mt-4 min-h-0 flex-1 overflow-y-auto pr-2" onScroll={handleListScroll}>
                            {query.isLoading && <PromptLoading className="h-40" />}
                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                                {items.map((item) => <PromptCard key={`${item.sourceId}:${item.id}`} item={item} onOpen={() => selectPrompt(item.prompt)} onCopy={() => selectPrompt(item.prompt)} compact />)}
                            </div>
                            {!query.isLoading && !items.length && <ListEmpty className="py-8" text="No matching prompts found" />}
                            {query.isFetchingNextPage && <PromptLoading className="py-4" small />}
                        </div>
                    </section>
                </div>
            </DialogContent>
        </Dialog>
    );
}
