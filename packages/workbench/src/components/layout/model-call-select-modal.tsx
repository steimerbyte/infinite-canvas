import type { ChannelModel } from "@infinite-canvas/shared/channels";
import { modelCapabilityLabels } from "@workbench/constant/labels";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Check, CircleX, CodeXml, Download, Pencil, Plus, RotateCcw, Search, Trash2, Upload, X } from "lucide-react";
import { saveAs } from "file-saver";
import { nanoid } from "nanoid";
import { Dialog, DropdownMenu } from "radix-ui";
import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { defaultCallScriptId } from "@workbench/lib/model-utils";
import { builtinCallScripts } from "@infinite-canvas/model-runtime/call-scripts/builtin";
import { createCallScriptSource } from "@infinite-canvas/model-runtime/call-scripts/template";
import { callScriptsReady, listCallScripts, useCallScriptStore } from "@workbench/stores/use-call-script-store";
import { useConfigStore } from "@workbench/stores/use-config-store";
import { modelCapabilities, type CallScript, type ModelCapability } from "@infinite-canvas/shared/models";
import { ModelScriptEditor } from "./model-script-editor";
import { ChannelSegments } from "./channel-segments";
import { ChannelRemoveConfirmation } from "./channel-remove-confirmation";
import { ListEmpty } from "@workbench/components/ui/list-empty";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import styles from "./app-config-modal.module.css";

export function ModelCallSelectModal({ model, trigger, onSelect, onClose }: { model: ChannelModel; trigger: HTMLButtonElement; onSelect: (model: ChannelModel) => void; onClose: () => void }) {
    const saved = useCallScriptStore((state) => state.scripts);
    const removedBuiltinIds = useCallScriptStore((state) => state.removedBuiltinIds);
    const pluginScripts = useCallScriptStore((state) => state.pluginScripts);
    const channels = useConfigStore((state) => state.config.channels);
    const [category, setCategory] = useState<"all" | "builtin" | "plugin" | "custom">("all");
    const [capability, setCapability] = useState<ModelCapability>(model.capability);
    const [search, setSearch] = useState("");
    const [editing, setEditing] = useState<CallScript | null>(null);
    const [transferring, setTransferring] = useState(false);
    const uploadRef = useRef<HTMLInputElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const [panel, setPanel] = useState<HTMLDivElement | null>(null);
    const dismissed = useRef(false);
    const editorTrigger = useRef<HTMLButtonElement>(null);
    const activeView = useRef(false);
    useLayoutEffect(() => {
        activeView.current = true;
        return () => { activeView.current = false; };
    }, []);
    const dismiss = () => {
        dismissed.current = true;
        activeView.current = false;
        onClose();
    };
    useLayoutEffect(() => {
        if (editing || !editorTrigger.current) return;
        const origin = editorTrigger.current;
        editorTrigger.current = null;
        const active = document.activeElement;
        if (active === document.body || panel?.contains(active)) {
            (origin.isConnected ? origin : searchRef.current)?.focus({ preventScroll: true });
        }
    }, [editing, panel]);
    const options = listCallScripts(saved, removedBuiltinIds, pluginScripts);
    const sourceOf = (id: string) => builtinCallScripts.some((item) => item.id === id) ? "builtin" : pluginScripts.some((item) => item.id === id) ? "plugin" : "custom";
    const selected = model.scriptId ?? defaultCallScriptId(model.name, model.capability);
    const current = options.find((option) => option.id === selected && option.capability === model.capability);
    const visible = options.filter((option) => option.capability === capability && (category === "all" || sourceOf(option.id) === category) && `${option.name} ${option.description}`.toLowerCase().includes(search.toLowerCase()));

    const exportScripts = async (scripts: CallScript[]) => {
        setTransferring(true);
        try {
            const { createCallScriptArchive } = await import("@workbench/lib/call-script-archive");
            saveAs(await createCallScriptArchive(scripts), "call-scripts.zip");
        } catch {
            if (activeView.current) toast.error("Failed to export script package. Check that the logo is readable and try again.", workbenchMessageOptions.error);
        } finally {
            if (activeView.current) setTransferring(false);
        }
    };
    const importScripts = async (file: File) => {
        setTransferring(true);
        let scripts: CallScript[];
        try {
            await callScriptsReady;
            const { readCallScriptArchive } = await import("@workbench/lib/call-script-archive");
            scripts = await readCallScriptArchive(file);
        } catch {
            if (activeView.current) {
                toast.error("Unable to read script package. Use a complete script ZIP package.", workbenchMessageOptions.error);
                setTransferring(false);
            }
            return;
        }
        if (!activeView.current) return;
        try {
            await useCallScriptStore.getState().importScripts(scripts);
            if (!activeView.current) return;
            setCategory("custom");
            setCapability(scripts[0].capability);
            setSearch("");
            toast.success(`Imported ${scripts.length} scripts. Choose the call mode you want to use.`, workbenchMessageOptions.success);
        } catch {
            if (activeView.current) toast.error("Scripts were not imported. Please try again.", workbenchMessageOptions.error);
        } finally {
            if (activeView.current) setTransferring(false);
        }
    };
    const changeVisibility = async (id: string, restore: boolean) => {
        try {
            const directory = useCallScriptStore.getState();
            await (restore ? directory.restore(id) : directory.remove(id));
        } catch {
            if (activeView.current) toast.error("Script list not saved. Please try again.", workbenchMessageOptions.error);
        }
    };

    return (
        <Dialog.Root open onOpenChange={(next) => { if (!next) dismiss(); }}>
            <Dialog.Portal container={trigger.closest<HTMLElement>('[role="dialog"]')}>
                <Dialog.Overlay className="pointer-events-auto fixed inset-0 z-[1100] flex flex-col overflow-y-auto bg-scrim p-2 md:px-4">
                    <Dialog.Content ref={setPanel} aria-describedby={undefined} className={`${styles.channels} model-call-picker settings-network relative m-auto w-full max-w-[880px] shrink-0 rounded-none border border-border bg-popover px-6 py-5 font-sans text-sm leading-[1.57143] text-popover-foreground shadow-dialog outline-none`}
                        onEscapeKeyDown={(event) => {
                            if (editing) event.preventDefault();
                            else event.stopPropagation();
                        }} onCloseAutoFocus={(event) => {
                            event.preventDefault();
                            if (dismissed.current && trigger.isConnected && (document.activeElement === document.body || event.currentTarget instanceof HTMLElement && event.currentTarget.contains(document.activeElement))) trigger.focus({ preventScroll: true });
                        }}>
                        <Dialog.Close aria-label="Close" className="fd-focus-visible absolute top-3 right-3 grid size-8 cursor-pointer place-items-center rounded-none border border-transparent text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:border-border hover:bg-(--fd-hover) hover:text-foreground"><X aria-hidden className="size-4" /></Dialog.Close>
                        <header className="mb-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 pr-8">
                            <div className="flex min-w-48 flex-1 items-center gap-3">
                                <Dialog.Title className="m-0 shrink-0 font-heading text-xl leading-6 font-light">Select call mode</Dialog.Title>
                                <span className="min-w-0 truncate text-xs text-muted-foreground" title={model.name}>{model.name}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1 font-normal">
                                {removedBuiltinIds.length > 0 && <DropdownMenu.Root>
                                    <DropdownMenu.Trigger asChild><Button type="button" size="xs" variant="ghost"><RotateCcw aria-hidden className="size-4" />Restore hidden built-in scripts</Button></DropdownMenu.Trigger>
                                    <DropdownMenu.Portal container={panel}>
                                        <DropdownMenu.Content align="start" sideOffset={4} className="z-[1101] max-h-(--radix-dropdown-menu-content-available-height) max-w-[calc(100vw_-_16px)] overflow-y-auto rounded-none border border-border bg-popover p-1 font-sans text-sm leading-[1.57143] text-popover-foreground shadow-popup" onEscapeKeyDown={(event) => event.stopPropagation()}>
                                            {builtinCallScripts.filter((item) => removedBuiltinIds.includes(item.id)).map((item) => <DropdownMenu.Item key={item.id} className="cursor-pointer rounded-none px-3 py-1.5 text-sm text-popover-foreground outline-none data-highlighted:bg-(--fd-hover)" onSelect={() => void changeVisibility(item.id, true)}>{item.name}</DropdownMenu.Item>)}
                                        </DropdownMenu.Content>
                                    </DropdownMenu.Portal>
                                </DropdownMenu.Root>}
                                <ChannelRemoveConfirmation question="Only import script packages from trusted sources" description="Call modes run locally and can read the selected channel's keys and access the network. Make sure the scripts come from an author you trust." fallbackFocus={searchRef} onConfirm={() => uploadRef.current?.click()}>
                                    <Button type="button" size="xs" variant="ghost" disabled={transferring}><Upload aria-hidden className="size-4" />Import script package</Button>
                                </ChannelRemoveConfirmation>
                                <Button type="button" size="xs" variant="ghost" disabled={transferring || !options.length} onClick={() => void exportScripts(options)}><Download aria-hidden className="size-4" />Export all</Button>
                            </div>
                        </header>
                        <div className="flex max-h-[65vh] flex-col gap-3">
                            <div className="flex shrink-0 flex-wrap items-center gap-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="shrink-0 text-xs text-muted-foreground">Model type</span>
                                    <ChannelSegments label="Model type" options={modelCapabilities} labels={modelCapabilityLabels} value={capability} onChange={setCapability} />
                                </div>
                                <ChannelSegments label="Call mode category" options={["all", "builtin", "plugin", "custom"] as const} labels={{ all: "All", builtin: "Built-in", plugin: "Plugin", custom: "Custom" }} value={category} onChange={setCategory} />
                                <div className="settings-network-field flex min-w-40 flex-1 items-center gap-1">
                                    <Search aria-hidden className="size-3.5 shrink-0 text-faint" />
                                    <Input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search call modes or descriptions" aria-label="Search call modes or descriptions" />
                                    <button type="button" aria-label="Clear search" className={search ? undefined : "invisible"} onClick={() => { setSearch(""); searchRef.current?.focus(); }}><CircleX aria-hidden className="size-3" /></button>
                                </div>
                            </div>
                            <input ref={uploadRef} type="file" accept=".zip,application/zip" className="hidden" onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = "";
                                if (file) void importScripts(file);
                            }} />
                            <div className="thin-scrollbar min-h-0 overflow-y-auto py-1 pl-1 pr-2">
                                {!visible.length && <ListEmpty className="" text="No matching call modes. Try adjusting the keywords, category, or model type." />}
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                    {visible.map((option) => {
                                        const active = option.id === current?.id;
                                        const source = sourceOf(option.id), readonly = source !== "custom";
                                        const inUse = option.id === selected || channels.some((channel) => channel.groups.some((group) => group.models.some((item) => (item.scriptId ?? defaultCallScriptId(item.name, item.capability)) === option.id)));
                                        return <article key={option.id} data-active={active} className="flex min-w-0 flex-col overflow-hidden rounded-none border border-border bg-surface transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) data-[active=true]:border-highlight data-[active=true]:bg-(--fd-selected)">
                                            <button type="button" aria-label={`Use ${option.name}`} aria-pressed={active} disabled={!option.source} className="flex min-h-36 min-w-0 flex-1 cursor-pointer flex-col gap-3 rounded-none p-4 text-left outline-ring focus-visible:outline-1 focus-visible:outline-offset-[-2px] disabled:cursor-not-allowed disabled:opacity-50" onClick={() => { onSelect({ ...model, capability: option.capability, scriptId: option.id }); dismiss(); }}>
                                                <span className="flex w-full items-start gap-3">
                                                    {option.logo ? <img src={option.logo} alt="" className={`mt-0.5 size-6 shrink-0 object-contain ${option.invertInDark ? "dark:invert" : ""}`} /> : <CodeXml aria-hidden="true" className="mt-0.5 size-6 shrink-0" />}
                                                    <span className="min-w-0 flex-1">
                                                        <span className="block text-[13px] font-medium leading-5 text-foreground [overflow-wrap:anywhere]">{option.name}</span>
                                                        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] leading-4 text-muted-foreground">
                                                            <span>{modelCapabilityLabels[option.capability]}</span><span aria-hidden="true">·</span><span>{{ builtin: "Built-in", plugin: "Plugin", custom: "Custom" }[source]}</span>
                                                        </span>
                                                    </span>
                                                </span>
                                                <span className="max-w-full text-xs leading-5 whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">{option.description}</span>
                                            </button>
                                            <div className="mx-4 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-border py-2">
                                                <span className={`flex shrink-0 items-center gap-1 text-[11px] ${active ? "text-highlight" : "text-muted-foreground"}`}>{active && <><Check aria-hidden="true" className="size-3.5" />In use</>}</span>
                                                <div className="-mr-1 ml-auto flex items-center gap-0.5">
                                                    <Button type="button" size="xs" variant="ghost" onClick={(event) => {
                                                        editorTrigger.current = event.currentTarget;
                                                        setEditing(readonly ? { ...option, id: nanoid(), name: `${option.name} (Custom)` } : option);
                                                    }}><Pencil aria-hidden className="size-3.5" />{readonly ? "Save as copy" : "Edit"}</Button>
                                                    <Button type="button" size="xs" variant="ghost" className="w-6 px-0!" title="Export script" aria-label={`Export ${option.name}`} disabled={transferring} onClick={() => void exportScripts([option])}><Download aria-hidden className="size-3.5" /></Button>
                                                    {source !== "plugin" && <ChannelRemoveConfirmation question={`Delete "${option.name}"?`} description={inUse ? "A model is currently using this script. After deletion, you must select a call mode again to continue generating." : undefined} fallbackFocus={searchRef} onConfirm={() => changeVisibility(option.id, false)}>
                                                        <Button type="button" size="xs" variant="ghost" className="w-6 px-0!" title="Delete" aria-label="Delete"><Trash2 aria-hidden className="size-3.5" /></Button>
                                                    </ChannelRemoveConfirmation>}
                                                </div>
                                            </div>
                                        </article>;
                                    })}
                                    <button type="button" className="col-span-full flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-none border border-dashed border-border bg-transparent px-4 py-3 text-xs text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-[-2px] focus-visible:outline-ring" onClick={(event) => {
                                        editorTrigger.current = event.currentTarget;
                                        setEditing({ id: nanoid(), name: "", description: "", capability, source: createCallScriptSource(capability) });
                                    }}>
                                        <Plus className="size-4" aria-hidden="true" />
                                        <span>Add script</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                        <footer className="mt-3 flex justify-end"><Dialog.Close asChild><Button type="button" variant="outline" aria-label="Cancel">Cancel</Button></Dialog.Close></footer>
                        {editing && panel && <ModelScriptEditor value={editing} modelName={model.name} container={panel} onSave={(script) => {
                            setEditing(null);
                            setCategory(builtinCallScripts.some((item) => item.id === script.id) ? "builtin" : "custom");
                            setCapability(script.capability);
                            setSearch("");
                            toast.success("Script saved. You can now select it from the list.", workbenchMessageOptions.success);
                        }} onClose={() => setEditing(null)} />}
                    </Dialog.Content>
                </Dialog.Overlay>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
