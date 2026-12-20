import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { CanvasDialog } from "./canvas-dialog";
import { Ellipsis, Image as ImageIcon, Settings2 } from "lucide-react";

import type { CanvasNodeToolbarItem } from "@infinite-canvas/plugin-sdk";
import { isImageToolbarToolVisible } from "./canvas-image-toolbar-preferences";

type PreviewTool = Omit<CanvasNodeToolbarItem, "onClick">;

type PreviewScroll = {
    left: number;
    max: number;
    viewport: number;
    content: number;
};

type ImageToolSettingsModalProps = {
    open: boolean;
    tools: CanvasNodeToolbarItem[];
    visibility: Record<string, boolean>;
    showLabels: boolean;
    onToggle: (id: string, visible: boolean) => void;
    onShowLabelsChange: (value: boolean) => void;
    onCancel: () => void;
    onSave: () => void;
};

export function ImageToolSettingsModal({ open, tools, visibility, showLabels, onToggle, onShowLabelsChange, onCancel, onSave }: ImageToolSettingsModalProps) {

    const previewToolbarRef = useRef<HTMLDivElement>(null);
    const scrollbarTrackRef = useRef<HTMLInputElement>(null);
    const [previewScroll, setPreviewScroll] = useState<PreviewScroll>({ left: 0, max: 0, viewport: 1, content: 1 });
    const selectedTools = useMemo(() => tools.filter((tool) => isImageToolbarToolVisible(tool, visibility)), [tools, visibility]);
    const previewTools: PreviewTool[] = [
        ...selectedTools,
        { id: "more", title: "Configure quick tools", label: "More", icon: <Ellipsis className="size-4" />, active: true },
    ];

    const syncPreviewScroll = useCallback(() => {
        const toolbar = previewToolbarRef.current;
        if (!toolbar) return;
        setPreviewScroll({
            left: toolbar.scrollLeft,
            max: Math.max(0, toolbar.scrollWidth - toolbar.clientWidth),
            viewport: Math.max(1, toolbar.clientWidth),
            content: Math.max(1, toolbar.scrollWidth),
        });
    }, []);

    const setPreviewScrollLeft = useCallback(
        (left: number) => {
            const toolbar = previewToolbarRef.current;
            if (!toolbar) return;
            toolbar.scrollLeft = left;
            syncPreviewScroll();
        },
        [syncPreviewScroll],
    );

    useEffect(() => {
        if (!open) return;
        const toolbar = previewToolbarRef.current;
        const sync = () => syncPreviewScroll();
        const frames: number[] = [];
        const firstFrame = window.requestAnimationFrame(() => {
            sync();
            frames.push(window.requestAnimationFrame(sync));
        });
        frames.push(firstFrame);
        const timer = window.setTimeout(sync, 120);
        const resizeObserver = typeof ResizeObserver !== "undefined" && toolbar ? new ResizeObserver(sync) : null;
        if (resizeObserver && toolbar) {
            resizeObserver.observe(toolbar);
            toolbar.childNodes.forEach((child) => {
                if (child instanceof Element) resizeObserver.observe(child);
            });
        }
        sync();
        window.addEventListener("resize", syncPreviewScroll);
        return () => {
            frames.forEach((frame) => window.cancelAnimationFrame(frame));
            window.clearTimeout(timer);
            resizeObserver?.disconnect();
            window.removeEventListener("resize", syncPreviewScroll);
        };
    }, [open, selectedTools, showLabels, previewTools.length, syncPreviewScroll]);

    const scrollbarWidth = scrollbarTrackRef.current?.clientWidth || previewScroll.viewport;
    const scrollbarThumbWidth = previewScroll.max > 0 ? Math.min(scrollbarWidth, Math.max(64, (previewScroll.viewport / previewScroll.content) * scrollbarWidth)) : scrollbarWidth;

    return (
        <CanvasDialog title="Customize Toolbar" open={open} width={760} onClose={onCancel}>
            <p className="mb-4 text-sm text-muted-foreground">Choose the quick tools you want to use in the image node edit bar.</p>
            <section className="mb-4 overflow-hidden rounded-none border border-border text-sm">
                <h3 className="flex items-center gap-1.5 border-b border-border px-3 py-2 fd-micro text-label"><Settings2 className="size-4" />Node preview</h3>
                <div className="relative m-3 flex min-h-[300px] justify-center pt-20 pb-9">
                    <div
                        ref={previewToolbarRef}
                        className="hide-scrollbar absolute left-2 right-2 top-3 z-10 flex h-12 items-center overflow-x-auto rounded-none border border-border bg-surface px-1 text-[13px]"
                        onScroll={syncPreviewScroll}
                    >
                        {previewTools.map((tool) => (
                            <PreviewToolbarItem key={tool.id} tool={tool} showLabels={showLabels} />
                        ))}
                    </div>
                    <div
                        className="flex h-48 w-full max-w-[360px] flex-col items-center justify-center rounded-none border border-border bg-surface-2 text-muted-foreground"
                    >
                        <ImageIcon className="mb-2 size-8" />
                        <span>Image node</span>
                    </div>
                    <input
                        ref={scrollbarTrackRef}
                        type="range"
                        aria-label="Preview toolbar scroll position"
                        min={0}
                        max={Math.max(previewScroll.max, 1)}
                        value={Math.min(previewScroll.left, Math.max(previewScroll.max, 1))}
                        disabled={previewScroll.max <= 0}
                        className="absolute bottom-4 left-10 right-10 h-3 cursor-pointer appearance-none bg-transparent disabled:cursor-default [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-[var(--preview-scrollbar-thumb-width)] [&::-moz-range-thumb]:rounded-none [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-foreground [&::-moz-range-track]:h-px [&::-moz-range-track]:bg-border-strong [&::-webkit-slider-runnable-track]:h-px [&::-webkit-slider-runnable-track]:bg-border-strong [&::-webkit-slider-thumb]:mt-[-5.5px] [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-[var(--preview-scrollbar-thumb-width)] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-none [&::-webkit-slider-thumb]:bg-foreground"
                        style={{ "--preview-scrollbar-thumb-width": `${scrollbarThumbWidth}px` } as CSSProperties}
                        onInput={(event) => setPreviewScrollLeft(Number(event.currentTarget.value))}
                        onChange={(event) => setPreviewScrollLeft(Number(event.target.value))}
                    />
                </div>
            </section>
            <fieldset className="mb-4">
                <legend className="mb-2 flex items-center gap-2 fd-micro text-label">Quick tools <span className="rounded-none border border-border px-1.5 font-mono text-[10px] fd-nums text-muted-foreground">{selectedTools.length}/{tools.length}</span></legend>
                <div className="grid w-full gap-3 md:grid-cols-3">
                    {tools.map(tool => <label key={tool.id} className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground [&_svg]:size-4">
                        <input type="checkbox" className="accent-(--fd-highlight)" checked={isImageToolbarToolVisible(tool, visibility)} onChange={event => onToggle(tool.id, event.target.checked)} />
                        {tool.icon}{tool.label}
                    </label>)}
                </div>
            </fieldset>
            <footer className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm">Show button labels<Switch checked={showLabels} onCheckedChange={onShowLabelsChange} /></label>
                <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
                    <Button type="button" size="sm" onClick={onSave}>Save</Button>
                </div>
            </footer>
        </CanvasDialog>
    );
}

function PreviewToolbarItem({ tool, showLabels }: { tool: PreviewTool; showLabels: boolean }) {
    return (
        <Tooltip><TooltipTrigger asChild>
            <span className={`flex h-12 shrink-0 items-center px-1.5 ${tool.danger ? "text-error" : "text-foreground"}`}>
                <span className={`flex h-9 items-center rounded-none px-2 transition-colors duration-200 ease-[var(--ease-terminal)] ${showLabels ? "gap-2" : "justify-center"}`}>
                    {tool.icon}
                    {showLabels ? <span className="whitespace-nowrap">{tool.label}</span> : null}
                </span>
            </span>
        </TooltipTrigger><TooltipContent className="z-[var(--z-popover)]">{tool.title}</TooltipContent></Tooltip>
    );
}
