import { useState, useSyncExternalStore } from "react";
import type { PluginAppearance, PluginContext } from "@infinite-canvas/plugin-sdk";
import { palettes, storePalette } from "../lib/palettes";
import { presets } from "../lib/presets";
import { PaletteEditor } from "./palette-editor";

export function ColorEditor({ ctx }: { ctx: PluginContext }) {
    const appearance = useSyncExternalStore(ctx.appearance.subscribe, ctx.appearance.getSnapshot);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(false);
    const save = async (palette: PluginAppearance | null) => {
        setSaving(true);
        setError(false);
        try { await storePalette(ctx, appearance!.id, palette); }
        catch { if (!ctx.signal.aborted) setError(true); }
        finally { if (!ctx.signal.aborted) setSaving(false); }
    };
    if (!appearance || !presets.some(({ id }) => id === appearance.id)) return <p className="theme-editor-hint">Select a theme from this plugin in "Settings → Appearance" first, then adjust its colors.</p>;
    return <>
        {error && <p role="alert" className="theme-gallery-error">Colors could not be saved. Please try again.</p>}
        <PaletteEditor key={JSON.stringify(appearance)} appearance={appearance} customized={!!palettes[appearance.id]} saving={saving} onSave={(palette) => void save(palette)} />
    </>;
}
