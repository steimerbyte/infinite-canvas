import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { X } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { toast } from "sonner";

import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@workbench/components/ui/sheet";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import type { PromptSource } from "@workbench/services/api/prompt-source-presets";
import { SettingsNetworkSwitch } from "./settings-network-controls";

const fields = [
    ["name", "Source name", "Used for categorized display"],
    ["url", "JSON URL", "https://example.com/prompts.json"],
    ["homepage", "Source homepage (optional)", "https://example.com"],
] as const;

export function PromptSourceEditorDrawer({ open, source, trigger, signal, onSave, onClose }: { open: boolean; source: PromptSource; trigger: HTMLButtonElement; signal: AbortSignal; onSave: (source: PromptSource) => boolean; onClose: () => void }) {
    const [draft, setDraft] = useState(source);
    useLayoutEffect(() => {
        if (open) setDraft(source);
    }, [open, source]);

    const save = () => {
        const name = draft.name.trim();
        const url = draft.url.trim();
        if (!name) return toast.warning("Please enter a source name", workbenchMessageOptions.warning);
        if (!isHttpUrl(url)) return toast.warning("Please enter a valid JSON URL", workbenchMessageOptions.warning);
        if (draft.homepage.trim() && !isHttpUrl(draft.homepage.trim())) return toast.warning("Please enter a valid homepage URL", workbenchMessageOptions.warning);
        if (onSave({ ...draft, name, url, homepage: draft.homepage.trim(), builtIn: false })) onClose();
    };

    return (
        <Sheet open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
            <SheetContent container={trigger.closest<HTMLElement>('[role="dialog"]')} showCloseButton={false} aria-describedby={undefined}
                className="settings-network z-[1100] gap-0 border-l border-border bg-popover font-sans text-sm leading-[1.57143] text-popover-foreground outline-none data-[side=right]:w-[min(560px,100vw)] data-[side=right]:sm:max-w-none"
                overlayClassName="z-[1100] bg-scrim supports-backdrop-filter:backdrop-blur-none"
                onEscapeKeyDown={(event) => event.stopPropagation()} onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    if (!signal.aborted && trigger.isConnected && (document.activeElement === document.body || event.currentTarget instanceof HTMLElement && event.currentTarget.contains(document.activeElement))) trigger.focus({ preventScroll: true });
                }}>
                <SheetHeader className="min-h-16 shrink-0 flex-row items-center gap-2 border-b border-border px-6 py-4">
                    <SheetClose aria-label="Close" className="fd-focus-visible grid size-6 shrink-0 place-items-center rounded-none border border-transparent text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:border-border hover:bg-(--fd-hover) hover:text-foreground"><X aria-hidden className="size-4" /></SheetClose>
                    <SheetTitle className="mr-auto min-w-0 text-inherit">{source.name ? "Edit prompt source" : "New prompt source"}</SheetTitle>
                    <SheetClose asChild><Button type="button" variant="outline" aria-label="Cancel">Cancel</Button></SheetClose>
                    <Button type="button" aria-label="Save" onClick={save}>Save</Button>
                </SheetHeader>
                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-6 pt-4 pb-6">
                    {fields.map(([key, label, placeholder]) => <label key={key} className="block">
                        <span className="fd-micro mb-1.5 block text-label">{label}</span>
                        <Input className="settings-network-field" value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} placeholder={placeholder} />
                    </label>)}
                    <div className="flex items-center justify-between border-y border-border py-3">
                        <label htmlFor="prompt-editor-enabled" className="text-sm font-medium text-foreground">Enable source</label>
                        <SettingsNetworkSwitch id="prompt-editor-enabled" checked={draft.enabled} onCheckedChange={(enabled) => setDraft({ ...draft, enabled })} />
                    </div>
                    <div>
                        <div className="fd-micro mb-2 text-label">JSON format</div>
                        <pre className="fd-well overflow-x-auto rounded-none border border-border p-3 font-mono text-xs leading-5 text-muted-foreground">{`[
  {
    "id": "product-photo-1",
    "title": "Product photo",
    "prompt": "Generate a professional product photo on a white background",
    "description": "",
    "coverUrl": "",
    "referenceImageUrls": [],
    "tags": ["product", "photography"]
  }
]`}</pre>
                    </div>
                </div>
            </SheetContent>
        </Sheet>
    );
}

function isHttpUrl(value: string) {
    try {
        return ["http:", "https:"].includes(new URL(value).protocol);
    } catch {
        return false;
    }
}
