import type { CanvasNodeToolbarItem } from "@infinite-canvas/plugin-sdk";

export type ImageToolbarPreferences = {
    /**
     * Store user choices by contribution ID; selections for temporarily unavailable tools are preserved.
     */
    visibility: Record<string, boolean>;
    /**
     * Whether to show labels next to buttons.
     */
    showLabels: boolean;
};

export const IMAGE_TOOLBAR_PREFERENCES_KEY = "canvas-image-toolbar-preferences";

export function isImageToolbarToolVisible(tool: Pick<CanvasNodeToolbarItem, "id" | "defaultVisible">, visibility: Record<string, boolean>) {
    return visibility[tool.id] ?? (tool.defaultVisible !== false);
}
