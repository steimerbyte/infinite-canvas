import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMatch } from "react-router-dom";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { nanoid } from "nanoid";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import { ArrowDownLeft, ArrowUp, ArrowUpRight, ChartPie, Gauge, ImagePlus, Square, WrenchIcon } from "lucide-react";
import { Conversation, ConversationContent, ConversationScrollButton } from "@workbench/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@workbench/components/ai-elements/message";
import { Shimmer } from "@workbench/components/ai-elements/shimmer";
import { getStatusBadge } from "@workbench/components/ai-elements/tool";

import { ModelPicker } from "@workbench/components/model-picker";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { getAgentUsage } from "@workbench/lib/agent/agent-chat-usage";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { findGroupModel, useConfigStore } from "@workbench/stores/use-config-store";
import { useAgentStore } from "@workbench/stores/use-agent-store";
import { holdChatDraft, useAgentChatStore, type ChatSubmission } from "@workbench/stores/use-agent-chat-store";
import { createChatSubmission, sendAgentMessage } from "@workbench/services/api/agent-chat";
import { AgentChatSettings } from "./agent-chat-settings";
import { AgentChatImages } from "./agent-chat-images";
import { useAgentImages } from "./use-agent-images";
import "./agent-chat.css";

const tokenCountFormat = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const starterPrompts = ["Organize the nodes on the current canvas", "Write a storyboard script based on the canvas content", "Generate a set of new images in a consistent style from the existing images"];

const toolLabels: Record<string, string> = {
    canvas_get_state: "Read canvas", canvas_get_nodes: "Read node details", canvas_list_models: "View models", canvas_apply_ops: "Arrange canvas",
    canvas_create_text_nodes: "Create text", canvas_create_generation_flow: "Create generation flow",
    generation_get_status: "View generation progress", prompts_search: "Search prompts", assets_list: "View assets", assets_add: "Add assets",
    canvas_list_references: "View reference images", canvas_insert_media: "Insert media", canvas_view_image: "View image",
};

export function AgentChat() {
    const projectId = useMatch("/canvas/:id")!.params.id!;
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const config = useConfigStore((state) => state.config);
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const threadId = useAgentChatStore((state) => state.activeThreadIds[projectId]);
    const thread = useAgentChatStore((state) => state.threads.find((item) => item.id === threadId));
    const storageError = useAgentChatStore((state) => state.storageError);
    const threadLocked = useAgentChatStore((state) => state.receiving.has(threadId) || state.deletions.has(threadId));
    const run = useAgentChatStore((state) => state.run);
    const runningThreadId = useAgentStore((state) => state.runningThreadId);
    const liveItems = useAgentStore((state) => state.liveItems);
    const compacting = useAgentStore((state) => state.compacting);
    const draftThread = useMemo(() => threadId ?? nanoid(), [projectId, threadId]);
    const { images, adding, error: imageError, addImages, removeImage, capture } = useAgentImages(projectId, threadId, draftThread);
    const fileRef = useRef<HTMLInputElement>(null);
    const activeImagePreview = useRef<(() => void) | null>(null);
    const [prompt, setPrompt] = useState("");
    const pending = useRef<ChatSubmission | undefined>(undefined);
    const [notice, setNotice] = useState<{ threadId?: string; text: string }>();
    const saveError = notice?.threadId === draftThread ? notice?.text : undefined;
    const hasDraft = Boolean(prompt || images.length || adding);
    useLayoutEffect(() => { if (threadId && hasDraft) return holdChatDraft(threadId); }, [threadId, hasDraft]);
    const ready = useAgentChatStore((state) => state.ready);
    const items = runningThreadId === threadId ? liveItems : thread?.items;
    const busy = Boolean(run || runningThreadId);
    const localRun = run && run.projectId === projectId && (run.threadId === threadId || pending.current?.threadId === run.threadId) ? run : null;
    const saving = Boolean(localRun && !runningThreadId);
    // Replace the stop button so releasing the mouse or space after a reply ends does not trigger the next round.
    const actionKey = useMemo(() => localRun ? crypto.randomUUID() : "send", [localRun]);
    const thinking = busy && runningThreadId === threadId && !items?.some((item) => item.status === "running" && (item.role === "tool" || item.text));
    const usage = useMemo(() => getAgentUsage(items?.flatMap((item) => item.usage ? [item.usage] : []) ?? []), [items]);
    const outputTokensPerSecond = items?.findLast((item) => item.usage)?.outputTokensPerSecond;
    const contextWindow = findGroupModel(config, config.textModel)?.model?.agentSettings?.contextWindow;
    const usageFields = [
        { label: "Input", value: usage.inputTokens, icon: ArrowDownLeft, detail: ["Total input (including cache hits)", usage.cacheReadTokens !== undefined ? `Cache hits: ${usage.cacheReadTokens.toLocaleString("en-US")} Tokens` : null, usage.cacheHitRate !== undefined ? `Cache hit rate: ${usage.cacheHitRate.toFixed(1)}%` : null].filter(Boolean).join("\n") },
        { label: "Output", value: usage.outputTokens, icon: ArrowUpRight, detail: ["Total output (including reasoning)", usage.reasoningTokens !== undefined ? `Reasoning: ${usage.reasoningTokens.toLocaleString("en-US")} Tokens` : null].filter(Boolean).join("\n") },
    ];

    useLayoutEffect(() => {
        pending.current = undefined;
        setNotice((current) => current?.threadId === draftThread ? current : undefined);
        setPrompt("");
    }, [projectId, draftThread]);

    const send = () => {
        const history = useAgentChatStore.getState();
        if ((!prompt && !images.length) || busy || adding || !ready || history.run || history.receiving.has(threadId) || history.deletions.has(threadId) || history.activeThreadIds[projectId] !== threadId) return;
        const batch = capture();
        if (!batch) return;
        const previous = pending.current;
        const unchanged = previous?.item.text === prompt && previous.item.images?.length === images.length && images.every((image, index) => image.storageKey === previous.item.images![index].storageKey);
        const submission = unchanged ? previous : createChatSubmission(projectId, prompt, images, draftThread, previous);
        pending.current = submission;
        setNotice(undefined);
        void sendAgentMessage(projectId, prompt, { images, submission, signal: batch.signal, onSaved(state) {
            if (batch.signal.aborted || pending.current !== submission) return;
            pending.current = undefined;
            if (state === "previous") {
                setNotice({ threadId: draftThread, text: "The previous message was saved in the original chat and your draft is still here. Review it before sending." });
                return;
            }
            batch.received();
            setPrompt((value) => value === prompt ? "" : value);
            if (state === "advanced") setNotice({ threadId: submission.threadId, text: "Message saved, but the chat already has newer content, so no reply was requested this time." });
        }, onSaveError(error) {
            if (batch.signal.aborted || pending.current !== submission) return;
            if (error instanceof PluginError && error.code === "PLUGIN_CONFLICT") {
                pending.current = undefined;
                setNotice({ threadId: draftThread, text: "The chat changed. Review the chat history and draft, then send again." });
            } else setNotice({ threadId: draftThread, text: "The message's save was not confirmed. Your draft was kept; try sending again." });
        } });
    };

    return (
        <>
            {!items?.length ? (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-5 text-center">
                    <h3 className="m-0 font-heading text-base font-light">Describe what you want to do on the canvas</h3>
                    <div className="flex w-full flex-col gap-1.5">
                        {starterPrompts.map((text) => <Button key={text} type="button" variant="ghost" className="h-auto justify-center whitespace-normal rounded-none border border-border px-3 py-2 text-center text-sm font-normal transition-colors duration-200 ease-[var(--ease-default)] hover:bg-(--fd-hover)" style={{ color: theme.node.muted }} disabled={threadLocked} onClick={() => setPrompt(text)}>{text}</Button>)}
                    </div>
                </div>
            ) : <Conversation className="min-h-0 flex-1">
                <ConversationContent className="gap-5 px-5 py-5">
                    {items.map((item) => item.role === "tool" ? (
                        <div key={item.id} className="not-prose flex w-full items-center justify-between gap-4 rounded-none border border-border bg-surface p-3" title={item.text}>
                            <div className="flex items-center gap-2">
                                <WrenchIcon className="size-4 text-muted-foreground" />
                                <span className="font-medium text-sm">{toolLabels[item.toolName!] ?? "Canvas action"}</span>
                                {getStatusBadge(item.status === "running" ? "input-available" : item.status === "failed" ? "output-error" : "output-available")}
                            </div>
                        </div>
                    ) : item.role === "user" ? (
                        <Message key={item.id} from="user" className="max-w-[85%]">
                            {item.images?.length ? <AgentChatImages key={`${projectId}:${threadId}`} images={item.images} activePreview={activeImagePreview} /> : null}
                            {item.text ? <MessageContent className="whitespace-pre-wrap break-words leading-7">{item.text}</MessageContent> : null}
                        </Message>
                    ) : item.role === "error" || item.role === "notice" ? (
                        <p key={item.id} role="status" className="text-sm leading-6" style={{ color: theme.node.muted }}>{item.text}</p>
                    ) : item.text ? (
                        <Message key={item.id} from="assistant" className="max-w-full">
                            <MessageResponse className="agent-streamdown" isAnimating={item.status === "running"} lineNumbers={false} controls={{ code: { copy: true, download: false }, table: { copy: true, download: false, fullscreen: false } }} translations={{ copyCode: "Copy code", copied: "Copied", copyLink: "Copy link" }}>{item.text}</MessageResponse>
                        </Message>
                    ) : null)}
                    {thinking ? <div role="status" aria-live="polite"><Shimmer className="text-sm">{compacting ? "Compacting context…" : "Thinking…"}</Shimmer></div> : null}
                </ConversationContent>
                <ConversationScrollButton aria-label="Back to latest message" />
            </Conversation>}
            <div className="shrink-0 px-3 pb-3">
                {saveError || storageError ? <p role="alert" className="mb-2 text-xs" style={{ color: theme.node.muted }}>{saveError || "Chat history cannot be read or saved right now. Check storage and try again."}{storageError && <Button type="button" variant="ghost" size="xs" onClick={() => void useAgentChatStore.getState().flush().catch((error) => console.error("[agent] retry chat storage", error))}>Retry chat history</Button>}</p> : null}
                {usageFields.some(({ value }) => value !== undefined) || outputTokensPerSecond !== undefined || thread?.contextTokens !== undefined ? (
                    <div className="fd-nums mb-2 flex flex-nowrap items-center justify-center gap-3 whitespace-nowrap px-1 font-mono text-[11px] leading-5" style={{ color: theme.node.muted }} role="group" aria-label="Current chat usage">
                        {usageFields.map(({ label, value, icon: Icon, detail }) => value === undefined ? null : (
                            <span key={label} className="inline-flex shrink-0 items-center gap-1" aria-label={label} title={`${label}: ${value.toLocaleString("en-US")} Tokens\n${detail}`}>
                                <Icon className="size-3.5" aria-hidden="true" />
                                <span>{tokenCountFormat.format(value)}</span>
                            </span>
                        ))}
                        {outputTokensPerSecond !== undefined ? (
                            <span className="inline-flex shrink-0 items-center gap-1" aria-label="Output speed" title="Tokens per second in the latest round, including reasoning; excludes waiting before the first token and canvas operations">
                                <Gauge className="size-3.5" aria-hidden="true" />
                                <span>{outputTokensPerSecond.toFixed(1)} TPS</span>
                            </span>
                        ) : null}
                        {thread?.contextTokens !== undefined ? (
                            <span className="inline-flex shrink-0 items-center gap-1" aria-label="Context" title={`Latest round context: ${thread.contextTokens.toLocaleString("en-US")} Tokens${contextWindow ? ` / ${contextWindow.toLocaleString("en-US")} Tokens` : " (no limit set)"}\nIncludes input, output, tools, and reasoning; new input not yet counted.`}>
                                <ChartPie className="size-3.5" aria-hidden="true" />
                                <span>{contextWindow ? `${(thread.contextTokens / contextWindow * 100).toFixed(1)}%` : tokenCountFormat.format(thread.contextTokens)}</span>
                            </span>
                        ) : null}
                    </div>
                ) : null}
                {imageError || adding ? <p role="status" className="mb-2 text-xs" style={{ color: theme.node.muted }}>{adding ? "Adding images…" : imageError}</p> : null}
                <div className="fd-well rounded-none border px-3 pb-2 pt-2" style={{ borderColor: theme.node.stroke }} onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.stopPropagation(); } }} onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); event.stopPropagation(); void addImages(Array.from(event.dataTransfer.files)); } }} onPaste={(event) => { const files = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/")); if (files.length) { event.preventDefault(); event.stopPropagation(); void addImages(files); } }}>
                    {images.length ? <AgentChatImages key={`${projectId}:${threadId}`} images={images} activePreview={activeImagePreview} onRemove={removeImage} removeDisabled={saving} /> : null}
                    <Textarea className="agent-chat-input" rows={3} readOnly={threadLocked || saving} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Tell me what you want to do…" aria-label="Chat message" onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); }
                    }} />
                    <div className="mt-2 flex items-center gap-2">
                        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(event) => { void addImages(Array.from(event.target.files!)); event.target.value = ""; }} />
                        <Button type="button" variant="ghost" size="icon-sm" className="agent-panel-action" aria-label="Add reference image" title="Add reference images; you can also paste or drop them" disabled={busy || threadLocked || adding || !ready || storageError} onClick={() => fileRef.current?.click()}><ImagePlus className="size-4" /></Button>
                        <AgentChatSettings />
                        <div className="min-w-0 flex-1"><ModelPicker config={config} capability="text" value={config.textModel} onChange={(model) => updateConfig("textModel", model)} className="!min-w-0 !border-0 !px-1 !shadow-none" /></div>
                        <Button key={actionKey} type="button" variant="ghost" size="icon-sm" className="agent-panel-action" aria-label={saving ? "Cancel sending" : localRun ? "Stop reply" : saveError && pending.current ? "Retry sending" : "Send message"} disabled={!localRun && (busy || (!prompt && !images.length) || adding || !ready || threadLocked)} onClick={localRun ? () => {
                            const history = useAgentChatStore.getState();
                            if (history.run === localRun && history.activeThreadIds[projectId] === threadId && useAgentStore.getState().canvasContext?.snapshot.projectId === projectId) localRun.controller.abort();
                        } : send}>{localRun ? <Square className="size-4" /> : <ArrowUp className="size-4" />}</Button>
                    </div>
                </div>
            </div>
        </>
    );
}
