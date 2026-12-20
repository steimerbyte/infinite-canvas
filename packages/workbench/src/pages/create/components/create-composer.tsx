import { AlertCircle, BookOpen, FolderPlus, LoaderCircle, Plus, Send, Settings2, SlidersHorizontal, Square, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@infinite-canvas/plugin-sdk/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { AudioSettingsPanel } from "@workbench/components/audio-settings-panel";
import { CreateAgentSettings } from "./create-agent-settings";
import { ImageSettingsPanel, imageSizeLabel } from "@workbench/components/image-settings-panel";
import { ImageThumbnail } from "@workbench/components/image-thumbnail";
import { ModelPicker } from "@workbench/components/model-picker";
import { VideoSettingsPanel, videoResolutionLabel, videoSecondsLabel, videoSizeLabel } from "@workbench/components/video-settings-panel";
import { audioFormatLabel, audioSpeedLabel, audioVoiceLabel } from "@workbench/lib/audio-generation";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { selectableModelsByCapability, type AiConfig } from "@workbench/stores/use-config-store";
import type { ReferenceImage } from "@workbench/types/image";
import type { CreateMode } from "@workbench/services/create/logs";
import { CreationPromptEditor } from "./create-prompt-editor";

const createTypes = [["agent", "Agent mode", "Agent"], ["image", "Image creation", "Image"], ["video", "Video creation", "Video"], ["audio", "Audio creation", "Audio"]] as const;

type UpdateAiConfig = <K extends Exclude<keyof AiConfig, "channels">>(key: K, value: AiConfig[K]) => unknown;

export function CreateComposer({ type, onTypeChange, prompt, onPromptChange, references, running, config, updateConfig, onGenerate, onAddFiles, onRemoveReference, onPreviewReference, onOpenPrompts, onOpenAssets, openConfigDialog, onStop, inline = false }: {
    type: CreateMode;
    onTypeChange: (type: CreateMode) => void;
    prompt: string;
    onPromptChange: (prompt: string) => void;
    references: ReferenceImage[];
    running: boolean;
    config: AiConfig;
    updateConfig: UpdateAiConfig;
    onGenerate: () => void;
    onAddFiles: (files: File[]) => void;
    onRemoveReference: (id: string) => void;
    onPreviewReference: (reference: ReferenceImage, references?: ReferenceImage[]) => void;
    onOpenPrompts: () => void;
    onOpenAssets: () => void;
    openConfigDialog: (shouldPromptContinue?: boolean) => void;
    onStop?: () => void;
    inline?: boolean;
}) {
    const fileInput = useRef<HTMLInputElement>(null);
    // The composer moves between the blank page and the bottom; scope the sliding indicator per instance to avoid flying across positions.
    const typeIndicatorId = useId();
    const reducedMotion = useReducedMotion();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const disabled = !prompt || running;
    const summary = type === "agent" ? "" : type === "image"
        ? `${imageSizeLabel(config.size).replace(/^(\d+)k/i, "$1K")} · ${Math.max(1, Math.min(10, Number(config.count) || 1))} images`
        : type === "video"
            ? `${videoResolutionLabel(config.vquality)} · ${videoSizeLabel(config.videoSize)} · ${videoSecondsLabel(config.videoSeconds)}`
            : `${audioVoiceLabel(config.audioVoice)} · ${audioFormatLabel(config.audioFormat)} · ${audioSpeedLabel(config.audioSpeed)}`;
    const modelKey = type === "agent" ? "textModel" : type === "image" ? "imageModel" : type === "video" ? "videoModel" : "audioModel";
    const capability = type === "agent" ? "text" : type;
    const needsConfig = config.channelMode === "local" && selectableModelsByCapability(config, capability).length === 0;
    return (
        <div className={inline ? "relative w-full" : "pointer-events-none absolute inset-x-0 bottom-0 px-3 pb-3 pt-12 sm:px-6 sm:pb-5"}>
            <div className="fd-plate pointer-events-auto mx-auto max-w-[1000px] rounded-none bg-surface px-3 pb-3 pt-3 sm:px-4">
                <div
                    className="flex min-h-[84px] items-center gap-3 overflow-x-auto px-1 py-2"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                        event.preventDefault();
                        onAddFiles(Array.from(event.dataTransfer.files));
                    }}
                >
                    <button
                        type="button"
                        className="grid h-[72px] w-14 shrink-0 place-items-center rounded-none border border-dashed border-border bg-well text-muted-foreground transition-colors duration-200 ease-[var(--ease-default)] hover:border-border-strong hover:bg-(--fd-hover) hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                        onClick={() => fileInput.current?.click()}
                    >
                        <Plus className="size-5" />
                        <span className="sr-only">Add reference image</span>
                    </button>
                    <TooltipProvider delayDuration={120}>
                        {references.map((item, index) => (
                            <Tooltip key={item.id}>
                                <TooltipTrigger asChild>
                                    <div className="group relative h-[72px] w-14 shrink-0 overflow-hidden rounded-none border border-border bg-well">
                                        <button type="button" className="block size-full cursor-zoom-in" aria-label={`View ${item.name}`} onClick={() => onPreviewReference(item, references)}>
                                            {item.storageKey
                                                ? <ImageThumbnail storageKey={item.storageKey} alt={item.name} className="size-full" />
                                                : item.url || item.dataUrl ? <img src={item.url || item.dataUrl} alt={item.name} className="size-full object-cover" /> : null}
                                        </button>
                                        <button type="button" aria-label="Remove reference image" className="absolute right-1 top-1 grid size-5 place-items-center rounded-none border border-border bg-surface text-foreground opacity-0 transition-opacity duration-200 ease-[var(--ease-terminal)] group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" onClick={() => onRemoveReference(item.id)}>
                                            <X className="size-3" />
                                            <span className="sr-only">Remove reference image</span>
                                        </button>
                                    </div>
                                </TooltipTrigger>
                                <TooltipContent side="top" sideOffset={8} className="border-0 bg-transparent p-0 text-inherit [box-shadow:none] [&>svg]:hidden">
                                    <div className="overflow-hidden rounded-none border border-border bg-popover text-popover-foreground">
                                        {item.storageKey
                                            ? <ImageThumbnail storageKey={item.storageKey} alt={item.name} className="size-32" />
                                            : item.url || item.dataUrl ? <img src={item.url || item.dataUrl} alt={item.name} className="size-32 object-cover" /> : null}
                                        <div className="max-w-32 truncate border-t px-2 py-1 text-[11px]">Image {index + 1} · {item.name}</div>
                                    </div>
                                </TooltipContent>
                            </Tooltip>
                        ))}
                    </TooltipProvider>
                </div>
                <CreationPromptEditor
                    value={prompt}
                    references={references}
                    placeholder={type === "agent" ? "Describe the task you want done; the Agent will show a generation card first and generate after you confirm…" : type === "image" ? "Describe the subject, style, composition, lighting, and purpose of the image, type @ to reference reference images…" : type === "video" ? "Describe the camera movement, subject action, scene mood, and visual style, type @ to reference reference images…" : "Describe the sound content, tone, and purpose, e.g. a warm natural Chinese voiceover…"}
                    onChange={onPromptChange}
                    onSubmit={onGenerate}
                />
                {needsConfig ? (
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-none border border-warning-border bg-warning-soft px-3 py-2 text-sm text-foreground">
                        <AlertCircle aria-hidden className="size-4 shrink-0 text-warning" />
                        <p className="min-w-0 flex-1 basis-48">No model configured yet. Add a channel in Settings to start generating.</p>
                        <Button type="button" variant="outline" size="xs" onClick={() => openConfigDialog(false)}>
                            <Settings2 aria-hidden className="size-3.5" />
                            Open Settings
                        </Button>
                    </div>
                ) : null}
                <div className="mt-1.5 flex items-center gap-1.5 sm:flex-wrap sm:gap-2">
                    <Select value={type} onValueChange={(value) => onTypeChange(value as CreateMode)}>
                        <SelectTrigger size="sm" aria-label="Creation type" className="h-8 shrink-0 sm:hidden"><SelectValue /></SelectTrigger>
                        <SelectContent>{createTypes.map(([value, , short]) => <SelectItem key={value} value={value}>{short}</SelectItem>)}</SelectContent>
                    </Select>
                    <div className="relative hidden shrink-0 items-center rounded-none border border-border bg-well p-0.5 sm:flex" role="tablist" aria-label="Creation type">
                        {createTypes.map(([value, label]) => (
                            <button
                                key={value}
                                type="button"
                                role="tab"
                                aria-selected={type === value}
                                className={cn(
                                    "relative h-7 rounded-none px-3 text-sm transition-colors duration-200 ease-[var(--ease-default)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                                    type === value ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                                )}
                                onClick={() => onTypeChange(value)}
                            >
                                {type === value ? <motion.span layoutId={typeIndicatorId} className="absolute inset-0 rounded-none border border-border-strong bg-surface" transition={reducedMotion ? { duration: 0 } : { duration: 0.3, ease: [0.16, 1, 0.3, 1] }} /> : null}
                                <span className="relative">{label}</span>
                            </button>
                        ))}
                    </div>
                    <ModelPicker
                        config={config}
                        value={type === "agent" ? config.textModel : config[modelKey] || config.model}
                        capability={capability}
                        onChange={(model) => updateConfig(modelKey, model)}
                        className="min-w-0 flex-1 sm:max-w-[220px] sm:min-w-[9rem] sm:flex-none"
                        onMissingConfig={() => openConfigDialog(false)}
                    />
                    {type === "agent" ? <CreateAgentSettings /> : <Popover>
                        <PopoverTrigger asChild>
                            <Button type="button" variant="outline" aria-label="Generation settings" className="h-8 shrink-0 px-2.5 font-normal sm:px-3">
                                <SlidersHorizontal data-icon="inline-start" />
                                <span className="fd-nums hidden truncate sm:inline">{summary}</span>
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent align="start" side="top" collisionPadding={12} onOpenAutoFocus={(event) => event.preventDefault()}
                            className={cn("thin-scrollbar overflow-y-auto overscroll-contain p-4", type === "image" ? "max-h-[min(680px,var(--radix-popover-content-available-height,70dvh))] w-[min(520px,calc(100vw-24px))]" : "max-h-[min(560px,var(--radix-popover-content-available-height,70dvh))] w-[min(340px,calc(100vw-24px))]")}>
                            {type === "image"
                                ? <ImageSettingsPanel config={config} onConfigChange={(key, value) => updateConfig(key, value)} theme={theme} showTitle={false} className="w-full space-y-4" />
                                : type === "video"
                                    ? <VideoSettingsPanel config={config} onConfigChange={(key, value) => updateConfig(key, value)} theme={theme} showTitle={false} className="w-full space-y-4" />
                                    : <AudioSettingsPanel config={config} onConfigChange={(key, value) => updateConfig(key, value)} theme={theme} showTitle={false} className="w-full space-y-4" />}
                        </PopoverContent>
                    </Popover>}
                    <TooltipProvider>
                        <ComposerTool label="Prompt library" icon={<BookOpen className="size-4" />} onClick={onOpenPrompts} />
                        <ComposerTool label="My assets" icon={<FolderPlus className="size-4" />} onClick={onOpenAssets} />
                    </TooltipProvider>
                    <Button type="button" size="icon" className="ml-auto shrink-0" disabled={running ? !onStop : disabled} aria-busy={running} onClick={running && onStop ? onStop : onGenerate}>
                        {running && onStop ? <Square className="size-4 fill-current" /> : running ? <LoaderCircle className="motion-reduce:animate-none animate-spin" /> : <Send />}
                        <span className="sr-only">{running && onStop ? "Stop" : "Generate"}</span>
                    </Button>
                </div>
            </div>
            <input
                ref={fileInput}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(event) => {
                    if (event.target.files) onAddFiles(Array.from(event.target.files));
                    event.target.value = "";
                }}
            />
        </div>
    );
}

function ComposerTool({ label, icon, onClick }: { label: string; icon: ReactNode; onClick: () => void }) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>{icon}</Button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}
