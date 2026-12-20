import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useId } from "react";

import { canvasThemes } from "@workbench/lib/canvas-theme";

export function AgentPanelTabs<T extends string>({ value, items, theme, right, panelId, onChange }: { value: T; items: { value: T; label: string; icon: ReactNode }[]; theme: (typeof canvasThemes)[keyof typeof canvasThemes]; right?: ReactNode; panelId?: string; onChange: (value: T) => void }) {
    const generatedId = useId();
    const resolvedPanelId = panelId ?? `${generatedId}-panel`;
    const tabId = (itemValue: T) => `${resolvedPanelId}-tab-${itemValue}`;
    const focusTab = (index: number) => {
        if (!items.length) return;
        const next = (index + items.length) % items.length;
        onChange(items[next].value);
        document.getElementById(tabId(items[next].value))?.focus();
    };
    const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
        if (event.key === "ArrowRight") { event.preventDefault(); focusTab(index + 1); }
        else if (event.key === "ArrowLeft") { event.preventDefault(); focusTab(index - 1); }
        else if (event.key === "Home") { event.preventDefault(); focusTab(0); }
        else if (event.key === "End") { event.preventDefault(); focusTab(items.length - 1); }
    };
    return (
        <div className="border-b px-2" style={{ borderColor: theme.node.stroke }}>
            <div className="flex h-12 items-center gap-1">
                <nav className="flex min-w-0 flex-1 items-center justify-center gap-3" role="tablist" aria-label="Agent content">
                    {items.map((item, index) => (
                        <button key={item.value} id={tabId(item.value)} type="button" role="tab" aria-label={item.label} aria-selected={value === item.value} aria-controls={resolvedPanelId} tabIndex={value === item.value ? 0 : -1} className={`inline-flex h-12 min-w-8 shrink-0 items-center justify-center gap-1.5 border-b px-1.5 font-mono text-[11px] tracking-[0.6px] uppercase transition-colors duration-200 ease-[var(--ease-default)] focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-current ${value === item.value ? "font-medium" : "font-normal"}`} style={{ borderColor: value === item.value ? theme.node.text : "transparent", color: value === item.value ? theme.node.text : theme.node.muted }} onClick={() => onChange(item.value)} onKeyDown={(event) => handleKeyDown(event, index)}>
                            {item.icon}
                            <span>{item.label}</span>
                        </button>
                    ))}
                </nav>
                {right ? <div className="flex shrink-0 items-center gap-1">{right}</div> : null}
            </div>
        </div>
    );
}
