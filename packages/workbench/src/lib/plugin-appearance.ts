import type { PluginAppearance } from "@infinite-canvas/plugin-sdk";

export function appearanceVariables(p: PluginAppearance): Record<string, string> {
    const variables: Record<string, string> = {
        background: p.background, foreground: p.text, card: p.panel, "card-foreground": p.text,
        popover: p.panel, "popover-foreground": p.text, primary: p.accent, "primary-foreground": p.accentText,
        "workbench-elevated-panel": p.panel, "workbench-elevated-text": p.text,
        secondary: p.surface, "secondary-foreground": p.text, muted: p.surface, "muted-foreground": p.muted,
        accent: p.surface, "accent-foreground": p.text, border: p.border, input: p.border, ring: p.accent,
        sidebar: p.panel, "sidebar-foreground": p.text, "sidebar-primary": p.accent,
        "sidebar-primary-foreground": p.accentText, "sidebar-accent": p.surface,
        "sidebar-accent-foreground": p.text, "sidebar-border": p.border, "sidebar-ring": p.accent,
        "canvas-canvas-background": p.background, "canvas-canvas-dot": p.border, "canvas-canvas-line": p.border,
        "canvas-canvas-selectionStroke": p.accent, "canvas-canvas-selectionFill": `color-mix(in srgb, ${p.accent} 12%, transparent)`,
        "canvas-node-label": p.muted, "canvas-node-fill": p.surface, "canvas-node-panel": p.panel,
        "canvas-node-stroke": p.border, "canvas-node-activeStroke": p.accent, "canvas-node-placeholder": p.muted,
        "canvas-node-text": p.text, "canvas-node-muted": p.muted, "canvas-node-faint": p.muted,
        "canvas-toolbar-panel": p.panel, "canvas-toolbar-border": p.border, "canvas-toolbar-item": p.text,
        "canvas-toolbar-itemHover": p.surface, "canvas-toolbar-activeBg": p.surface, "canvas-toolbar-activeText": p.text,
        "fd-page": p.background, "fd-bg": p.background, "fd-surface": p.panel, "fd-surface-2": p.surface,
        "fd-surface-3": p.surface, "fd-popover": p.panel, "fd-well": p.background,
        "fd-foreground": p.text, "fd-muted": p.muted, "fd-faint": p.muted, "fd-label": p.muted,
        "fd-icon": p.muted, "fd-struck": p.muted, "fd-border": p.border,
        "fd-border-strong": `color-mix(in srgb, ${p.border} 65%, ${p.text})`,
        "fd-highlight": p.accent, "fd-highlight-strong": p.accent, "fd-highlight-fg": p.accentText,
        "fd-highlight-soft": `color-mix(in srgb, ${p.accent} 12%, transparent)`,
        "fd-highlight-border": `color-mix(in srgb, ${p.accent} 25%, transparent)`,
        "fd-primary": p.accent, "fd-primary-foreground": p.accentText,
        "fd-primary-hover": `color-mix(in srgb, ${p.accent} 85%, ${p.panel})`,
        "fd-primary-active": `color-mix(in srgb, ${p.accent} 75%, ${p.panel})`,
        "fd-ring": p.accent,
        "fd-hover": `color-mix(in srgb, ${p.text} 8%, transparent)`,
        "fd-active": `color-mix(in srgb, ${p.text} 12%, transparent)`,
        "fd-selected": `color-mix(in srgb, ${p.text} 5%, transparent)`,
    };
    for (const [section, colors] of Object.entries(p.canvasTheme ?? {})) {
        for (const [token, value] of Object.entries(colors)) variables[`canvas-${section}-${token}`] = value;
    }
    for (const family of ["stone", "neutral", "zinc", "gray", "slate"]) {
        const light = [p.panel, p.background, p.surface, p.border, p.muted, p.muted, p.muted, p.text, p.text, p.text, p.text];
        const palette = p.mode === "dark" ? light.toReversed() : light;
        [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].forEach((step, i) => { variables[`color-${family}-${step}`] = palette[i]; });
    }
    return variables;
}
