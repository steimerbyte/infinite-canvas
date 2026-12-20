import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Puzzle } from "lucide-react";
import { getPluginErrorMessage, selectPluginVersion, type PluginIndex } from "@infinite-canvas/shared/plugins";
import { APP_VERSION } from "@workbench/constant/env";
import { installPlugin } from "@workbench/lib/plugins/manager";
import { plugins as adapter } from "@workbench/services/plugins/runtime";
import { usePluginStore } from "@workbench/stores/use-plugin-store";

/** Plugin list published by the current download source; callers remount with a new key after changing the source. */
export function PluginMarket() {
    const installed = usePluginStore((state) => state.plugins);
    const [index, setIndex] = useState<PluginIndex>();
    const [busy, setBusy] = useState<string>();
    const [error, setError] = useState<string>();
    useEffect(() => {
        let active = true;
        adapter.index().then((value) => { if (active) setIndex(value); }, (reason) => { if (active) setError(getPluginErrorMessage(reason)); });
        return () => { active = false; };
    }, []);
    const install = async (name: string) => {
        setBusy(name);
        setError(undefined);
        try { await installPlugin({ name, version: "latest" }); toast.success("Plugin installed"); }
        catch (reason) { setError(getPluginErrorMessage(reason)); }
        finally { setBusy(undefined); }
    };
    return <div className="space-y-3">
        {error ? <p role="alert" className="m-0 text-sm text-error">{error}</p> : null}
        {!index && !error ? <p role="status" className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : null}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4">
            {index?.plugins.map((entry) => {
                const latest = selectPluginVersion(entry, "latest", APP_VERSION);
                const current = installed.find((record) => record.package.name === entry.name)?.package.version;
                return <article key={entry.name} className="flex min-w-0 flex-col gap-3 rounded-none border border-border bg-surface p-5">
                    <div className="flex items-center gap-3">
                        <span className="grid size-11 shrink-0 place-items-center rounded-none border border-border bg-surface-2">
                            {entry.icon ? <img src={entry.icon} alt="" className="size-6" /> : <Puzzle className="size-6 text-faint" />}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate font-medium text-foreground">{entry.title}</span>
                            <span className="truncate text-xs text-muted-foreground">{[latest, entry.author].filter(Boolean).join(" · ")}</span>
                        </span>
                    </div>
                    <p className="m-0 line-clamp-2 min-h-10 text-sm leading-5 text-muted-foreground">{entry.description}</p>
                    <div className="flex justify-end">
                        {latest
                            ? <Button size="sm" variant={current ? "outline" : "default"} disabled={Boolean(busy) || current === latest} onClick={() => void install(entry.name)}>{busy === entry.name ? "Installing…" : current === latest ? "Installed" : current ? "Update" : "Install"}</Button>
                            : <span className="text-xs text-faint">Not supported by this version</span>}
                    </div>
                </article>;
            })}
        </div>
    </div>;
}
