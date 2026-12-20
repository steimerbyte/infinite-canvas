import { useState } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { BookOpen } from "lucide-react";

import { PromptSelectDialog } from "@workbench/components/prompts/prompt-select-dialog";

export function CanvasPromptLibrary({ onSelect }: { onSelect: (prompt: string) => void }) {
    const [open, setOpen] = useState(false);

    return (
        <>
            <TooltipProvider delayDuration={200} skipDelayDuration={0}><Tooltip><TooltipTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    className="p-0"
                    onClick={() => setOpen(true)}
                    aria-label="Prompt Library"
                ><BookOpen className="size-3.5" /></Button>
            </TooltipTrigger><TooltipContent>Prompt Library</TooltipContent></Tooltip></TooltipProvider>
            <PromptSelectDialog open={open} onOpenChange={setOpen} onSelect={onSelect} />
        </>
    );
}
