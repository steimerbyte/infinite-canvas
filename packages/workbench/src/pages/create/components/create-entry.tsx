import { Download, FolderPlus, ImagePlus, LoaderCircle, RotateCcw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import type { StoredOutputAudio, StoredOutputImage, StoredOutputVideo } from "@infinite-canvas/shared/sync-records";
import { ImageThumbnail } from "@workbench/components/image-thumbnail";
import { MediaPlayer } from "@workbench/components/media-player";
import { audioFormatLabel, audioSpeedLabel, audioVoiceLabel } from "@workbench/lib/audio-generation";
import { formatBytes, formatDuration } from "@workbench/lib/image-utils";
import { hasUnverifiedVideoTask } from "@workbench/services/generation-records";
import { imageQualityLabel, imageSizeLabel } from "@workbench/components/image-settings-panel";
import { videoResolutionLabel, videoSecondsLabel, videoSizeLabel } from "@workbench/components/video-settings-panel";
import { Shimmer } from "@workbench/components/ai-elements/shimmer";
import { modelOptionName } from "@workbench/stores/use-config-store";
import type { ReferenceImage } from "@workbench/types/image";
import type { AudioLog, CreateLog, ImageLog, VideoLog } from "@workbench/services/create/logs";

export type CreateEntryActions = {
    signal: AbortSignal;
    onPreviewImage: (image: StoredOutputImage, images?: StoredOutputImage[]) => void;
    onPreviewReference: (reference: ReferenceImage, references?: ReferenceImage[]) => void;
    onAddReference: (image: StoredOutputImage) => Promise<void>;
    onSaveImage: (log: ImageLog, image: StoredOutputImage) => Promise<void>;
    onDownloadImage: (image: StoredOutputImage) => Promise<void>;
    onSaveVideo: (log: VideoLog, video: StoredOutputVideo) => Promise<void>;
    onDownloadVideo: (video: StoredOutputVideo) => Promise<void>;
    onDownloadAudio: (audio: StoredOutputAudio) => Promise<void>;
    onReuse: (log: CreateLog) => void;
    onRegenerate: (log: CreateLog) => void;
    onWaitVideo: (log: VideoLog) => void;
};

export function CreateEntry({ log, actions, hidePrompt = false }: { log: CreateLog; actions: CreateEntryActions; hidePrompt?: boolean }) {
    return (
        <article>
            {hidePrompt ? null : <div className="mb-1 flex justify-end">
                <div className="max-w-[72%]">
                    {log.references.length ? (
                        <div className="mb-2 ml-auto flex max-w-[360px] flex-wrap justify-end gap-2">
                            {log.references.map((reference) => (
                                <button key={reference.id} type="button" className="size-20 cursor-zoom-in overflow-hidden rounded-none border border-border bg-well transition-opacity duration-200 ease-[var(--ease-terminal)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2" aria-label={`View reference image ${reference.name}`} onClick={() => actions.onPreviewReference(reference, log.references)}>
                                    {reference.storageKey ? <ImageThumbnail storageKey={reference.storageKey} alt={reference.name} className="size-full" /> : reference.url || reference.dataUrl ? <img src={reference.url || reference.dataUrl} alt={reference.name} className="size-full object-cover" /> : null}
                                </button>
                            ))}
                        </div>
                    ) : null}
                    <p className="whitespace-pre-wrap px-1 text-right text-[15px] leading-7 text-foreground">{log.prompt}</p>
                </div>
            </div>}
            <div className={cn("mb-3 flex min-w-0 items-center gap-2 overflow-hidden", hidePrompt ? "justify-start" : "justify-end")}>
                <time className="fd-micro fd-nums shrink-0 whitespace-nowrap text-label">{new Date(log.createdAt).toLocaleString("en-US", { hour12: false })}</time>
                <div className="fd-micro flex min-w-0 items-center gap-x-2 overflow-hidden whitespace-nowrap text-label">
                    {entrySummary(log).map((value) => <span key={value} className="truncate">{value}</span>)}
                </div>
                <Button variant="ghost" size="xs" className="shrink-0" onClick={() => actions.onReuse(log)}><RotateCcw data-icon="inline-start" />Reuse prompt</Button>
            </div>
            <CreateEntryResults log={log} actions={actions} />
        </article>
    );
}

export function CreateEntryResults({ log, actions }: { log: CreateLog; actions: CreateEntryActions }) {
    return log.kind === "image" ? <ImageResults log={log} actions={actions} /> : log.kind === "video" ? <VideoResults log={log} actions={actions} /> : <AudioResults log={log} actions={actions} />;
}

function ImageResults({ log, actions }: { log: ImageLog; actions: CreateEntryActions }) {
    const count = log.slots.length;
    return (
        <>
            <div className="@container">
                <div className={cn(
                    "grid gap-2",
                    count >= 4 ? "max-w-[920px] grid-cols-2 @3xl:grid-cols-3 @4xl:grid-cols-4"
                        : count === 3 ? "max-w-[680px] grid-cols-2 @2xl:grid-cols-3"
                            : count === 2 ? "max-w-[440px] grid-cols-2"
                                : "max-w-[220px]",
                )}>
                    {log.slots.map((slot, index) => {
                        const image = log.images.find((item) => item.id === slot.id);
                        if (image) return <ImageResult key={slot.id} log={log} image={image} index={index} actions={actions} />;
                        if (slot.error) return <ResultMessage key={slot.id} tone="error" text={slot.error} />;
                        if (log.status === "interrupted") return <ResultMessage key={slot.id} tone="error" text="The page was reopened, so this image's result cannot be confirmed." />;
                        return <PendingResult key={slot.id} kind="image" />;
                    })}
                </div>
            </div>
            {log.slots.some((slot) => slot.error) || log.status === "failed" || log.status === "interrupted" ? <div className="mt-2"><Button variant="ghost" size="xs" onClick={() => actions.onRegenerate(log)}>Regenerate</Button></div> : null}
        </>
    );
}

function ImageResult({ log, image, index, actions }: { log: ImageLog; image: StoredOutputImage; index: number; actions: CreateEntryActions }) {
    const [saving, setSaving] = useState(false);
    const [referencing, setReferencing] = useState(false);
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <button type="button" className="relative block aspect-square w-full cursor-zoom-in overflow-hidden rounded-none border border-border bg-well transition-colors duration-200 ease-[var(--ease-default)] hover:border-border-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2" aria-label={`View generation result ${index + 1}`} onClick={() => actions.onPreviewImage(image, log.images)}>
                {image.storageKey ? <ImageThumbnail storageKey={image.storageKey} alt={`Generation result ${index + 1}`} className="size-full" /> : <img src={image.dataUrl} alt={`Generation result ${index + 1}`} className="size-full object-cover" />}
            </button>
            <p className="fd-micro fd-nums truncate px-1 text-label">
                {image.width && image.height ? `${image.width} × ${image.height}` : "— × —"} · {formatBytes(image.bytes)} · {formatDuration(image.durationMs)}
            </p>
            <div className="flex gap-1">
                <ResultButton label="Add to assets" busy={saving} icon={<FolderPlus className="size-3.5" />} onClick={async () => {
                    setSaving(true);
                    try { await actions.onSaveImage(log, image); } finally { setSaving(false); }
                }} />
                <ResultButton label="Add as reference" busy={referencing} icon={<ImagePlus className="size-3.5" />} onClick={async () => {
                    setReferencing(true);
                    try { await actions.onAddReference(image); } finally { setReferencing(false); }
                }} />
                <ResultButton label="Download" icon={<Download className="size-3.5" />} onClick={() => void actions.onDownloadImage(image)} />
            </div>
        </div>
    );
}

function VideoResults({ log, actions }: { log: VideoLog; actions: CreateEntryActions }) {
    if (log.video) return <VideoResult log={log} video={log.video} actions={actions} />;
    if (hasUnverifiedVideoTask(log)) return <div className="max-w-[480px] rounded-none border border-border bg-surface p-4 text-sm text-muted-foreground">Cannot verify the original connection for this video task. Check the task result in the channel used when it was submitted.</div>;
    if (log.status === "pending" && !log.error) return <div className="max-w-[480px]"><PendingResult kind="video" /></div>;
    if (log.status === "pending") return <div className="max-w-[480px]"><div className="grid aspect-video place-items-center rounded-none border border-dashed border-border bg-well p-5 text-center text-sm text-muted-foreground">{log.error || "Waiting for result"}<Button className="mt-3" variant="outline" size="xs" onClick={() => actions.onWaitVideo(log)}>Check original task</Button></div></div>;
    return (
        <div className="max-w-[480px]">
            <ResultMessage tone="error" text={log.status === "interrupted" ? "The page was reopened, so this generation's result cannot be confirmed." : log.error || "Generation failed"} />
            <div className="mt-2 flex gap-1">
                <Button variant="ghost" size="xs" onClick={() => actions.onRegenerate(log)}>Regenerate</Button>
            </div>
        </div>
    );
}

function VideoResult({ log, video, actions }: { log: VideoLog; video: StoredOutputVideo; actions: CreateEntryActions }) {
    const [saving, setSaving] = useState(false);
    return (
        <div className="max-w-[480px] overflow-hidden rounded-none border border-border bg-surface">
            <MediaPlayer source={{ kind: "video", storageKey: video.storageKey, url: video.url, signal: actions.signal }} className="aspect-video w-full bg-well object-contain" />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2.5">
                <p className="fd-micro fd-nums min-w-0 truncate text-label">{`${video.width} × ${video.height} · ${formatBytes(video.bytes)} · ${formatDuration(video.durationMs)}`}</p>
                <div className="flex shrink-0 gap-1">
                    <ResultButton label="Add to assets" busy={saving} icon={<FolderPlus className="size-3.5" />} onClick={async () => {
                        setSaving(true);
                        try { await actions.onSaveVideo(log, video); } finally { setSaving(false); }
                    }} />
                    <ResultButton label="Download" icon={<Download className="size-3.5" />} onClick={() => void actions.onDownloadVideo(video)} />
                </div>
            </div>
        </div>
    );
}

function AudioResults({ log, actions }: { log: AudioLog; actions: CreateEntryActions }) {
    if (log.audio) return <AudioResult log={log} audio={log.audio} actions={actions} />;
    if (log.status === "pending" && !log.error) return <div className="max-w-[480px]"><PendingResult kind="audio" /></div>;
    return (
        <div className="max-w-[480px]">
            <ResultMessage tone="error" text={log.status === "interrupted" ? "The page was reopened, so this audio result cannot be confirmed." : log.error || "Generation failed"} />
            <div className="mt-2 flex gap-1">
                <Button variant="ghost" size="xs" onClick={() => actions.onRegenerate(log)}>Regenerate</Button>
            </div>
        </div>
    );
}

function AudioResult({ log, audio, actions }: { log: AudioLog; audio: StoredOutputAudio; actions: CreateEntryActions }) {
    return (
        <div className="max-w-[480px] overflow-hidden rounded-none border border-border bg-surface">
            <div className="p-3">
                <MediaPlayer source={{ kind: "audio", storageKey: audio.storageKey, url: audio.url, signal: actions.signal }} className="w-full" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2.5">
                <p className="fd-micro fd-nums min-w-0 truncate text-label">{`${formatBytes(audio.bytes)} · ${audioFormatLabel(log.config.audioFormat)} · ${audioVoiceLabel(log.config.audioVoice)}`}</p>
                <div className="flex shrink-0 gap-1">
                    <ResultButton label="Download" icon={<Download className="size-3.5" />} onClick={() => void actions.onDownloadAudio(audio)} />
                </div>
            </div>
        </div>
    );
}

function ResultButton({ label, icon, busy, onClick }: { label: string; icon: ReactNode; busy?: boolean; onClick: () => void }) {
    return <Button variant="outline" size="xs" className="min-w-0" aria-busy={busy} onClick={onClick}>{busy ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" /> : icon}<span className="truncate">{label}</span></Button>;
}

function PendingResult({ kind }: { kind: "image" | "video" | "audio" }) {
    return (
        <div className={cn("grid place-items-center rounded-none border border-dashed border-border bg-well text-sm text-muted-foreground", kind === "image" ? "aspect-square" : kind === "video" ? "aspect-video" : "h-24")}>
            <Shimmer className="text-sm">Generating…</Shimmer>
        </div>
    );
}

function ResultMessage({ tone, text }: { tone: "error" | "muted"; text: string }) {
    return <div className={cn("grid min-h-24 place-items-center rounded-none border p-4 text-center text-sm", tone === "error" ? "border-error-border bg-error-soft text-error" : "border-dashed border-border bg-well text-muted-foreground")}>{text}</div>;
}

function entrySummary(log: CreateLog) {
    if (log.kind === "audio") return [
        modelOptionName(log.config.audioModel || log.model),
        audioVoiceLabel(log.config.audioVoice),
        audioFormatLabel(log.config.audioFormat),
        audioSpeedLabel(log.config.audioSpeed),
    ].filter(Boolean);
    if (log.kind === "image") return [
        modelOptionName(log.config.imageModel || log.model),
        imageQualityLabel(log.config.quality),
        imageSizeLabel(log.config.size),
        `${log.imageCount} images`,
    ].filter(Boolean);
    return [
        modelOptionName(log.config.videoModel || log.model),
        videoResolutionLabel(log.config.vquality),
        videoSizeLabel(log.config.size),
        videoSecondsLabel(log.config.videoSeconds),
        log.config.videoGenerateAudio === "true" ? "With audio" : "",
    ].filter(Boolean);
}
