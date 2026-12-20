import { Check } from "lucide-react";
import { useId } from "react";
import { layouts, themes } from "@infinite-canvas/plugin-sdk/builtin";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { Plate } from "@workbench/components/ui/functional/primitives";
import { applicationBinding, pluginRegistry } from "@workbench/lib/plugins/registry";
import { usePluginStore } from "@workbench/stores/use-plugin-store";
import { useThemeStore, type ThemePreference } from "@workbench/stores/use-theme-store";

const cardClass = "fd-focus-visible flex min-w-0 cursor-pointer flex-col gap-2 rounded-none border border-border p-3 text-left transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover)";
const modeOptions: { value: ThemePreference; label: string }[] = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
    { value: "system", label: "System" },
];

function Section({ title, empty, restoreDisabled, onRestore, children }: { title: string; empty: string; restoreDisabled: boolean; onRestore: () => void; children: React.ReactNode[] }) {
    return <section className="mb-8" aria-label={title}>
        <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="m-0 font-heading text-lg font-light">{title}</h3>
            <Button variant="ghost" size="sm" disabled={restoreDisabled} onClick={onRestore}>Restore defaults</Button>
        </div>
        {children.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div> : <p className="m-0 text-sm text-muted-foreground">{empty}</p>}
    </section>;
}

export function ConfigAppearance() {
    const modeLabelId = useId();
    const gradientId = useId();
    const motionId = useId();
    usePluginStore((state) => state.revision);
    const themeSelection = useThemeStore((state) => state.selection);
    const layoutSelection = usePluginStore((state) => state.layoutSelection);
    const themeMode = useThemeStore((state) => state.themeMode);
    const backgroundGradient = useThemeStore((state) => state.backgroundGradient);
    const reduceMotion = useThemeStore((state) => state.reduceMotion);
    return <>
        <Plate label="Display" className="mb-8">
            <div className="divide-y divide-border">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-3.5 py-3">
                    <div className="min-w-0">
                        <div id={modeLabelId} className="text-sm font-medium text-foreground">Theme mode</div>
                        <p className="m-0 mt-0.5 text-xs leading-5 text-muted-foreground">Choose a fixed appearance or follow your system setting.</p>
                    </div>
                    <div role="group" aria-labelledby={modeLabelId} className="inline-flex border border-border">
                        {modeOptions.map((option) => <button
                            key={option.value}
                            type="button"
                            aria-pressed={themeMode === option.value}
                            className={cn("fd-focus-visible h-8 border-r border-border px-3 text-xs transition-colors duration-200 ease-[var(--ease-default)] last:border-r-0", themeMode === option.value ? "bg-highlight-soft text-highlight" : "text-muted-foreground hover:bg-(--fd-hover) hover:text-foreground")}
                            onClick={() => useThemeStore.getState().setThemeMode(option.value)}
                        >{option.label}</button>)}
                    </div>
                </div>
                <div className="flex items-center justify-between gap-4 px-3.5 py-3">
                    <label htmlFor={gradientId} className="min-w-0">
                        <span className="block text-sm font-medium text-foreground">Background gradient</span>
                        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">Show the subtle theme-derived ambient wash behind the workbench.</span>
                    </label>
                    <Switch id={gradientId} checked={backgroundGradient} onCheckedChange={(checked) => useThemeStore.getState().setBackgroundGradient(checked)} />
                </div>
                <div className="flex items-center justify-between gap-4 px-3.5 py-3">
                    <label htmlFor={motionId} className="min-w-0">
                        <span className="block text-sm font-medium text-foreground">Reduce motion</span>
                        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">Disable decorative movement across the workbench and canvas.</span>
                    </label>
                    <Switch id={motionId} checked={reduceMotion} onCheckedChange={(checked) => useThemeStore.getState().setReduceMotion(checked)} />
                </div>
            </div>
        </Plate>
        <Section title="Theme" empty="Install a theme plugin to choose a color scheme here." restoreDisabled={themeSelection === null} onRestore={() => useThemeStore.setState({ selection: null })}>
            {pluginRegistry.query(themes, applicationBinding).map(({ id, value }) => <button key={id} type="button" aria-pressed={themeSelection === id} className={cn(cardClass, themeSelection === id && "border-highlight bg-(--fd-selected)")} onClick={() => useThemeStore.setState({ selection: id })}>
                <span aria-hidden className="flex h-14 overflow-hidden rounded-none border border-border" style={{ background: value.background, borderColor: value.border }}>
                    <span className="w-1/4" style={{ background: value.panel }} />
                    <span className="flex flex-1 flex-col justify-center gap-1.5 px-2">
                        <span className="h-1.5 w-2/3 rounded-none" style={{ background: value.text }} />
                        <span className="h-1.5 w-1/3 rounded-none" style={{ background: value.muted }} />
                    </span>
                    <span className="m-2 w-4 rounded-none" style={{ background: value.accent }} />
                </span>
                <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">{value.name}{themeSelection === id ? <Check aria-hidden className="size-3.5 text-highlight" /> : null}</span>
                <span className="text-xs leading-5 text-muted-foreground">{value.description}</span>
            </button>)}
        </Section>
        <Section title="Page layout" empty="Install a layout plugin to switch navigation styles here." restoreDisabled={layoutSelection === null} onRestore={() => usePluginStore.setState({ layoutSelection: null })}>
            {pluginRegistry.query(layouts, applicationBinding).map(({ id, value }) => <button key={id} type="button" aria-pressed={layoutSelection === id} className={cn(cardClass, layoutSelection === id && "border-highlight bg-(--fd-selected)")} onClick={() => usePluginStore.setState({ layoutSelection: id })}>
                <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">{value.name}{layoutSelection === id ? <Check aria-hidden className="size-3.5 text-highlight" /> : null}</span>
                <span className="text-xs leading-5 text-muted-foreground">{value.description}</span>
            </button>)}
        </Section>
    </>;
}
