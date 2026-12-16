import { useState } from "react";
import type { PluginAppearance } from "@infinite-canvas/plugin-sdk";

const labels = { background: "Workbench background", panel: "Panel background", surface: "Control background", text: "Text", muted: "Muted text", border: "Border", accent: "Accent", accentText: "Text on accent" } as const;
const canvasFields = [
    ["canvas", "background", "Canvas background", "background"], ["canvas", "dot", "Grid dots", "border"],
    ["canvas", "line", "Grid lines", "border"], ["node", "panel", "Node panel", "panel"], ["node", "activeStroke", "Selection stroke", "accent"],
    ["toolbar", "panel", "Toolbar background", "panel"],
] as const;

export function PaletteEditor({ appearance, customized, saving, onSave }: { appearance: PluginAppearance; customized: boolean; saving: boolean; onSave: (palette: PluginAppearance | null) => void }) {
    const [draft, setDraft] = useState(appearance);
    return <fieldset className="theme-editor" disabled={saving}>
        <legend>Workbench Colors</legend>
        <div className="theme-color-grid">{(Object.keys(labels) as Array<keyof typeof labels>).map((key) => <label key={key}>
            {labels[key]}<input type="color" value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
        </label>)}</div>
        <h2>Canvas Details</h2>
        <div className="theme-color-grid">{canvasFields.map(([section, token, title, base]) => {
            const colors: Record<string, string> = draft.canvasTheme?.[section] ?? {};
            return <label key={section + token}>{title}<input type="color" value={colors[token] ?? draft[base]} onChange={(event) => setDraft({
                ...draft, canvasTheme: { ...draft.canvasTheme, [section]: { ...colors, [token]: event.target.value } },
            })} /></label>;
        })}</div>
        <div className="theme-color-preview" style={{ background: draft.canvasTheme?.canvas?.background ?? draft.background, color: draft.text }}>
            <div style={{ background: draft.canvasTheme?.node?.panel ?? draft.panel, borderColor: draft.canvasTheme?.node?.activeStroke ?? draft.accent }}>
                <strong>Color Preview</strong><span style={{ color: draft.muted }}>Node text and selection effect</span>
                <i style={{ background: draft.accent, color: draft.accentText }}>Selected</i>
            </div>
        </div>
        <div className="theme-editor-buttons">
            <button className="theme-editor-action" disabled={draft === appearance} onClick={() => onSave({ ...draft, useDefaultColors: false })}>Apply Colors</button>
            <button className="theme-editor-action" disabled={!customized && draft === appearance} onClick={() => { setDraft(appearance); onSave(null); }}>Restore Preset Colors</button>
        </div>
    </fieldset>;
}
