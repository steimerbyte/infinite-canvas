import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import type { CanvasTheme as WorkbenchCanvasTheme } from "@workbench/lib/canvas-theme";
import {
    OFFLINE_FONTS,
    OFFLINE_FONT_CATEGORIES,
    ensureOfflineFont,
    filterOfflineFonts,
    fontPreviewWeight,
    resolveOfflineFont,
    type OfflineFontCategory,
    type OfflineFontDefinition,
} from "@workbench/lib/canvas/fonts/runtime";

type FontPickerProps = {
    selectedFontId: string;
    onSelect: (fontId: string) => void;
    theme: WorkbenchCanvasTheme;
};

type FontOptionRowProps = {
    font: OfflineFontDefinition;
    selected: boolean;
    onSelect: (fontId: string) => void;
    theme: WorkbenchCanvasTheme;
};

function FontOptionRow({ font, selected, onSelect, theme }: FontOptionRowProps) {
    const ref = useRef<HTMLButtonElement>(null);
    const [loaded, setLoaded] = useState(false);
    const previewWeight = fontPreviewWeight(font);
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        let cancelled = false;
        const load = () => {
            void ensureOfflineFont(font.id, previewWeight, font.sample).then(() => { if (!cancelled) setLoaded(true); }).catch(() => {});
        };
        if (typeof IntersectionObserver === "undefined") {
            load();
            return () => { cancelled = true; };
        }
        const observer = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            observer.disconnect();
            load();
        }, { rootMargin: "120px" });
        observer.observe(element);
        return () => { cancelled = true; observer.disconnect(); };
    }, [font.id, font.sample, previewWeight]);
    const fontFamily = loaded ? `"ICFont-${font.id}", sans-serif` : undefined;
    return (
        <button
            ref={ref}
            type="button"
            role="option"
            aria-selected={selected}
            data-font-option={font.id}
            data-selected-font={selected || undefined}
            title={font.family}
            onClick={() => onSelect(font.id)}
            className="fd-focus-visible flex w-full items-center gap-2 rounded-none px-2 py-1.5 text-left transition-colors duration-200 ease-[var(--ease-terminal)] hover:bg-(--fd-hover) motion-reduce:transition-none"
            style={{
                background: selected ? theme.toolbar.activeBg : undefined,
                color: selected ? theme.toolbar.activeText : theme.node.text,
            }}
        >
            <span className="min-w-0 flex-1 truncate text-[14px] leading-5" style={{ fontFamily, fontWeight: previewWeight }}>{font.family}</span>
            <span className="hidden min-w-0 max-w-[42%] shrink-0 truncate text-[10px] leading-4 opacity-45 sm:block" style={{ fontFamily, fontWeight: previewWeight }}>{font.sample}</span>
            {selected ? <Check className="size-3.5 shrink-0" /> : null}
        </button>
    );
}

export function TextLayerFontPicker({ selectedFontId, onSelect, theme }: FontPickerProps) {
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<OfflineFontCategory | "all">("all");
    const listRef = useRef<HTMLDivElement>(null);
    const filtered = useMemo(() => filterOfflineFonts(query, category), [query, category]);
    const selectedFont = resolveOfflineFont(selectedFontId);

    useEffect(() => {
        listRef.current?.querySelector<HTMLElement>('[data-selected-font="true"]')?.scrollIntoView({ block: "nearest" });
    }, [selectedFontId]);

    return (
        <div className="space-y-1.5" data-text-layer-font-picker="">
            <div className="flex items-center justify-between gap-2">
                <span className="fd-micro" style={{ color: theme.node.muted }}>Font</span>
                <span className="fd-nums truncate text-[10px]" style={{ color: theme.node.muted }}>{selectedFont.family} · {filtered.length}/{OFFLINE_FONTS.length}</span>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_136px] gap-2">
                <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 opacity-50" />
                    <Input
                        value={query}
                        onChange={(event) => setQuery(event.currentTarget.value)}
                        placeholder="Search fonts…"
                        aria-label="Search fonts"
                        className="h-8 border pl-8 text-xs"
                        style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                    />
                </div>
                <Select value={category} onValueChange={(value) => setCategory(value as OfflineFontCategory | "all")}>
                    <SelectTrigger
                        size="sm"
                        aria-label="Font category"
                        className="h-8 w-full border text-xs"
                        style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper" className="z-[1200] max-h-[320px]" style={{ background: theme.toolbar.panel, color: theme.node.text, borderColor: theme.toolbar.border }}>
                        <SelectItem value="all">All categories</SelectItem>
                        {OFFLINE_FONT_CATEGORIES.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.label}</SelectItem>)}
                    </SelectContent>
                </Select>
            </div>
            <div
                ref={listRef}
                role="listbox"
                aria-label="Offline fonts"
                className="max-h-[188px] min-h-[120px] overflow-y-auto rounded-none border p-1"
                style={{ background: theme.node.panel, borderColor: theme.toolbar.border }}
                onWheel={(event) => event.stopPropagation()}
            >
                {filtered.length ? filtered.map((font) => (
                    <FontOptionRow key={font.id} font={font} selected={font.id === selectedFont.id} onSelect={onSelect} theme={theme} />
                )) : <div className="px-2 py-5 text-center text-[11px]" style={{ color: theme.node.muted }}>No fonts match.</div>}
            </div>
        </div>
    );
}
