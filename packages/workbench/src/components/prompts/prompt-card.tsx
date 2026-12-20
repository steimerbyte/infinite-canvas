import { Copy, FileText, FolderPlus } from "lucide-react";
import { useState } from "react";

import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

import type { Prompt } from "@workbench/services/api/prompts";

type PromptCardProps = {
    item: Prompt;
    onOpen: () => void;
    onCopy: () => void;
    onSave?: () => void;
    compact?: boolean;
};

export function PromptCard({ item, onOpen, onCopy, onSave, compact = false }: PromptCardProps) {
    const [imageState, setImageState] = useState<"loading" | "loaded" | "failed">("loading");
    if (!compact) return imageState === "failed" ? null : (
        <article className="prompt-card group relative overflow-hidden rounded-none">
            <button type="button" aria-label={item.title} className={cn("block w-full cursor-pointer text-left", item.coverUrl && imageState === "loading" && "fd-skeleton aspect-[3/4]")} onClick={onOpen}>
                {item.coverUrl ? <img src={item.coverUrl} alt={item.title} className={cn("block h-auto w-full transition-opacity duration-300 ease-[var(--ease-terminal)]", imageState === "loading" && "opacity-0")} loading="lazy" onLoad={() => setImageState("loaded")} onError={() => setImageState("failed")} />
                    : <span className="grid aspect-[4/3] w-full place-items-center bg-surface-2 p-4 text-faint"><FileText className="size-8" /></span>}
            </button>
            <div className="flex items-center gap-1.5 border-t border-border py-1.5 pl-3 pr-1.5">
                <button type="button" className="min-w-0 flex-1 cursor-pointer text-left" onClick={onOpen}>
                    <h2 className="truncate text-sm font-medium text-foreground">{item.title}</h2>
                </button>
                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-200 ease-[var(--ease-terminal)] group-focus-within:opacity-100 group-hover:opacity-100">
                    <Button type="button" variant="ghost" size="icon-xs" aria-label="Copy prompt" title="Copy prompt" onClick={onCopy}><Copy className="size-3.5" /></Button>
                    {onSave ? <Button type="button" variant="ghost" size="icon-xs" aria-label="Add to assets" title="Add to assets" onClick={onSave}><FolderPlus className="size-3.5" /></Button> : null}
                </div>
            </div>
        </article>
    );
    return (
        <article className="prompt-card group cursor-pointer overflow-hidden rounded-none">
            <button type="button" aria-label={item.title} className="prompt-card-cover block cursor-pointer text-left" onClick={onOpen}>
                {item.coverUrl ? <img src={item.coverUrl} alt={item.title} className="aspect-square w-full object-cover transition-transform duration-300 ease-[var(--ease-terminal)] group-hover:scale-[1.03]" loading="lazy" />
                    : <span className="grid aspect-square w-full place-items-center bg-surface-2 text-faint"><FileText className="size-8" /></span>}
            </button>
            <button type="button" className="block w-full cursor-pointer text-left" onClick={onOpen}>
                <div className="border-t border-border px-3 py-2"><h2 className="line-clamp-1 text-xs font-medium text-foreground">{item.title}</h2></div>
            </button>
        </article>
    );
}
