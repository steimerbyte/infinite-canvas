import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { settings, syncTransports } from "@infinite-canvas/plugin-sdk/builtin";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@infinite-canvas/plugin-sdk/ui/alert-dialog";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@infinite-canvas/plugin-sdk/ui/tabs";
import { ArrowLeft, ChevronRight, Copy, Download, Puzzle, RefreshCw, Settings2, Trash2, Upload } from "lucide-react";
import { DEFAULT_PLUGIN_REGISTRY, PLUGIN_PACKAGE_MAX_BYTES, pluginDisplayVersion, getPluginErrorMessage, PluginError, pluginErrorMessages, type InstalledPlugin } from "@infinite-canvas/shared/plugins";
import { installPlugin, installPluginPackage, refreshPlugins, reloadDevelopmentPlugin, setPluginEnabled, uninstallPlugin } from "@workbench/lib/plugins/manager";
import { plugins as adapter } from "@workbench/services/plugins/runtime";
import { network } from "@workbench/services/network/runtime";
import { useCopyText } from "@workbench/hooks/use-copy-text";
import { pluginAiPrompt } from "@workbench/lib/plugins/ai-prompt";
import { usePluginStore } from "@workbench/stores/use-plugin-store";
import { pluginRegistry } from "@workbench/lib/plugins/registry";
import { PluginDetails } from "@workbench/components/plugins/plugin-details";
import { PluginMarket } from "@workbench/components/layout/plugin-market";
import { PluginIcon } from "@workbench/components/plugins/plugin-icon";
import { PluginBoundary, PluginSettingsView } from "@workbench/components/plugins/plugin-contributions";

export function ConfigPlugins({ signal }: { signal: AbortSignal }) {
    usePluginStore((state) => state.revision);
    const plugins = usePluginStore((state) => state.plugins);
    const states = usePluginStore((state) => state.states);
    const [spec, setSpec] = useState("");
    const [registry, setRegistry] = useState(DEFAULT_PLUGIN_REGISTRY);
    const [registryOpen, setRegistryOpen] = useState(false);
    const [page, setPage] = useState("mine");
    const [sourceRevision, setSourceRevision] = useState(0);
    const registryEdited = useRef(false);
    const uploadInput = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState<Record<string, number>>({});
    const actionSequence = useRef(0);
    const [error, setError] = useState<string | null>(null);
    const copyText = useCopyText();
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState("details");
    const selected = plugins.find((record) => record.package.infiniteCanvas.id === selectedId);
    useEffect(() => {
        let active = true;
        void Promise.all([
            adapter.config().then((config) => {
                if (active && !signal.aborted && !registryEdited.current) setRegistry(config.registry);
            }),
            refreshPlugins(),
        ]).catch((error) => { if (active && !signal.aborted) setError(getPluginErrorMessage(error)); });
        return () => { active = false; };
    }, [signal]);
    const run = async (id: string, action: () => Promise<unknown>, success: string) => {
        if (signal.aborted) return;
        const sequence = ++actionSequence.current;
        setBusy((current) => ({ ...current, [id]: sequence }));
        setError(null);
        try { await action(); if (!signal.aborted) toast.success(success); }
        catch (error) { if (!signal.aborted && !(error instanceof PluginError && error.code === "PLUGIN_INACTIVE")) setError(getPluginErrorMessage(error)); }
        finally { if (!signal.aborted) setBusy((current) => { if (current[id] !== sequence) return current; const next = { ...current }; delete next[id]; return next; }); }
    };
    const install = () => run("install", async () => {
        const response = await fetch(network.url(spec));
        if (!response.ok) throw new PluginError("PLUGIN_DOWNLOAD_FAILED");
        await installPluginPackage(new Uint8Array(await response.arrayBuffer()));
        if (!signal.aborted) setSpec("");
    }, "Plugin installed");
    const uploadPackage = (file: File) => {
        if (file.size > PLUGIN_PACKAGE_MAX_BYTES) { setError(pluginErrorMessages.PLUGIN_PACKAGE_TOO_LARGE); return; }
        void run("install", async () => {
            await installPluginPackage(new Uint8Array(await file.arrayBuffer()));
        }, "Plugin installed");
    };
    const setEnabled = (record: InstalledPlugin, enabled: boolean) => void run(record.package.infiniteCanvas.id, () => setPluginEnabled(record, enabled), enabled ? "Enabled setting saved" : "Disabled setting saved");
    const pluginTabs = (id: string) => [...pluginRegistry.getSnapshot(settings), ...pluginRegistry.getSnapshot(syncTransports)].filter((entry) => entry.pluginId === id).map((entry) => ({ entry, title: entry.value.title }));
    const statusMessage = (id: string) => states[id]?.error ? <p role="alert" className="m-0 text-xs text-error">{pluginErrorMessages[states[id].error!]}</p> : null;
    const controls = (record: InstalledPlugin, detail = false) => {
        const id = record.package.infiniteCanvas.id;
        const status = states[id]?.status;
        return <div className="flex min-h-8 flex-nowrap items-center gap-1">
            <label htmlFor={`enable-plugin-${id}`} className="mr-auto flex shrink-0 items-center gap-2 pr-2 text-sm">Enable plugin<Switch id={`enable-plugin-${id}`} checked={record.enabled} disabled={Boolean(busy[id]) && !(record.enabled && status === "starting")} onCheckedChange={(enabled) => setEnabled(record, enabled)} /></label>
            {detail && status === "starting" ? <span className="text-xs text-muted-foreground">Starting…</span> : null}
            {record.startupSkipped && record.enabled ? <Button variant="ghost" size="sm" disabled={Boolean(busy[id])} onClick={() => void run(id, () => setPluginEnabled(record, true), "Plugin enabled")}>Start plugin</Button> : null}
            {!detail && pluginTabs(id).length ? <Button variant="ghost" size="sm" onClick={() => { setSelectedId(id); setActiveTab(pluginTabs(id)[0].entry.id); setError(null); }}><Settings2 className="size-4" />Settings</Button> : null}
            {import.meta.env.DEV && record.local ? <Button variant="ghost" size="icon-sm" aria-label="Reload" title="Reload" disabled={Boolean(busy[id])} onClick={() => void run(id, () => reloadDevelopmentPlugin(record), "Plugin reloaded")}><RefreshCw className="size-4" /></Button> : null}
            {!detail && !record.local ? <>
                {record.uploaded || record.package.version === "local" ? null : <Button variant="ghost" size="icon-sm" aria-label="Update" title="Update" disabled={Boolean(busy[id])} onClick={() => void run(id, () => installPlugin({ name: record.package.name, version: "latest" }), "Plugin updated")}><RefreshCw className="size-4" /></Button>}
                <AlertDialog><AlertDialogTrigger asChild><Button variant="ghost" size="icon-sm" className="text-error" aria-label="Uninstall" title="Uninstall" disabled={Boolean(busy[id])}><Trash2 className="size-4" /></Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Uninstall plugin?</AlertDialogTitle><AlertDialogDescription>Generated content will be kept.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => void run(id, () => uninstallPlugin(id), "Plugin uninstalled")}>Uninstall</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
            </> : null}
        </div>;
    };
    if (selected) {
        const { infiniteCanvas: manifest } = selected.package;
        const tabs = pluginTabs(manifest.id);
        return <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 sm:p-6 lg:px-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="ghost" size="sm" onClick={() => { setSelectedId(null); setError(null); }}><ArrowLeft className="size-4" />Back to plugin list</Button>
                {controls(selected, true)}
            </div>
            {error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
            {statusMessage(manifest.id)}
            <Tabs value={tabs.some(({ entry }) => entry.id === activeTab) ? activeTab : "details"} onValueChange={setActiveTab} className="gap-6">
                <TabsList variant="line" className="w-full justify-start gap-6 border-b border-border">
                    <TabsTrigger value="details" className="flex-none">Plugin details</TabsTrigger>
                    {tabs.map(({ entry, title }) => <TabsTrigger key={entry.id} value={entry.id} className="flex-none">{title}</TabsTrigger>)}
                </TabsList>
                <TabsContent value="details"><PluginBoundary pluginId={manifest.id} contributionId="details" callbackName="Content" resetKey={selected}><PluginDetails key={manifest.id} record={selected} /></PluginBoundary></TabsContent>
                {tabs.map(({ entry }) => activeTab === entry.id ? <TabsContent key={entry.id} value={entry.id}><PluginSettingsView key={entry.id} pluginId={manifest.id} entryId={entry.id} signal={signal} /></TabsContent> : null)}
            </Tabs>
        </div>;
    }
    return <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 sm:p-6 lg:px-8">
        <Tabs value={page} onValueChange={setPage} className="gap-6">
            <div className="flex items-center justify-between gap-2">
                <TabsList variant="line" className="justify-start gap-6">
                    <TabsTrigger value="mine" className="flex-none">My plugins</TabsTrigger>
                    <TabsTrigger value="install" className="flex-none">Install plugins</TabsTrigger>
                </TabsList>
                <div className="flex items-center gap-1">
                    {page === "mine" && adapter.localDirectory ? <Button variant="ghost" size="sm" onClick={() => void adapter.localDirectory!().then((directory) => copyText(pluginAiPrompt(directory), "Copied. Send it to your AI assistant and describe the plugin you want.")).catch((reason) => setError(getPluginErrorMessage(reason)))}><Copy className="size-4" />Have AI write a plugin for me</Button> : null}
                    {page === "mine" && adapter.localDirectory ? <Button variant="ghost" size="sm" disabled={Boolean(busy.reload)} onClick={() => void run("reload", refreshPlugins, "Local plugins reloaded")}><RefreshCw className="size-4" />Reload local plugins</Button> : null}
                    {page === "install" ? <Button variant="ghost" size="sm" onClick={() => setRegistryOpen(true)}><Settings2 className="size-4" />Download source settings</Button> : null}
                </div>
            </div>
        <Dialog open={registryOpen} onOpenChange={setRegistryOpen}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Plugin download source</DialogTitle>
                    <DialogDescription>Enter the URL of the plugin list index.json. Plugins are installed and updated from this list; usually no change is needed.</DialogDescription>
                </DialogHeader>
                <Input aria-label="Plugin download source" value={registry} disabled={Boolean(busy.registry)} onChange={(event) => { registryEdited.current = true; setRegistry(event.target.value); }} placeholder={DEFAULT_PLUGIN_REGISTRY} />
                <DialogFooter>
                    <Button variant="outline" onClick={() => setRegistryOpen(false)}>Cancel</Button>
                    <Button disabled={Boolean(busy.registry)} onClick={() => { registryEdited.current = true; void run("registry", async () => { await adapter.configure({ registry }); setSourceRevision((value) => value + 1); setRegistryOpen(false); }, "Download source saved"); }}>Save</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
            {error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
            <TabsContent value="mine">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4">
            {plugins.length ? plugins.map((record) => {
                const { infiniteCanvas: manifest } = record.package;
                return <article key={manifest.id} className="flex min-w-0 flex-col overflow-hidden rounded-none border border-border bg-surface transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover)">
                    <button type="button" aria-label={`View ${manifest.name} details`} className="fd-focus-visible group flex flex-1 cursor-pointer flex-col gap-3 rounded-none px-5 pb-3 pt-5 text-left" onClick={() => { setSelectedId(manifest.id); setActiveTab("details"); setError(null); }}>
                        <div className="flex w-full items-center gap-3">
                            <span className="grid size-11 shrink-0 place-items-center rounded-none border border-border bg-surface-2 [&_img]:size-6 [&_svg]:size-6"><PluginIcon record={record} /></span>
                            <span className="flex min-w-0 flex-1 flex-col">
                                <span className="truncate font-medium text-foreground">{manifest.name}</span>
                                <span className="truncate text-xs text-muted-foreground">{[pluginDisplayVersion(record.package), record.package.author, record.local ? "In development" : undefined, states[manifest.id]?.status === "starting" ? "Starting…" : undefined].filter(Boolean).join(" · ")}</span>
                            </span>
                            <ChevronRight className="size-4 shrink-0 text-faint transition-[color,translate] duration-200 ease-[var(--ease-terminal)] group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none" />
                        </div>
                        <p className="m-0 line-clamp-2 min-h-10 text-sm leading-5 text-muted-foreground">{record.package.description}</p>
                    </button>
                    <div className="space-y-2 pb-3 pl-5 pr-3 pt-1">
                        {statusMessage(manifest.id)}
                        {controls(record)}
                    </div>
                </article>;
            }) : <div className="col-span-full flex flex-col items-center gap-2 rounded-none border border-dashed border-border px-6 py-14 text-center">
                <Puzzle className="size-8 text-faint" />
                <p className="m-0 text-sm font-medium text-foreground">No plugins installed yet</p>
                <p className="m-0 max-w-sm text-xs text-muted-foreground">Go to "Install plugins" to choose plugins; once installed, you can enable, update, and configure them here.</p>
            </div>}
        </div>
            </TabsContent>
            <TabsContent value="install" className="space-y-6">
        <div className="flex flex-wrap gap-2">
            <Input aria-label="Plugin package URL" className="min-w-48 flex-1" disabled={Boolean(busy.install)} placeholder="Enter the plugin package URL, e.g. https://example.com/canvas-plugin-xxx-1.0.0.tgz" value={spec} onChange={(event) => setSpec(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && spec && !busy.install) void install(); }} />
            <Button disabled={!spec || Boolean(busy.install)} onClick={() => void install()}><Download className="size-4" />{busy.install ? "Installing…" : "Install"}</Button>
            <input ref={uploadInput} type="file" accept=".tgz,.tar.gz,application/gzip" className="hidden" onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) uploadPackage(file);
            }} />
            <Button variant="outline" title="Supports .tgz plugin files, up to 30 MB" disabled={Boolean(busy.install)} onClick={() => uploadInput.current?.click()}><Upload className="size-4" />Upload plugin package</Button>
        </div>
                <PluginMarket key={sourceRevision} />
            </TabsContent>
        </Tabs>
    </div>;
}
