export type CanvasColorTheme = "light" | "dark";
export type CanvasBackgroundMode = "dots" | "lines" | "blank";

const defaults = {
    status: {
        success: "var(--canvas-status-success, var(--fd-highlight))",
        warning: "var(--canvas-status-warning, var(--fd-warning))",
        error: "var(--canvas-status-error, var(--fd-error))",
    },
    canvas: {
        background: "var(--canvas-canvas-background, var(--fd-page))",
        dot: "var(--canvas-canvas-dot, var(--fd-border-strong))",
        line: "var(--canvas-canvas-line, var(--fd-border))",
        selectionStroke: "var(--canvas-canvas-selectionStroke, var(--fd-highlight))",
        selectionFill: "var(--canvas-canvas-selectionFill, color-mix(in srgb, var(--fd-highlight) 10%, transparent))",
    },
    node: {
        label: "var(--canvas-node-label, var(--fd-label))",
        fill: "var(--canvas-node-fill, var(--fd-surface-2))",
        panel: "var(--canvas-node-panel, var(--fd-surface))",
        stroke: "var(--canvas-node-stroke, var(--fd-border-strong))",
        activeStroke: "var(--canvas-node-activeStroke, var(--fd-highlight))",
        placeholder: "var(--canvas-node-placeholder, var(--fd-faint))",
        text: "var(--canvas-node-text, var(--fd-foreground))",
        muted: "var(--canvas-node-muted, var(--fd-muted))",
        faint: "var(--canvas-node-faint, var(--fd-faint))",
    },
    toolbar: {
        panel: "var(--canvas-toolbar-panel, var(--fd-popover))",
        border: "var(--canvas-toolbar-border, var(--fd-border))",
        item: "var(--canvas-toolbar-item, var(--fd-label))",
        itemHover: "var(--canvas-toolbar-itemHover, var(--fd-hover))",
        activeBg: "var(--canvas-toolbar-activeBg, var(--fd-highlight-soft))",
        activeText: "var(--canvas-toolbar-activeText, var(--fd-highlight))",
        shadow: "var(--canvas-toolbar-shadow, none)",
    },
} as const;

export const canvasThemes = { light: defaults, dark: defaults } as const;

export type CanvasTheme = (typeof canvasThemes)[CanvasColorTheme];
