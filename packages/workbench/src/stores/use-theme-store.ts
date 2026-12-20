import type { PluginAppearance } from "@infinite-canvas/plugin-sdk";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ThemeName = "light" | "dark";
export type ThemePreference = ThemeName | "system";

type ThemeStore = {
    /** Explicit user preference; "system" follows prefers-color-scheme live. */
    themeMode: ThemePreference;
    /** Resolved light/dark name used by themes.ts, canvasThemes, and providers. */
    baseTheme: ThemeName;
    theme: ThemeName;
    appearance: PluginAppearance | null;
    selection: string | null;
    backgroundGradient: boolean;
    reduceMotion: boolean;
    setTheme: (theme: ThemeName) => void;
    setThemeMode: (mode: ThemePreference) => void;
    syncSystemTheme: (theme: ThemeName) => void;
    setBackgroundGradient: (enabled: boolean) => void;
    setReduceMotion: (enabled: boolean) => void;
};

export function currentSystemTheme(): ThemeName {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
        return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return "dark";
}

export function resolveThemePreference(mode: ThemePreference, systemTheme: ThemeName): ThemeName {
    return mode === "system" ? systemTheme : mode;
}

export const useThemeStore = create<ThemeStore>()(
    persist(
        (set) => ({
            themeMode: "dark",
            baseTheme: "dark",
            theme: "dark",
            appearance: null,
            selection: null,
            backgroundGradient: true,
            reduceMotion: false,
            setTheme: (baseTheme) => set({ baseTheme, themeMode: baseTheme, selection: null }),
            setThemeMode: (themeMode) => set({ themeMode, baseTheme: resolveThemePreference(themeMode, currentSystemTheme()), selection: null }),
            syncSystemTheme: (systemTheme) => set((state) => (
                state.themeMode === "system" && state.baseTheme !== systemTheme ? { baseTheme: systemTheme } : state
            )),
            setBackgroundGradient: (backgroundGradient) => set({ backgroundGradient }),
            setReduceMotion: (reduceMotion) => set({ reduceMotion }),
        }),
        {
            name: "infinite-canvas-v1:theme_store",
            version: 1,
            partialize: ({ baseTheme, selection, theme, themeMode, backgroundGradient, reduceMotion }) => ({
                baseTheme, selection, theme, themeMode, backgroundGradient, reduceMotion,
            }),
        },
    ),
);
