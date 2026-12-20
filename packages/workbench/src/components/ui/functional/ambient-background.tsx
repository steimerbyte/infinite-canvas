import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { useThemeStore } from "@workbench/stores/use-theme-store";

/**
 * Theme-derived ambient wafer behind content. Renders nothing when `backgroundGradient` is off.
 * Place inside an isolated/relative page container (content above with `relative z-10`), or pass
 * `className` to adapt positioning; default is a fixed z-0 layer.
 */
export function AmbientBackground({ className }: { className?: string }) {
    const backgroundGradient = useThemeStore((state) => state.backgroundGradient);
    if (!backgroundGradient) return null;
    return (
        <div aria-hidden data-slot="ambient-background" className={cn("fd-ambient", className)}>
            <div className="fd-ambient__field" />
        </div>
    );
}
