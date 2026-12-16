import type { CanvasPlugin } from "./types";

/**
 * Provides type inference for plugin contributions; does not alter declarations at runtime.
 */
export function definePlugin(plugin: CanvasPlugin): CanvasPlugin {
    return plugin;
}
