import { Copy, FileText, FolderPlus, X } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Dialog as RadixDialog } from "radix-ui";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Dialog, DialogClose, DialogOverlay, DialogPortal, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";

import { formatPromptDate, type Prompt } from "@workbench/services/api/prompts";

type PromptDetailDialogProps = {
    prompt: Prompt | null;
    onClose: () => void;
    onCopy: (prompt: string) => void;
    onSaveAsset?: (prompt: Prompt) => void;
    container?: HTMLElement | null;
};

export function PromptDetailDialog({ prompt: selected, onClose, onCopy, onSaveAsset, container: parent }: PromptDetailDialogProps) {
    const [closing, setClosing] = useState<{ prompt: Prompt; container?: HTMLElement | null } | null>(null);
    const prompt = selected ?? closing?.prompt;
    const container = selected ? parent : closing?.container;
    const trigger = useRef<HTMLElement | null>(null);
    const scrollTop = useRef(0);
    const restoreScroll = useCallback((element: HTMLDivElement | null) => {
        if (element) element.scrollTop = scrollTop.current;
    }, []);
    const layer = { zIndex: container ? 1200 : 1000 };
    return (
        <Dialog open={Boolean(selected)} onOpenChange={(open) => {
            if (open || !selected) return;
            setClosing({ prompt: selected, container: parent });
            onClose();
        }}>
            {prompt && <DialogPortal container={container}>
                <DialogOverlay style={layer} />
                <RadixDialog.Content aria-describedby={undefined} style={layer}
                    className="prompt-detail fixed top-1/2 left-1/2 w-[calc(100%-16px)] max-w-[720px] -translate-x-1/2 -translate-y-1/2 grid gap-3 rounded-none border border-border bg-popover px-6 py-5 text-popover-foreground duration-200 ease-[var(--ease-terminal)] outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-[720px]"
                    onOpenAutoFocus={() => {
                        trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                    }}
                    onEscapeKeyDown={(event) => event.stopPropagation()}
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        setClosing(null);
                        if (trigger.current?.isConnected && (document.activeElement === document.body || document.activeElement === container || event.currentTarget instanceof HTMLElement && event.currentTarget.contains(document.activeElement))) {
                            trigger.current.focus({ preventScroll: true });
                        }
                    }}>
                    <DialogClose asChild>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" className="absolute right-4 top-4 text-muted-foreground hover:text-foreground">
                            <X aria-hidden className="size-4" />
                        </Button>
                    </DialogClose>
                    <DialogTitle className="pr-9">{prompt.title}</DialogTitle>
                    <div className="flex h-[calc(85vh_-_64px)] min-h-0 flex-col overflow-hidden">
                        <div className="shrink-0 space-y-3 pb-4">
                            {prompt.coverUrl
                                ? <img src={prompt.coverUrl} alt={prompt.title} className="h-48 w-full rounded-none border border-border object-cover sm:h-56" />
                                : <div className="grid h-48 w-full place-items-center rounded-none border border-border bg-well text-faint sm:h-56"><FileText className="size-9" /></div>}
                            {prompt.referenceImageUrls.length > 1 && <div className="grid grid-cols-6 gap-2">
                                {prompt.referenceImageUrls.filter((url) => url !== prompt.coverUrl).slice(0, 6).map((url) => (
                                    <img key={url} src={url} alt="" className="aspect-square w-full rounded-none border border-border object-cover" loading="lazy" />
                                ))}
                            </div>}
                        </div>
                        <div ref={restoreScroll} onScroll={(event) => { scrollTop.current = event.currentTarget.scrollTop; }} role="region" aria-label="Prompt content" tabIndex={0}
                            className="fd-focus-visible min-h-0 min-w-0 flex-1 overflow-y-auto border-y border-border py-4 pr-2">
                            <div className="flex flex-wrap gap-1.5">
                                {prompt.tags.map((tag) => <span key={tag} className="prompt-detail-tag">{tag}</span>)}
                            </div>
                            {prompt.description && <p className="mt-4 text-sm leading-6 text-muted-foreground">{prompt.description}</p>}
                            {prompt.preview && <pre className="mt-4 whitespace-pre-wrap rounded-none border border-border bg-well p-3 text-xs leading-5 text-label">{prompt.preview}</pre>}
                            <p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-foreground">{prompt.prompt}</p>
                            {(prompt.createdAt || prompt.updatedAt) && <div className="fd-nums mt-4 text-xs text-muted-foreground">
                                {prompt.createdAt && `Created: ${formatPromptDate(prompt.createdAt)}`}
                                {prompt.createdAt && prompt.updatedAt && " · "}
                                {prompt.updatedAt && `Updated: ${formatPromptDate(prompt.updatedAt)}`}
                            </div>}
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2 pt-4">
                            <Button size="sm" type="button" onClick={() => onCopy(prompt.prompt)}><Copy className="size-4" />Copy prompt</Button>
                            {onSaveAsset && <Button type="button" size="sm" variant="outline" onClick={() => onSaveAsset(prompt)}><FolderPlus className="size-4" />Add to my assets</Button>}
                        </div>
                    </div>
                </RadixDialog.Content>
            </DialogPortal>}
        </Dialog>
    );
}
