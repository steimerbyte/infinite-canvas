import { statusWidgets } from "@infinite-canvas/plugin-sdk/builtin";
import { PluginBoundary } from "@workbench/components/plugins/plugin-contributions";
import { applicationBinding } from "@workbench/lib/plugins/registry";
import { getPluginContributions } from "@workbench/lib/plugins/runtime";
import { usePluginStore } from "@workbench/stores/use-plugin-store";

/**
 * Fixed status area in the bottom-right corner; the host only renders the container, every widget owns its own logic.
 * Contributions are rendered after the owning plugin finished startup, because widgets commonly read state created in setup.
 */
export function PluginStatusWidgets() {
    const states = usePluginStore((state) => state.states);
    usePluginStore((state) => state.revision);
    const widgets = getPluginContributions(statusWidgets, applicationBinding).filter(({ entry }) => !entry.signal.aborted && states[entry.pluginId]?.status !== "starting");
    return <div data-slot="status-widgets" className="pointer-events-none fixed right-4 bottom-4 z-40 flex flex-col items-end gap-2">
        {widgets.map(({ ctx, item, entry }) => {
            const Content = item.Content;
            return <PluginBoundary key={`${entry.pluginId}:${entry.id}`} resetKey={entry} remountOnReset pluginId={entry.pluginId} contributionId={`${entry.point}/${entry.id}`} callbackName="Content" fallback={null}>
                <Content ctx={ctx} />
            </PluginBoundary>;
        })}
    </div>;
}
