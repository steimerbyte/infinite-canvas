import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";
import { type ReactNode, useRef } from "react";

type AssetDialogProps = {
    open: boolean;
    title: string;
    width: number;
    trigger?: HTMLElement | null;
    descriptionId?: string;
    onDismiss: () => void;
    onClosed?: () => void;
    onEscapeKeyDown?: (event: KeyboardEvent) => void;
    action: ReactNode;
    leadingAction?: ReactNode;
    children: ReactNode;
};

export function AssetDialog({ open, title, width, trigger, descriptionId, onDismiss, onClosed, onEscapeKeyDown, action, leadingAction, children }: AssetDialogProps) {
    const opener = useRef<HTMLElement | null>(null);
    return <Dialog open={open} onOpenChange={(next) => { if (!next) onDismiss(); }}>
        <DialogContent aria-describedby={descriptionId}
            className="asset-dialog-body top-[100px] max-h-[calc(100dvh-120px)] w-[calc(100%-16px)] max-w-none translate-y-0 gap-0 overflow-y-auto px-6 py-5 max-sm:top-[108px] sm:max-w-none"
            style={{ maxWidth: width }}
            onEscapeKeyDown={onEscapeKeyDown}
            onOpenAutoFocus={(event) => {
                event.preventDefault();
                opener.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
                if (event.currentTarget instanceof HTMLElement) event.currentTarget.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (open) return;
                if (opener.current?.isConnected && (document.activeElement === document.body || event.currentTarget instanceof HTMLElement && event.currentTarget.contains(document.activeElement))) opener.current.focus({ preventScroll: true });
                onClosed?.();
            }}>
            <DialogTitle className="mb-2 pr-9">{title}</DialogTitle>
            {children}
            <footer className="mt-3 flex items-center gap-2">
                {leadingAction ? <div className="mr-auto flex gap-2">{leadingAction}</div> : null}
                <DialogClose asChild><Button type="button" variant="outline" aria-label="Cancel">Cancel</Button></DialogClose>
                {action}
            </footer>
        </DialogContent>
    </Dialog>;
}
