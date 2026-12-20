import { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { Link } from "react-router-dom";
import type { PluginLayoutProps } from "@infinite-canvas/plugin-sdk";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@workbench/components/ui/sheet";

export function MobileNavDrawer({ items }: { items: PluginLayoutProps["items"] }) {
    const [open, setOpen] = useState(false);
    const content = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const desktop = window.matchMedia("(min-width: 48rem)");
        const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
        closeOnDesktop();
        desktop.addEventListener("change", closeOnDesktop);
        return () => desktop.removeEventListener("change", closeOnDesktop);
    }, [open]);
    return <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
            <button type="button" className="fd-focus-visible inline-flex size-8 shrink-0 items-center justify-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground md:hidden" aria-label="Open navigation menu">
                <Menu className="size-5" />
            </button>
        </SheetTrigger>
        <SheetContent side="left" ref={content} tabIndex={-1} aria-describedby={undefined} showCloseButton={false}
            onOpenAutoFocus={(event) => { event.preventDefault(); content.current?.focus({ preventScroll: true }); }}
            className="max-w-full gap-0 bg-popover text-popover-foreground outline-none data-[side=left]:w-[280px]"
            overlayClassName="bg-scrim supports-backdrop-filter:backdrop-blur-none">
            <SheetHeader className="h-[57px] shrink-0 flex-row items-center gap-2 border-b border-border px-6 py-4">
                <SheetClose className="fd-focus-visible grid size-6 place-items-center rounded-none border border-transparent text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:border-border hover:bg-(--fd-hover) hover:text-foreground" aria-label="Close">
                    <X className="size-4" />
                </SheetClose>
                <SheetTitle>Navigation</SheetTitle>
            </SheetHeader>
            <nav aria-label="Main navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto p-6">
                {items.map((item) => <SheetClose key={item.id} asChild>
                    <Link to={item.to} aria-current={item.active ? "page" : undefined}
                        className={cn("fd-focus-visible flex items-center gap-3 rounded-none border-l border-transparent px-3 py-3 text-base text-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) [&_svg]:size-5", item.active && "border-highlight bg-(--fd-selected) font-medium")}>
                        {item.label}
                    </Link>
                </SheetClose>)}
            </nav>
        </SheetContent>
    </Sheet>;
}
