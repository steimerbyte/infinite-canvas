import { useEffect, useRef, useState } from "react";
import { ArrowUp, ListTree, LoaderCircle, Maximize2, Sparkles, Square } from "lucide-react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { CanvasDialog } from "./canvas-dialog";

import { ModelPicker } from "@workbench/components/model-picker";
import { defaultConfig, resolveModelForCapability, useConfigStore, useEffectiveConfig, type AiConfig } from "@workbench/stores/use-config-store";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { computeMediaSize, inferMediaScale } from "@workbench/lib/media-size";
import { getNodeDefinition } from "@workbench/lib/canvas/node-registry";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { CanvasImageSettingsPopover } from "./canvas-image-settings-popover";
import { CanvasPromptLibrary } from "./canvas-prompt-library";
import { CanvasAudioSettingsPopover, type CanvasAudioSettingKey } from "./canvas-audio-settings-popover";
import { CanvasPromptChipInput } from "./canvas-prompt-chip-input";
import { CanvasVideoSettingsPopover } from "./canvas-video-settings-popover";
import { CanvasTextSettingsPopover } from "./canvas-text-settings-popover";
import { type CanvasGenerationMode, type CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { CanvasNodeContext, ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import { canvasApply, nodeGenerate, nodeStop } from "@infinite-canvas/plugin-sdk/builtin";
import { hostActions } from "@workbench/lib/canvas/host-actions";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { buildNodeMentionReferences } from "@workbench/lib/canvas/canvas-resource-references";
import { applyNodeConfigPatch } from "@workbench/lib/canvas/canvas-node-factory";
import { isNodeGenerationStopped } from "@workbench/lib/canvas/confirm-node-stop";
import { CanvasNodeReferenceBar } from "./canvas-node-reference-bar";
import { requestImageQuestion } from "@workbench/services/api/image";
import { promptAiMessages, promptAiResult, type PromptAiAction } from "@workbench/lib/canvas/prompt-ai";

export type CanvasNodeGenerationMode = CanvasGenerationMode;

type CanvasNodePromptPanelProps = {
    ctx: CanvasNodeContext;
    mode: CanvasNodeGenerationMode;
    onImageSettingsOpenChange?: (open: boolean) => void;
};

export function CanvasNodePromptPanel({ ctx, mode, onImageSettingsOpenChange }: CanvasNodePromptPanelProps) {
    const { node, isGenerating: isRunning } = ctx;
    const nodes = ctx.getNodes();
    const connectedNodes = ctx.getUpstream();
    const mentionReferences = buildNodeMentionReferences(node, nodes, ctx.getConnections(), ctx.scope);
    const globalConfig = useEffectiveConfig();
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const isAiConfigReady = useConfigStore((state) => state.isAiConfigReady);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const fixedRatio = mode === "image" ? getNodeDefinition(node.type)?.useBuiltinPanel?.imageAspectRatio : undefined;
    const nodeConfig = buildNodeConfig(globalConfig, node, mode);
    // Nodes with a fixed aspect ratio only keep the resolution selector; dimensions are derived from that ratio and one image is generated at a time.
    const config = fixedRatio ? { ...nodeConfig, size: computeMediaSize(inferMediaScale(nodeConfig.size) === "auto" ? "2k" : inferMediaScale(nodeConfig.size), fixedRatio), count: "1" } : nodeConfig;
    const hasTextContent = mode === "text" && Boolean(node.metadata?.content);
    const hasImageContent = mode === "image" && Boolean(node.metadata?.storageKey || node.metadata?.content);
    const canUseReferences = mentionReferences.some((reference) => reference.nodeId !== node.id && (mode === "audio" ? reference.kind === "text" : mode !== "text" || reference.kind === "text" || reference.kind === "image"));
    const storedPrompt = node.metadata?.composerContent ?? node.metadata?.prompt ?? "";
    const [prompt, setPrompt] = useState(storedPrompt);
    const promptRef = useRef(storedPrompt);
    const storedPromptRef = useRef(storedPrompt);
    const [expanded, setExpanded] = useState(false);
    const [aiAction, setAiAction] = useState<PromptAiAction | null>(null);
    const [aiText, setAiText] = useState("");
    const [editDialogOpen, setEditDialogOpen] = useState(false);
    const [editInstruction, setEditInstruction] = useState("");
    const editInstructionRef = useRef<HTMLTextAreaElement>(null);
    const aiController = useRef<AbortController | null>(null);
    const editBusy = aiAction === "edit";
    const report = (error: unknown) => { if (!ctx.scope.signal.aborted) void toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error); };
    const onConfigChange = (nodeId: string, patch: Partial<CanvasNodeData["metadata"]>, coalesceKey?: string) => {
        const current = ctx.getNode(nodeId);
        if (!current) return;
        const next = applyNodeConfigPatch(structuredClone(current) as CanvasNodeData, patch);
        const size = next.width !== current.width || next.height !== current.height ? { width: next.width, height: next.height, position: next.position } : undefined;
        void ctx.commands.execute(canvasApply, { ops: [{ type: "update_node", id: nodeId, metadata: patch, patch: size }], ...(coalesceKey === undefined ? {} : { coalesceKey }) }, { scope: ctx.scope }).catch(report);
    };
    const onStartReferenceSelection = (nodeId: string) => { void hostActions.nodeSelectReferences({ nodeId }, ctx.scope.signal).catch(report); };
    const onDisconnectReference = (fromNodeId: string, toNodeId: string) => {
        const ids = ctx.getConnections().filter((edge) => edge.fromNodeId === fromNodeId && edge.toNodeId === toNodeId).map((edge) => edge.id);
        void ctx.commands.execute(canvasApply, { ops: [{ type: "delete_connections", ids }] }, { scope: ctx.scope }).catch(report);
    };

    // Restore prompts only when switching nodes; preserve the current input after generation on the same node.
    useEffect(() => {
        aiController.current?.abort();
        aiController.current = null;
        setAiAction(null);
        setAiText("");
        setEditDialogOpen(false);
        setEditInstruction("");
        setPrompt(storedPrompt);
        promptRef.current = storedPrompt;
        storedPromptRef.current = storedPrompt;
        return () => {
            aiController.current?.abort();
            aiController.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [node.id]);

    useEffect(() => {
        if (!editDialogOpen || aiAction !== null) return;
        const focus = () => editInstructionRef.current?.focus({ preventScroll: true });
        focus();
        const frame = requestAnimationFrame(focus);
        return () => cancelAnimationFrame(frame);
    }, [editDialogOpen, aiAction]);

    // Follow external metadata changes (undo/redo, remote commits) without disturbing local input or its echo.
    useEffect(() => {
        if (storedPromptRef.current === storedPrompt) return;
        storedPromptRef.current = storedPrompt;
        if (storedPrompt === promptRef.current) return;
        promptRef.current = storedPrompt;
        setPrompt(storedPrompt);
    }, [storedPrompt]);

    const updatePrompt = (value: string) => {
        promptRef.current = value;
        setPrompt(value);
        onConfigChange(node.id, { composerContent: value }, `prompt:${node.id}`);
    };

    const runPromptAi = async (action: PromptAiAction, instruction = "") => {
        if (aiAction !== null) {
            aiController.current?.abort();
            if (action === "edit") {
                setEditDialogOpen(false);
                setEditInstruction("");
            }
            return;
        }
        const source = prompt.trim();
        const requestedChange = instruction.trim();
        if (!source || isRunning || (action === "edit" && !requestedChange)) return;
        const textConfig: AiConfig = { ...globalConfig, model: "", systemPrompt: "" };
        if (!isAiConfigReady(textConfig, textConfig.textModel)) {
            toast.error("Select a text model in Settings to use AI prompt actions.", workbenchMessageOptions.error);
            openConfigDialog(true);
            return;
        }
        const controller = new AbortController();
        aiController.current = controller;
        setAiAction(action);
        setAiText("");
        const signal = AbortSignal.any([ctx.scope.signal, controller.signal]);
        const labels = mentionReferences.filter((reference) => reference.active).map((reference) => reference.label);
        try {
            const output = await requestImageQuestion(textConfig, promptAiMessages(action, mode, source, labels, action === "edit" ? requestedChange : undefined), (delta) => {
                if (!signal.aborted) setAiText(delta);
            }, { signal });
            signal.throwIfAborted();
            const result = promptAiResult(output);
            if (result) updatePrompt(result);
            if (action === "edit") {
                setEditDialogOpen(false);
                setEditInstruction("");
            }
        } catch (error) {
            if (!controller.signal.aborted && !ctx.scope.signal.aborted) report(error);
        } finally {
            if (aiController.current === controller) {
                aiController.current = null;
                setAiAction(null);
                setAiText("");
            }
        }
    };

    const handlePromptAiAction = (action: PromptAiAction) => {
        if (aiAction !== null) {
            aiController.current?.abort();
            if (aiAction === "edit") {
                setEditDialogOpen(false);
                setEditInstruction("");
            }
            return;
        }
        if (action === "edit") {
            if (!prompt.trim() || isRunning) return;
            setEditInstruction("");
            setEditDialogOpen(true);
            return;
        }
        void runPromptAi(action);
    };

    const closeEditDialog = () => {
        if (editBusy) {
            aiController.current?.abort();
            aiController.current = null;
            setAiAction(null);
            setAiText("");
        }
        setEditDialogOpen(false);
        setEditInstruction("");
    };

    const submitEditInstruction = () => {
        if (editBusy || aiAction !== null || isRunning || !editInstruction.trim()) return;
        void runPromptAi("edit", editInstruction);
    };

    const submit = () => {
        const text = prompt;
        if ((!text && !canUseReferences) || isRunning) return;
        void ctx.commands.execute(nodeGenerate, { nodeId: node.id, mode, prompt: text }, { scope: ctx.scope }).catch((error) => {
            if (!isNodeGenerationStopped(error)) report(error);
        });
    };

    const openExpandedEditor = () => {
        setExpanded(true);
    };

    const promptPlaceholder = ({ "image": "Describe the image to generate", "video": "Describe the video to generate", "audio": "Describe the audio to generate", "text": "Enter the text you want to generate", "editImage": "Describe how you want to change this image", "editText": "Describe how you want to change this text" } as Record<string, string>)[mode === "image" && hasImageContent ? "editImage" : mode === "text" && hasTextContent ? "editText" : mode];

    return (
        <div
            data-canvas-no-zoom
            className="rounded-none border p-3"
            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            <CanvasNodeReferenceBar nodeId={node.id} scope={ctx.scope} nodes={nodes} connectedNodes={connectedNodes} onDisconnect={onDisconnectReference} onStartSelection={onStartReferenceSelection} />
            <div className="relative w-full rounded-none">
                <CanvasPromptChipInput
                    value={aiAction ? aiText : prompt}
                    references={mentionReferences}
                    onChange={(value) => { if (!aiAction) updatePrompt(value); }}
                    onSubmit={aiAction ? undefined : submit}
                    className="thin-scrollbar h-40 w-full cursor-text resize-none rounded-none px-3 py-2 text-sm leading-5 outline-none"
                    style={{ background: "transparent", color: theme.node.text }}
                    placeholder={promptPlaceholder}
                />
            </div>
            <PromptAiActions
                className="mt-1 flex items-center gap-1.5"
                prompt={prompt}
                aiAction={aiAction}
                isRunning={isRunning}
                theme={theme}
                onRun={handlePromptAiAction}
            />

            <div className="mt-2 flex min-w-0 items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                    <Tooltip><TooltipTrigger asChild>
                        <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 rounded-none" style={{ color: theme.node.text }} onClick={openExpandedEditor} aria-label="Expand editor"><Maximize2 className="size-3.5" /></Button>
                    </TooltipTrigger><TooltipContent>Expand editor</TooltipContent></Tooltip>
                    <CanvasPromptLibrary onSelect={updatePrompt} />
                    {mode === "image" ? (
                        <>
                            <ModelPicker config={config} value={config.model} onChange={(model) => onConfigChange(node.id, { model })} capability="image" onMissingConfig={() => openConfigDialog(true)} className="max-w-[190px]" />
                            <CanvasImageSettingsPopover
                                config={config}
                                fixedRatio={fixedRatio}
                                placement="topLeft"
                                buttonClassName="!h-10 !max-w-[170px] !justify-start !rounded-none !px-3"
                                onConfigChange={(key, value) => onConfigChange(node.id, key === "count" ? { count: Number(value) || 1 } : { [key]: value })}
                                onMissingConfig={() => openConfigDialog(true)}
                                onOpenChange={onImageSettingsOpenChange}
                            />
                        </>
                    ) : mode === "video" ? (
                        <>
                            <ModelPicker config={config} value={config.model} onChange={(model) => onConfigChange(node.id, { model })} capability="video" onMissingConfig={() => openConfigDialog(true)} className="max-w-[190px]" />
                            <CanvasVideoSettingsPopover config={config} buttonClassName="!h-10 !max-w-[220px] !justify-start !rounded-none !px-3" onConfigChange={(key, value) => onConfigChange(node.id, videoConfigPatch(key, value))} />
                        </>
                    ) : mode === "audio" ? (
                        <>
                            <ModelPicker config={config} value={config.model} onChange={(model) => onConfigChange(node.id, { model })} capability="audio" onMissingConfig={() => openConfigDialog(true)} className="max-w-[190px]" />
                            <CanvasAudioSettingsPopover config={config} buttonClassName="!h-10 !max-w-[170px] !justify-start !rounded-none !px-3" onConfigChange={(key, value) => onConfigChange(node.id, audioConfigPatch(key, value))} />
                        </>
                    ) : (
                        <>
                            <ModelPicker config={config} value={config.model} onChange={(model) => onConfigChange(node.id, { model })} capability="text" onMissingConfig={() => openConfigDialog(true)} className="max-w-[190px]" />
                            <CanvasTextSettingsPopover config={config} count={node.metadata?.textCount || 1} onConfigChange={(_, value) => onConfigChange(node.id, { reasoningEffort: value })} onCountChange={(textCount) => onConfigChange(node.id, { textCount })} />
                        </>
                    )}
                </div>
                <Button
                    type="button" variant={isRunning ? "destructive" : "default"}
                    className="h-10 min-w-16 shrink-0 rounded-none px-3"
                    disabled={!isRunning && !prompt && !canUseReferences}
                    onClick={() => (isRunning ? void ctx.commands.execute(nodeStop, { nodeId: node.id, confirm: true }, { scope: ctx.scope }).catch(report) : submit())}
                    aria-label={(isRunning ? "Stop generating" : "Generate")}
                >
                    <span className="flex items-center gap-1.5">
                        {isRunning ? (
                            <>
                                <Square className="size-3.5 fill-current" />
                                <span className="text-xs font-medium">Stop</span>
                            </>
                        ) : (
                            <ArrowUp className="size-4" />
                        )}
                    </span>
                </Button>
            </div>
            <CanvasDialog title="Edit Prompt" open={expanded} width={760} onClose={() => setExpanded(false)}>
                <div data-canvas-no-zoom className="pt-2" onWheelCapture={(event) => event.stopPropagation()}>
                    <CanvasNodeReferenceBar nodeId={node.id} scope={ctx.scope} nodes={nodes} connectedNodes={connectedNodes} onDisconnect={onDisconnectReference} onStartSelection={(nodeId) => { setExpanded(false); onStartReferenceSelection?.(nodeId); }} />
                    <div className="relative w-full rounded-none">
                        <CanvasPromptChipInput
                            value={aiAction ? aiText : prompt}
                            references={mentionReferences}
                            onChange={(value) => { if (!aiAction) updatePrompt(value); }}
                            className="thin-scrollbar h-[52dvh] min-h-80 w-full cursor-text overflow-y-auto rounded-none border p-4 text-sm leading-5 outline-none"
                            style={{ background: "transparent", borderColor: theme.toolbar.border, color: theme.node.text }}
                            placeholder={promptPlaceholder}
                        />
                    </div>
                    <PromptAiActions
                        className="mt-2 flex items-center gap-1.5"
                        prompt={prompt}
                        aiAction={aiAction}
                        isRunning={isRunning}
                        theme={theme}
                        onRun={handlePromptAiAction}
                    />
                </div>
            </CanvasDialog>
            <CanvasDialog title="Edit prompt with AI" open={editDialogOpen} width={520} onClose={closeEditDialog}>
                <div data-canvas-no-zoom className="space-y-3 pt-1" onWheelCapture={(event) => event.stopPropagation()}>
                    <p className="text-sm leading-5 text-muted-foreground">Describe how the AI should change this prompt. The rewritten prompt replaces the current one.</p>
                    <Textarea
                        ref={editInstructionRef}
                        aria-label="Describe how to change this prompt"
                        rows={4}
                        value={editInstruction}
                        disabled={editBusy}
                        placeholder="Describe how to change this prompt…"
                        className="thin-scrollbar min-h-24 resize-y [field-sizing:fixed]"
                        onChange={(event) => setEditInstruction(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                                event.preventDefault();
                                submitEditInstruction();
                            }
                        }}
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <span role="status" aria-live="polite" className="mr-auto text-xs text-muted-foreground">
                            {editBusy ? (
                                <span className="inline-flex items-center gap-1.5">
                                    <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
                                    Rewriting…
                                </span>
                            ) : null}
                        </span>
                        <Button type="button" variant="outline" className="h-8" data-cancel onClick={closeEditDialog}>Cancel</Button>
                        <Button type="button" className="h-8" disabled={editBusy || aiAction !== null || isRunning || !editInstruction.trim()} aria-busy={editBusy} onClick={submitEditInstruction}>
                            {editBusy ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <Sparkles aria-hidden="true" className="size-4" />}
                            {editBusy ? "Rewriting…" : "Apply"}
                        </Button>
                    </div>
                </div>
            </CanvasDialog>
        </div>
    );
}

type PromptAiActionsProps = {
    className?: string;
    prompt: string;
    aiAction: PromptAiAction | null;
    isRunning: boolean;
    theme: (typeof canvasThemes)[keyof typeof canvasThemes];
    onRun: (action: PromptAiAction) => void;
};

function PromptAiActions({ className, prompt, aiAction, isRunning, theme, onRun }: PromptAiActionsProps) {
    const items: Array<{ action: PromptAiAction; label: string; busyLabel: string; icon: typeof Sparkles; idleTitle: string; busyTitle: string }> = [
        {
            action: "edit",
            label: "Edit with AI",
            busyLabel: "Editing...",
            icon: Sparkles,
            idleTitle: "Edit with AI — describe how the configured text model should change this prompt",
            busyTitle: "Editing... Click to stop",
        },
        {
            action: "structurize",
            label: "Structurize",
            busyLabel: "Structuring...",
            icon: ListTree,
            idleTitle: "Structurize — turn this prompt into a structured prompt with labeled sections",
            busyTitle: "Structuring... Click to stop",
        },
    ];
    return (
        <div className={className}>
            {items.map(({ action, label, busyLabel, icon: Icon, idleTitle, busyTitle }) => {
                const isActive = aiAction === action;
                const disabled = aiAction !== null ? !isActive : !prompt.trim() || isRunning;
                const title = isActive ? busyTitle : idleTitle;
                return (
                    <Button
                        key={action}
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="fd-focus-visible h-7 gap-1.5 rounded-none border px-2.5 text-[11px] font-medium transition-colors duration-200 ease-[var(--ease-terminal)] motion-reduce:transition-none"
                        style={{ color: theme.node.text, borderColor: theme.toolbar.border, background: isActive ? theme.toolbar.activeBg : undefined }}
                        disabled={disabled}
                        title={title}
                        aria-label={title}
                        onClick={() => onRun(action)}
                    >
                        {isActive ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Icon className="size-3.5" />}
                        {isActive ? busyLabel : label}
                    </Button>
                );
            })}
        </div>
    );
}

function buildNodeConfig(globalConfig: AiConfig, node: ReadonlyCanvasNode, mode: CanvasNodeGenerationMode): AiConfig {
    return {
        ...globalConfig,
        model: resolveModelForCapability(globalConfig, node.metadata?.model, mode),
        reasoningEffort: node.metadata?.reasoningEffort || globalConfig.reasoningEffort || defaultConfig.reasoningEffort,
        quality: node.metadata?.quality || globalConfig.quality || defaultConfig.quality,
        size: node.metadata?.size || (mode === "video" ? globalConfig.videoSize : globalConfig.size) || defaultConfig.size,
        videoSize: node.metadata?.size || globalConfig.videoSize || defaultConfig.videoSize,
        background: node.metadata?.background ?? globalConfig.background ?? defaultConfig.background,
        videoSeconds: node.metadata?.seconds || globalConfig.videoSeconds || defaultConfig.videoSeconds,
        vquality: node.metadata?.vquality || globalConfig.vquality || defaultConfig.vquality,
        videoGenerateAudio: node.metadata?.generateAudio || globalConfig.videoGenerateAudio || defaultConfig.videoGenerateAudio,
        videoWatermark: node.metadata?.watermark || globalConfig.videoWatermark || defaultConfig.videoWatermark,
        videoMode: node.metadata?.videoMode || globalConfig.videoMode || defaultConfig.videoMode,
        audioVoice: node.metadata?.audioVoice || globalConfig.audioVoice || defaultConfig.audioVoice,
        audioFormat: node.metadata?.audioFormat || globalConfig.audioFormat || defaultConfig.audioFormat,
        audioSpeed: node.metadata?.audioSpeed || globalConfig.audioSpeed || defaultConfig.audioSpeed,
        audioInstructions: node.metadata?.audioInstructions || globalConfig.audioInstructions || defaultConfig.audioInstructions,
        count: String(node.metadata?.count || (mode === "image" ? globalConfig.canvasImageCount || globalConfig.count : globalConfig.count) || defaultConfig.count),
    };
}

function videoConfigPatch(key: keyof AiConfig, value: string) {
    if (key === "videoSize") return { size: value };
    if (key === "videoSeconds") return { seconds: value };
    if (key === "videoGenerateAudio") return { generateAudio: value };
    if (key === "videoWatermark") return { watermark: value };
    if (key === "videoMode") return { videoMode: value };
    return { [key]: value };
}

function audioConfigPatch(key: CanvasAudioSettingKey, value: string) {
    if (key === "audioVoice") return { audioVoice: value };
    if (key === "audioFormat") return { audioFormat: value };
    if (key === "audioSpeed") return { audioSpeed: value };
    return { audioInstructions: value };
}
