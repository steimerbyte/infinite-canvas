import { type UIEvent, useEffect, useState } from "react";
import { toast } from "sonner";

import { PromptMasonry } from "@workbench/components/prompts/prompt-masonry";
import { FilterGroup, PromptLoading, PromptSearch } from "@workbench/components/prompts/prompt-list-controls";
import { ListEmpty } from "@workbench/components/ui/list-empty";
import { usePromptList } from "@workbench/components/prompts/use-prompt-list";
import { PromptDetailDialog } from "@workbench/components/prompts/prompt-detail-dialog";
import { Eyebrow } from "@workbench/components/ui/functional/primitives";
import { useCopyText } from "@workbench/hooks/use-copy-text";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { ALL_PROMPTS_OPTION, type Prompt } from "@workbench/services/api/prompts";
import { savePromptAssets } from "@workbench/services/prompt-assets";

export default function PromptsPage() {
    const [titleKeyword, setTitleKeyword] = useState("");
    const [selectedCategory, setSelectedCategory] = useState(ALL_PROMPTS_OPTION);
    const [selectedPrompt, setSelectedPrompt] = useState<Prompt | null>(null);
    const copyText = useCopyText();
    const { query, items: promptItems, categories: promptCategoryOptions, total: totalPrompts } = usePromptList({ keyword: titleKeyword, tags: [], category: selectedCategory });

    useEffect(() => {
        if (query.isError) {
            console.error("[prompts] Failed to read list", query.error);
            toast.error("Failed to fetch prompts", workbenchMessageOptions.error);
        }
    }, [query.error, query.isError]);

    const savePromptAsset = async (item: Prompt) => {
        try {
            const result = await savePromptAssets(item);
            if (result.imageFailed) toast.warning("Text added, but the cover image could not be saved right now.", workbenchMessageOptions.warning);
            else toast.success("Added to My Assets", workbenchMessageOptions.success);
        } catch (error) {
            console.error("[prompts] Failed to add asset", error);
            toast.error("Could not save the asset right now. Please try again.", workbenchMessageOptions.error);
        }
    };

    const handleListScroll = (event: UIEvent<HTMLDivElement>) => {
        const target = event.currentTarget;
        if (query.hasNextPage && !query.isFetchingNextPage && target.scrollTop + target.clientHeight >= target.scrollHeight - 160) void query.fetchNextPage();
    };

    return (
        <div className="flex h-full flex-col overflow-hidden text-foreground">
            <main className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-6 lg:py-10" onScroll={handleListScroll}>
                <div className="mx-auto max-w-7xl">
                    <header className="border-b border-border pb-6 text-center">
                        <Eyebrow className="justify-center">Prompt library</Eyebrow>
                        <h1 className="fd-display mt-2 text-3xl leading-tight sm:text-4xl">Prompt Center</h1>
                        <p className="fd-micro fd-nums mt-2 text-label">{`${totalPrompts} prompts in total`}</p>
                    </header>
                    <div className="mt-6 min-w-0">
                        <PromptSearch value={titleKeyword} onChange={setTitleKeyword} placeholder="Search titles, content, or tags" />
                        <div className="mt-4"><FilterGroup label="Category" options={promptCategoryOptions} selected={[selectedCategory]} onChange={setSelectedCategory} /></div>
                        <section className="min-w-0">
                            {query.isLoading ? <PromptLoading className="h-60" /> : <div className="mt-5">
                                <PromptMasonry items={promptItems} onOpen={setSelectedPrompt} onCopy={(item) => copyText(item.prompt, "Prompt copied")} onSave={(item) => void savePromptAsset(item)} />
                                {!promptItems.length && <ListEmpty className="py-16" text="No matching prompts found" />}
                            </div>}
                            <div className="fd-micro fd-nums mt-6 text-center text-muted-foreground">{query.isFetchingNextPage ? "Loading..." : query.hasNextPage ? "Scroll down to load more" : promptItems.length > 0 ? "You have reached the end" : null}</div>
                        </section>
                    </div>
                </div>
            </main>

            <PromptDetailDialog prompt={selectedPrompt} onClose={() => setSelectedPrompt(null)} onCopy={(prompt) => copyText(prompt, "Prompt copied")} onSaveAsset={savePromptAsset} />
        </div>
    );
}
