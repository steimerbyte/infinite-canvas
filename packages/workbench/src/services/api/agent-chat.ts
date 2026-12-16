import { nanoid } from "nanoid";
import type { ModelMessage } from "ai";
import { formatChatImagePrompt } from "@infinite-canvas/shared/chat";
import { PluginError } from "@infinite-canvas/shared/plugins";

import { useAgentStore } from "@workbench/stores/use-agent-store";
import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { agentHistoryReady, confirmChatSubmission, useAgentChatStore, type AgentChatImage, type AgentChatItem, type ChatSubmission } from "@workbench/stores/use-agent-chat-store";
import { channelWrites, resolveModelRequestConfig, useConfigStore } from "@workbench/stores/use-config-store";
import { callScriptsReady } from "@workbench/stores/use-call-script-store";
import { createCanvasTools } from "@workbench/lib/agent/canvas-tools";
import { runModelCall } from "./model-plugin";
import type { TextAgentResult } from "./text-agent";

const instructions = "You are the Infinite Canvas assistant. Start with canvas_get_state to read a concise overview; when you need full content, query by ID with canvas_get_nodes; use selectedOnly for selected content and canvas_apply_ops for batch changes. Write operations return only this change, so there is no need to re-read the whole canvas each time. Use canvas_list_models to look up models and never guess model names; always use canvas_create_generation_flow for generation, with autoRun=true to submit and false to only create the flow. Only operate on the current project, and respect the original node content and image aspect ratios. For grouping, use group_nodes in canvas_apply_ops to create real groups, do not substitute text titles; adjust members with set_group_members and dissolve with ungroup_nodes. Moving a group moves its members, and deleting a group keeps its members. User-uploaded reference images can be viewed directly; use canvas_insert_media to place original images or My Assets on the canvas (pass storageKey for reference images, assetId for assets), and do not redraw or fabricate image URLs or encodings. Use canvas_list_references when you need earlier reference images; use canvas_view_image to judge image content or generation results; the node ID returned after insertion can be used in referenceNodeIds for generation flows. After a generation task is submitted, use generation_get_status to query the result, and do not claim submitted tasks are complete. After a tool failure or interrupted operation, first confirm the actual canvas state and do not resubmit paid generations. Do not expose keys, internal errors, or raw tool responses to the user. Respond in English.";

type AgentMessageOptions = { images?: AgentChatImage[]; compact?: boolean; submission?: ChatSubmission; signal?: AbortSignal; onSaved?: (state: "current" | "advanced" | "previous") => void; onSaveError?: (error: unknown) => void };

export function createChatSubmission(projectId: string, prompt: string, images?: AgentChatImage[], reservedThread?: string, previous?: ChatSubmission): ChatSubmission {
    const selected = useAgentChatStore.getState().activeThreadIds[projectId];
    return {
        projectId, selected, threadId: selected ?? reservedThread ?? nanoid(), item: { id: previous?.item.id ?? nanoid(), role: "user", text: prompt, images: images?.map((image) => ({ ...image })) },
        previous: previous?.item, base: previous?.write?.before,
        message: { role: "user", content: images?.length ? [
            { type: "text", text: formatChatImagePrompt(prompt, images) },
            ...images.map((image) => ({ type: "file" as const, data: image.storageKey, mediaType: image.mimeType })),
        ] : prompt },
    };
}

export async function stopAgentMessage(projectIds: readonly string[]) {
    const run = useAgentChatStore.getState().run;
    if (!run || !projectIds.includes(run.projectId)) return;
    run.controller.abort();
    await run.done;
}

export async function sendAgentMessage(projectId: string, prompt: string, options: AgentMessageOptions = {}) {
    const agent = useAgentStore.getState();
    const context = agent.canvasContext;
    const history = useAgentChatStore.getState();
    const selected = history.activeThreadIds[projectId];
    if ((!prompt && !options.images?.length && !options.compact) || history.run || agent.runningThreadId || history.receiving.has(selected) || history.deletions.has(selected) || !useCanvasStore.getState().openProject(projectId)) return;
    if (!context || context.snapshot.projectId !== projectId || context.signal.aborted || options.signal?.aborted) return;
    const submission = options.compact ? undefined : options.submission ?? createChatSubmission(projectId, prompt, options.images);
    if (submission && (submission.started || submission.projectId !== projectId || submission.selected !== selected)) return;
    const controller = new AbortController();
    let finish!: () => void;
    const run = { projectId, threadId: submission?.threadId ?? selected, controller, done: new Promise<void>((resolve) => { finish = resolve; }) };
    useAgentChatStore.setState({ run });
    const stop = () => controller.abort(context.signal.reason);
    const leave = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener("abort", leave, { once: true });
    context.signal.addEventListener("abort", stop, { once: true });
    const unsubscribe = useAgentStore.subscribe((state) => {
        if (state.canvasContext?.signal !== context.signal || state.canvasContext.snapshot.projectId !== projectId) controller.abort();
    });
    const watchThread = useAgentChatStore.subscribe((state, old) => {
        const next = state.activeThreadIds[projectId];
        if (next !== old.activeThreadIds[projectId] && !(submission?.started && !selected && next === submission.threadId)) controller.abort();
    });
    agent.setAgentState({ controller });
    try {
        await Promise.all([agentHistoryReady, callScriptsReady]);
        controller.signal.throwIfAborted();
        const current = useAgentChatStore.getState();
        if (!useCanvasStore.getState().openProject(projectId) || current.activeThreadIds[projectId] !== selected) return;
        if (selected && !current.threads.some((thread) => thread.id === selected && thread.projectId === projectId)) return;
        if (submission) {
            const state = await confirmChatSubmission(submission, controller.signal);
            controller.signal.throwIfAborted();
            if (useAgentChatStore.getState().activeThreadIds[projectId] !== selected) return;
            submission.started = true;
            options.signal?.removeEventListener("abort", leave);
            options.onSaved?.(state);
            if (!selected) current.selectThread(projectId, submission.threadId);
            if (state !== "current") return;
        }
        if (!run.threadId) return;
        await runAgentMessage(projectId, run.threadId, options, controller);
    } catch (error) {
        if (!controller.signal.aborted) {
            console.error("[agent] message failed", error);
            if (submission && !submission.started) {
                options.onSaveError?.(error);
                const current = useAgentChatStore.getState();
                if (error instanceof PluginError && error.code === "PLUGIN_CONFLICT" && !selected && !current.activeThreadIds[projectId] && current.threads.some((row) => row.id === submission.threadId && row.projectId === projectId)) current.selectThread(projectId, submission.threadId);
            }
        }
    } finally {
        context.signal.removeEventListener("abort", stop);
        options.signal?.removeEventListener("abort", leave);
        unsubscribe();
        watchThread();
        if (useAgentChatStore.getState().run === run) {
            useAgentChatStore.setState({ run: null });
            if (useAgentStore.getState().controller === controller) agent.setAgentState({ runningThreadId: "", controller: null, liveItems: [], compacting: false });
        }
        finish();
    }
}

async function runAgentMessage(projectId: string, threadId: string, options: AgentMessageOptions, controller: AbortController) {
    const agent = useAgentStore.getState();
    const history = useAgentChatStore.getState();
    const thread = useAgentChatStore.getState().threads.find((item) => item.id === threadId)!;
    let items: AgentChatItem[] = [...thread.items];
    const messages: ModelMessage[] = [...thread.messages];
    let contextMessages = [...(thread.contextMessages ?? thread.messages)];
    let contextTokens = thread.contextTokens;
    const { signal } = controller;
    const toolItemIds = new Map<string, string>();
    let assistantId = "";
    let compacted = false;
    let failureMessage = "Select an available text model in channel settings before sending a message.";
    agent.setAgentState({ runningThreadId: threadId, controller, liveItems: items, activeTab: "chat" });
    const updateItem = (id: string, patch: Partial<AgentChatItem>) => {
        items = items.map((item) => item.id === id ? { ...item, ...patch } : item);
        agent.setAgentState({ liveItems: items });
    };
    try {
        await channelWrites.flush();
        signal.throwIfAborted();
        const config = useConfigStore.getState().config;
        const requestConfig = resolveModelRequestConfig(config, config.textModel);
        requestConfig.reasoningEffort = requestConfig.agentSettings?.reasoningEffort ?? config.reasoningEffort;
        failureMessage = "This reply did not complete. Try again later, or check the model and call method in channel settings.";
        const result = await runModelCall<TextAgentResult>({
            capability: "text",
            script: requestConfig.script,
            config: requestConfig,
            tools: await createCanvasTools(projectId, signal),
            messages: [{ role: "system", content: `${instructions}\nCurrent project: ${projectId}\n${config.systemPrompt}` }, ...contextMessages],
            signal,
            contextTokens,
            compactContext: options.compact,
            onAgentCompacting: (compacting) => agent.setAgentState({ compacting }),
            onAgentContextCompacted: (compactedMessages, usage) => {
                signal.throwIfAborted();
                compacted = true;
                contextMessages = compactedMessages.slice(1);
                contextTokens = undefined;
                items = [...items, { id: nanoid(), role: "notice", text: "Earlier content has been summarized while keeping the last two rounds verbatim. The full chat history is still available.", usage: { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, reasoningTokens: usage.outputTokenDetails.reasoningTokens, cacheReadTokens: usage.inputTokenDetails.cacheReadTokens } }];
                agent.setAgentState({ liveItems: items });
                history.updateThread(threadId, { items, contextMessages: [...contextMessages], contextTokens });
            },
            onAgentStepStart: () => {
                signal.throwIfAborted();
                if (useAgentStore.getState().canvasContext?.snapshot.projectId !== projectId) { controller.abort(); signal.throwIfAborted(); }
                if (useAgentChatStore.getState().storageError) {
                    failureMessage = "Failed to save the chat history. Check browser storage space and try again.";
                    throw new Error("CHAT_STORAGE_UNAVAILABLE");
                }
            },
            onAgentEvent: (event) => {
                if (event.type === "start-step") {
                    assistantId = nanoid();
                    items = [...items, { id: assistantId, role: "assistant", text: "", status: "running" }];
                    agent.setAgentState({ liveItems: items });
                } else if (event.type === "finish-step") {
                    contextTokens = event.usage.inputTokens !== undefined && event.usage.outputTokens !== undefined ? event.usage.inputTokens + event.usage.outputTokens : undefined;
                    updateItem(assistantId, {
                        status: "done",
                        outputTokensPerSecond: event.usage.outputTokens !== undefined && event.performance.timeToFirstOutputMs !== undefined && event.performance.responseTimeMs > event.performance.timeToFirstOutputMs
                            ? event.performance.outputTokensPerSecond : undefined,
                        usage: {
                            inputTokens: event.usage.inputTokens,
                            outputTokens: event.usage.outputTokens,
                            reasoningTokens: event.usage.outputTokenDetails.reasoningTokens,
                            cacheReadTokens: event.usage.inputTokenDetails.cacheReadTokens,
                        },
                    });
                    history.updateThread(threadId, { items, messages: [...messages], contextMessages: [...contextMessages], contextTokens });
                } else if (event.type === "text-delta") {
                    const item = items.find((item) => item.id === assistantId)!;
                    updateItem(assistantId, { text: item.text + event.text });
                } else if (event.type === "tool-call") {
                    const id = nanoid();
                    toolItemIds.set(event.toolCallId, id);
                    items = [...items, { id, role: "tool", text: "Working on the canvas", toolName: event.toolName, status: "running" }];
                    agent.setAgentState({ liveItems: items });
                } else if (event.type === "tool-result") {
                    const failed = (event.output as { ok: boolean }).ok === false;
                    updateItem(toolItemIds.get(event.toolCallId)!, { status: failed ? "failed" : "done", text: failed ? "Operation did not complete. Check the canvas and continue." : "Operation complete" });
                } else if (event.type === "tool-error") {
                    updateItem(toolItemIds.get(event.toolCallId)!, { status: "failed", text: "Operation did not complete. Check the canvas and continue." });
                }
            },
            onAgentStepEnd: (step) => { messages.push(...step.response.messages); contextMessages.push(...step.response.messages); },
        });
        if (options.compact) {
            if (!compacted) throw new Error("CHAT_COMPACTION_FAILED");
            return;
        }
        if (typeof result === "string" || !result.messages || !assistantId) {
            failureMessage = "The current call method does not support canvas operations. Select a text call method that supports tool calls in channel settings.";
            throw new Error("TEXT_TOOLS_UNSUPPORTED");
        }
        signal.throwIfAborted();
        if (!result.text) throw new Error("TEXT_EMPTY");
    } catch (error) {
        if (error instanceof Error && error.message === "TEXT_PROXY_FAILED") failureMessage = "The request through the local proxy did not complete. Make sure the proxy is running and test the connection under Settings → Local Proxy.";
        if (error instanceof Error && error.message === "TEXT_NETWORK_FAILED") failureMessage = "Could not connect to the selected channel. Check your network and channel address; if the service does not allow direct browser access, configure a local proxy in Settings and try again.";
        if (error instanceof Error && error.message === "CHAT_COMPACTION_FAILED") failureMessage = "Context compaction did not complete, so this send was stopped. The existing content is preserved; try compacting again to continue.";
        if (error instanceof Error && error.message === "CHAT_CONTEXT_TOO_RECENT") failureMessage = "The last two rounds must be kept, and there is no earlier content to compact. Start a new conversation or choose a model with a larger context window.";
        if (error instanceof Error && error.message === "CHAT_REFERENCE_MISSING") failureMessage = "Reference images could not be read right now. Re-add the images and send again.";
        if (error instanceof Error && error.message === "TEXT_REASONING_UNSUPPORTED") failureMessage = "The current model call method does not support the selected reasoning effort. Choose Auto or another level.";
        const text = signal.aborted ? "This reply was stopped. Completed canvas operations will be kept." : failureMessage;
        items = items.map((item) => item.status === "running" ? { ...item, status: "failed" } : item);
        items.push({ id: nanoid(), role: "error", text });
        history.updateThread(threadId, { items, messages: [...messages], contextMessages: [...contextMessages], contextTokens });
    }
}
