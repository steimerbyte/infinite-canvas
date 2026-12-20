import { Puzzle, X } from "lucide-react";
import type { PluginMenuItem, PluginMenuTarget } from "@infinite-canvas/plugin-sdk";
import { usePluginMenu } from "@workbench/hooks/use-plugin-menu";

export function CanvasMenuContent({ target, items: defaults, title, itemRole, onClose }: { target: PluginMenuTarget; items: PluginMenuItem[]; title?: string; itemRole?: "menuitem"; onClose: () => void }) {
    const { items, execute, renderItemContent } = usePluginMenu(target, defaults, onClose);
    return <>
        {title ? <div className="mb-1 flex min-h-8 items-center justify-between border-b border-border pb-1 pl-2.5 pr-1">
            <span className="fd-micro text-label">{title}</span>
            <button type="button" className="grid size-7 place-items-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" onClick={onClose} aria-label="Close"><X className="size-4" /></button>
        </div> : null}
        <div className="grid min-w-0 grid-cols-1 gap-0.5">
            {items.map((item) => item.type === "separator" ? <div key={item.id} role="separator" className="my-1 h-px bg-border" /> : item.type === "content" ? <div key={item.id} className="min-w-0" data-canvas-content={item.id}>{renderItemContent(item)}</div> : <button
                key={item.id}
                type="button"
                role={itemRole}
                disabled={item.disabled}
                title={item.tooltip}
                className={`flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-none px-2.5 py-2 text-left transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) focus-visible:bg-(--fd-hover) focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40 ${item.description ? "min-h-14" : "min-h-8"} ${item.danger ? "text-error" : "text-popover-foreground"}`}
                onClick={() => execute(item)}
            >
                <span className={`grid size-5 shrink-0 place-items-center text-sm leading-5 [&>svg]:size-4 ${item.danger ? "text-error" : "text-muted-foreground"}`}>{item.icon ?? <Puzzle />}</span>
                <span className="min-w-0 flex-1">
                    <span className={`block break-words font-medium leading-5 ${title ? "text-sm" : "text-xs"}`}>{item.title}</span>
                    {item.description ? <span className="mt-0.5 block whitespace-normal break-words text-xs leading-4 text-muted-foreground">{item.description}</span> : null}
                </span>
                {item.shortcut ? <span className="ml-6 shrink-0 font-mono text-[11px] leading-5 fd-nums text-faint">{item.shortcut}</span> : null}
            </button>)}
        </div>
    </>;
}
