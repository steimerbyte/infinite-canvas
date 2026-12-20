import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";
import { useRef, type ReactNode } from "react";

export function CanvasDialog({ title, open, onClose, description, width, top, hideTitle, children }: { title: string; open: boolean; onClose: () => void; description?: string; width?: number; top?: boolean; hideTitle?: boolean; children: ReactNode }) {
    const content = useRef<HTMLDivElement>(null);
    const opener = useRef<HTMLElement | null>(null);
    return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
        <DialogContent ref={content} role={description ? "alertdialog" : "dialog"} aria-modal="true" data-canvas-shortcuts-ignore
            {...(!description && { "aria-describedby": undefined })}
            style={{ width }}
            className={`fixed left-1/2 z-[var(--z-dialog)] h-fit max-h-[calc(100dvh_-_16px)] max-w-[calc(100vw_-_16px)] -translate-x-1/2 overflow-auto px-6 py-5 text-sm sm:max-w-[calc(100vw_-_16px)] flex flex-col gap-0 ${top ? "top-[min(100px,5dvh)] translate-y-0 sm:top-[min(100px,10dvh)]" : "top-1/2 -translate-y-1/2"} ${width ? "" : description ? "w-[520px]" : "w-max"}`}
            onOpenAutoFocus={event => {
                opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                const cancel = event.currentTarget instanceof HTMLElement && event.currentTarget.querySelector<HTMLElement>("[data-cancel]");
                if (cancel) { event.preventDefault(); cancel.focus(); }
            }}
            onCloseAutoFocus={event => { event.preventDefault(); if (opener.current?.isConnected) opener.current.focus({ preventScroll: true }); }}
            onEscapeKeyDown={event => {
                if (content.current?.querySelector(".workbench-image-preview, [data-canvas-resource-mention-menu]")) event.preventDefault();
                else event.stopPropagation();
            }}>
            <DialogTitle className={hideTitle ? "sr-only" : "mb-2 pr-11"}>{title}</DialogTitle>
            {description && <DialogDescription className="mt-1">{description}</DialogDescription>}
            {children}
        </DialogContent>
    </Dialog>;
}
