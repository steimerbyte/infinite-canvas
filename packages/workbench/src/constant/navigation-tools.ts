import type { PluginNavigationEntry } from "@infinite-canvas/plugin-sdk";
import { createContext } from "react";
import type { LucideIcon } from "lucide-react";

type NavigationTool = {
    /**
     * Primary route for this navigation item.
     */
    slug: string;
    /**
     * Display name for the navigation item.
     */
    label: string;
    /**
     * Navigation icon.
     */
    icon: LucideIcon;
};

export const NavigationContext = createContext<readonly NavigationTool[]>([]);

export const NavigationCatalogContext = createContext<readonly PluginNavigationEntry[]>([]);
