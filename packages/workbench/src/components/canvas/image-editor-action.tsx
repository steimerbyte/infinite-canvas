import type { ReactNode } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";

export function ImageStageOverlay({ active, error, onRetry }: { active: boolean; error?: string; onRetry: () => void }) {
    if (!active) return null;
    return (
        <div role={error ? "alert" : "status"} aria-live="polite" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-none bg-background/80 p-4 text-center text-sm">
            {error ? (
                <>
                    <AlertCircle className="size-5 text-destructive" aria-hidden="true" />
                    <div className="max-w-md space-y-1">
                        <div className="font-medium">Could not load the full-resolution stage</div>
                        <div className="text-xs leading-5 text-muted-foreground">{error}</div>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={onRetry}>Retry</Button>
                </>
            ) : (
                <>
                    <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    <div className="font-medium">Preparing full-resolution stage…</div>
                    <div className="text-xs text-muted-foreground">Editing is disabled until the original or high-resolution working copy is ready.</div>
                </>
            )}
        </div>
    );
}

export function ImageEditorAction({ label, hint = label, disabled, onClick, children }: { label: string; hint?: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
    return <Tooltip>
        <TooltipTrigger asChild><span className="inline-flex">
            <Button type="button" variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} onClick={onClick}>{children}</Button>
        </span></TooltipTrigger>
        <TooltipContent className="z-[var(--z-popover)]">{hint}</TooltipContent>
    </Tooltip>;
}
