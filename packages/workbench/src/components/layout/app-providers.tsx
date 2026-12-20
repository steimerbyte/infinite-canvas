import { appearanceVariables } from "@workbench/lib/plugin-appearance";
import { type ReactNode, useEffect, useLayoutEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { ClientRootInit } from "@workbench/components/layout/client-root-init";
import { Toaster } from "@workbench/components/ui/sonner";
import { useThemeStore } from "@workbench/stores/use-theme-store";

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            retry: false,
            refetchOnWindowFocus: false,
        },
    },
});

export function AppProviders({ children }: { children: ReactNode }) {
    const theme = useThemeStore((state) => state.theme);
    const themeMode = useThemeStore((state) => state.themeMode);
    const appearance = useThemeStore((state) => state.appearance);
    const backgroundGradient = useThemeStore((state) => state.backgroundGradient);
    const reduceMotion = useThemeStore((state) => state.reduceMotion);

    useLayoutEffect(() => {
        const root = document.documentElement;
        root.classList.toggle("dark", theme === "dark");
        root.style.colorScheme = theme;
        root.dataset.theme = theme;
        root.dataset.themeMode = themeMode;
    }, [theme, themeMode]);

    useLayoutEffect(() => {
        const root = document.documentElement;
        root.dataset.backgroundGradient = backgroundGradient ? "on" : "off";
        root.dataset.reduceMotion = reduceMotion ? "on" : "off";
    }, [backgroundGradient, reduceMotion]);

    useEffect(() => {
        if (themeMode !== "system" || typeof window.matchMedia !== "function") return;
        const media = window.matchMedia("(prefers-color-scheme: dark)");
        const sync = () => useThemeStore.getState().syncSystemTheme(media.matches ? "dark" : "light");
        sync();
        media.addEventListener("change", sync);
        return () => media.removeEventListener("change", sync);
    }, [themeMode]);

    useLayoutEffect(() => {
        if (!appearance || appearance.useDefaultColors) return;
        const root = document.documentElement;
        const variables = appearanceVariables(appearance);
        root.dataset.workbenchPalette = appearance.id;
        for (const [key, value] of Object.entries(variables)) root.style.setProperty(`--${key}`, value);
        return () => {
            delete root.dataset.workbenchPalette;
            for (const key of Object.keys(variables)) root.style.removeProperty(`--${key}`);
        };
    }, [appearance]);

    return (
        <QueryClientProvider client={queryClient}>
            <TooltipProvider>
                <ClientRootInit>{children}</ClientRootInit>
                <Toaster />
            </TooltipProvider>
        </QueryClientProvider>
    );
}
