import { modelCapabilityLabels } from "@workbench/constant/labels";
import { javascript } from "@codemirror/lang-javascript";
import CodeMirror, { runScopeHandlers, type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import { ArrowRight, Copy, FileCode2, LoaderCircle, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useCopyText } from "@workbench/hooks/use-copy-text";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { getPluginAuthoringPrompt } from "@workbench/services/api/model-plugin";
import { createCallScriptSource } from "@infinite-canvas/model-runtime/call-scripts/template";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { useCallScriptStore } from "@workbench/stores/use-call-script-store";
import { modelCapabilities, type CallScript } from "@infinite-canvas/shared/models";
import { ChannelSegments } from "./channel-segments";
import { ChannelRemoveConfirmation } from "./channel-remove-confirmation";

export function ModelScriptEditor({ value, modelName, container, onSave, onClose }: { value: CallScript; modelName: string; container: HTMLElement; onSave: (script: CallScript) => void; onClose: () => void }) {
    const editorTheme = useThemeStore((state) => state.theme);
    const copyText = useCopyText();
    const editor = useRef<ReactCodeMirrorRef>(null);
    const [draft, setDraft] = useState(value);
    const current = useRef<CallScript | null>(draft);
    const [saving, setSaving] = useState(false);
    const pending = useRef(false);
    useLayoutEffect(() => {
        current.current = draft;
        return () => { current.current = null; };
    }, [draft]);
    const valid = Boolean(draft.name && draft.source);
    const saveDraft = async () => {
        if (pending.current) return;
        pending.current = true;
        setSaving(true);
        try {
            await useCallScriptStore.getState().save(draft);
            if (current.current === draft) onSave(draft);
        } catch {
            if (current.current) toast.error("Script not saved. Please try again.", workbenchMessageOptions.error);
        } finally {
            pending.current = false;
            if (current.current) setSaving(false);
        }
    };

    return (
        <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
            <Dialog.Portal container={container}>
                <Dialog.Overlay className="fixed inset-0 z-[1200] bg-scrim" />
                <Dialog.Content aria-describedby={undefined} className="model-script-editor settings-network fixed inset-0 z-[1200] flex h-dvh flex-col overflow-y-auto bg-popover px-6 py-5 font-sans text-sm leading-[1.57143] text-popover-foreground outline-none"
                    onEscapeKeyDown={(event) => {
                        event.stopPropagation();
                        const view = editor.current?.view;
                        const target = event.target;
                        // The dialog receives Escape during capture; let the editor's own completion, search, and other shortcuts handle it first.
                        if (view && target instanceof Element && view.dom.contains(target) && runScopeHandlers(view, event, target.closest(".cm-search") ? "search-panel" : "editor")) {
                            event.preventDefault();
                        }
                    }} onCloseAutoFocus={(event) => event.preventDefault()}>
                    <Dialog.Close aria-label="Close" className="fd-focus-visible absolute top-3 right-3 grid size-8 cursor-pointer place-items-center rounded-none border border-transparent text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:border-border hover:bg-(--fd-hover) hover:text-foreground"><X aria-hidden className="size-4" /></Dialog.Close>
                    <Dialog.Title className="m-0 mb-2 shrink-0 pr-8 font-heading text-xl leading-6 font-light">Edit call script</Dialog.Title>
                    <div className="flex min-h-0 flex-1 flex-col">
                        <div className="grid min-h-0 overflow-y-auto items-start gap-3 pb-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                            <label className="grid min-w-0 gap-1 text-xs text-label">
                                Script name
                                <Input className="settings-network-field text-sm!" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
                            </label>
                            <div className="grid justify-items-start gap-1 text-xs text-label">
                                <span>Applies to</span>
                                <ChannelSegments label="Applies to" value={draft.capability} options={modelCapabilities} labels={modelCapabilityLabels} onChange={(capability) => {
                                    setDraft({ ...draft, capability, source: draft.source === createCallScriptSource(draft.capability) ? createCallScriptSource(capability) : draft.source });
                                }} />
                            </div>
                            <label className="grid min-w-0 gap-1 text-xs text-label sm:col-span-2">
                                Description and call path
                                <Textarea rows={1} className="min-h-8 field-sizing-content! resize-none" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
                            </label>
                        </div>
                        <div className="flex min-h-min min-w-0 flex-1 flex-col overflow-hidden rounded-none border border-border">
                            <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2">
                                <ChannelRemoveConfirmation question="Replace the current source with the initial template for the selected type? Changes take effect after saving." onConfirm={() => setDraft({ ...draft, source: createCallScriptSource(draft.capability) })}>
                                    <Button type="button" variant="ghost"><FileCode2 aria-hidden className="size-3.5" />Reset to initial template</Button>
                                </ChannelRemoveConfirmation>
                                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:ml-auto">
                                    <span className="text-xs leading-5 text-muted-foreground">Not sure how to write it? Copy the instructions and send them to your AI to complete the script.</span>
                                    <div className="flex shrink-0 items-center gap-1">
                                        <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
                                        <Button type="button" variant="ghost" onClick={() => void copyText(getPluginAuthoringPrompt(draft.capability, modelName, draft.source), "Instructions copied. Paste them to your AI and describe what you need.")}><Copy aria-hidden className="size-3.5" />Copy instructions</Button>
                                    </div>
                                </div>
                            </div>
                            <CodeMirror ref={editor} value={draft.source} onChange={(source) => setDraft((current) => ({ ...current, source }))} height="100%" theme={editorTheme} extensions={[javascript()]} placeholder="// Write your script here; return the generation result." className="min-h-lh flex-1 overflow-hidden [contain:size] [&_.cm-editor]:h-full [&_.cm-scroller]:overflow-auto" style={{ fontSize: 13 }} />
                        </div>
                        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 pt-4">
                            <span className="text-xs text-muted-foreground">After saving, this applies to all models using this script.</span>
                            <div className="flex gap-2">
                                <Dialog.Close asChild><Button type="button" variant="outline" aria-label="Cancel">Cancel</Button></Dialog.Close>
                                <Button type="button" aria-label="Save" disabled={!valid} aria-disabled={!valid || saving} aria-busy={saving} onClick={saveDraft}>
                                    {saving && <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />}Save
                                </Button>
                            </div>
                        </footer>
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
