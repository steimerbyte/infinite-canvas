import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { CircleAlert } from "lucide-react";
import { Popover } from "radix-ui";
import { useId, useState, type ReactElement, type RefObject } from "react";

export function ChannelRemoveConfirmation({ question, description, action = "confirm", fallbackFocus, onConfirm, children }: { question: string; description?: string; action?: "confirm" | "remove"; fallbackFocus?: RefObject<HTMLInputElement | null>; onConfirm: () => void | Promise<void>; children: ReactElement }) {
    const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
    const [open, setOpen] = useState(false);
    const [pending, setPending] = useState(false);
    const descriptionId = useId();
    const navigation = trigger?.closest<HTMLElement>("[data-channel-navigation]");
    return <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger ref={setTrigger} asChild>{children}</Popover.Trigger>
        <Popover.Portal container={trigger?.closest<HTMLElement>('[role="dialog"]')}>
            <Popover.Content side="top" sideOffset={5} role="alertdialog" aria-label={question} aria-describedby={description ? descriptionId : undefined}
                className="pointer-events-auto z-[1100] max-w-[calc(100vw_-_16px)] rounded-none border border-border bg-popover p-3 font-sans text-sm leading-[1.57143] text-popover-foreground shadow-popup outline-none"
                onEscapeKeyDown={(event) => event.stopPropagation()} onCloseAutoFocus={(event) => {
                    if ((!trigger?.isConnected || trigger.disabled) && document.activeElement === document.body) {
                        event.preventDefault();
                        const target = fallbackFocus?.current ?? navigation?.querySelector<HTMLElement>('[aria-current="true"], [role="combobox"]') ?? navigation?.querySelector("button");
                        if (target?.isConnected) target.focus({ preventScroll: true });
                    }
                }}>
                <div className="flex items-start gap-2"><CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" /><span className="min-w-0 break-words leading-5 text-foreground">{question}</span></div>
                {description && <p id={descriptionId} className="m-0 mt-1.5 ml-[22px] text-xs leading-5 text-muted-foreground">{description}</p>}
                <div className="mt-2 flex justify-end gap-2">
                    <Popover.Close asChild><Button type="button" variant="outline" size="xs" aria-label="Cancel">Cancel</Button></Popover.Close>
                    <Button type="button" variant={action === "remove" ? "destructive" : "default"} size="xs" aria-label={action === "remove" ? "Remove" : "Confirm"} disabled={pending} onClick={async (event) => {
                        const button = event.currentTarget;
                        const saved = onConfirm();
                        if (saved) {
                            setPending(true);
                            try { await saved; } finally { setPending(false); }
                        }
                        if (button.isConnected) setOpen(false);
                    }}>{action === "remove" ? "Remove" : "Confirm"}</Button>
                </div>
                <Popover.Arrow width={14} height={7} className="fill-popover" />
            </Popover.Content>
        </Popover.Portal>
    </Popover.Root>;
}
