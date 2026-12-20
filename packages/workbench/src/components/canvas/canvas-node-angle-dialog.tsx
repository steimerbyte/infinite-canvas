import { useEffect, useState } from "react";
import { Slider } from "radix-ui";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { CanvasDialog } from "./canvas-dialog";
import { CanvasSegments } from "./canvas-segments";
import { ImageStageOverlay } from "./image-editor-action";
import { LoaderCircle, RotateCcw, WandSparkles } from "lucide-react";
import type { ImageAngleParams } from "@infinite-canvas/plugin-sdk";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { hostActions } from "@workbench/lib/canvas/host-actions";
import type { ImageNodeEditorProps } from "@workbench/components/canvas/use-image-node-edits";

const defaultParams: ImageAngleParams = {
    horizontalAngle: 0,
    pitchAngle: 9,
    cameraDistance: 4.8,
    wideAngle: false,
};

export function CanvasNodeAngleDialog({ nodeId, scope, dataUrl, loadingPreview, open, onClose, onLoadPreview, stageReady = true, stageError }: ImageNodeEditorProps) {
    const [submitting, setSubmitting] = useState(false);
    const [failedPreview, setFailedPreview] = useState<string>();
    const hasPreview = Boolean(dataUrl && dataUrl !== failedPreview);
    const [params, setParams] = useState(defaultParams);

    useEffect(() => {
        if (open) setParams(defaultParams);
    }, [open]);

    const update = <Key extends keyof ImageAngleParams>(key: Key, value: ImageAngleParams[Key]) => setParams((current) => ({ ...current, [key]: value }));
    const confirm = async () => {
        if (!stageReady || submitting || !hasPreview) return;
        setSubmitting(true);
        try { await hostActions.nodeGenerateImageAngle({ nodeId, params }, scope.signal); onClose(); }
        catch (error) { if (!scope.signal.aborted) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error); }
        finally { if (!scope.signal.aborted) setSubmitting(false); }
    };

    return (
        <CanvasDialog title="AI Multi-Angle" hideTitle open={open} onClose={onClose} width={860}>
            <div className="space-y-5">
                <div>
                    <h2 className="fd-display text-xl">AI Multi-Angle</h2>
                    <p className="mt-1 text-sm text-muted-foreground">The left side only previews the angle; results are regenerated from the original image</p>
                </div>
                <div className="grid gap-6 md:grid-cols-[minmax(260px,1fr)_360px]">
                    <div className="relative flex min-h-[300px] flex-col justify-between rounded-none border border-border bg-surface-2 p-4">
                        <div className="grid flex-1 place-items-center">
                            {hasPreview ? <div className="relative">
                                <img src={dataUrl} alt="" className="size-48 rounded-none border border-border object-cover" draggable={false} style={{ transform: previewTransform(params) }} onError={() => setFailedPreview(dataUrl)} />
                                <div className="absolute -bottom-5 left-1/2 h-px w-24 -translate-x-1/2 bg-border-strong" />
                            </div> : <Button variant="outline" aria-busy={loadingPreview} disabled={loadingPreview} onClick={onLoadPreview}>{loadingPreview && <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />}Load image preview</Button>}
                        </div>
                        <Button variant="outline" className="w-fit" disabled={!stageReady} onClick={() => setParams(defaultParams)}>
                            <RotateCcw className="size-4" />Reset
                        </Button>
                        <ImageStageOverlay active={!stageReady} error={stageError} onRetry={onLoadPreview} />
                    </div>
                    <div inert={!stageReady} className={`space-y-6 py-2 ${stageReady ? "" : "pointer-events-none opacity-60"}`}>
                        <AngleSlider label="Horizontal angle" value={params.horizontalAngle} min={-60} max={60} step={1} suffix="deg" onChange={(value) => update("horizontalAngle", value)} />
                        <AngleSlider label="Pitch angle" value={params.pitchAngle} min={-45} max={45} step={1} suffix="deg" onChange={(value) => update("pitchAngle", value)} />
                        <AngleSlider label="Camera distance" value={params.cameraDistance} min={1} max={10} step={0.1} onChange={(value) => update("cameraDistance", value)} />
                        <div className="grid grid-cols-[88px_1fr_72px] items-center gap-4">
                            <span className="fd-micro text-label">Wide-angle lens</span>
                            <CanvasSegments label="Wide-angle lens"
                                value={params.wideAngle ? "wide" : "standard"}
                                options={[
                                    { label: "Standard", value: "standard" },
                                    { label: "Wide", value: "wide" },
                                ]}
                                onChange={(value) => update("wideAngle", value === "wide")}
                            />
                        </div>
                    </div>
                </div>
                <div className="flex justify-end">
                    <Button size="lg" aria-busy={submitting} disabled={submitting || !stageReady || !hasPreview} onClick={() => { void confirm(); }}>
                        {submitting ? <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : <WandSparkles className="size-4" />}AI Generate
                    </Button>
                </div>
            </div>
        </CanvasDialog>
    );
}

function AngleSlider({ label, value, min, max, step, suffix = "", onChange }: { label: string; value: number; min: number; max: number; step: number; suffix?: string; onChange: (value: number) => void }) {
    return (
        <div className="grid grid-cols-[88px_1fr_72px] items-center gap-4">
            <span className="fd-micro text-label">{label}</span>
            <Slider.Root className="relative flex h-4 touch-none select-none items-center" min={min} max={max} step={step} value={[value]} onValueChange={([next]) => onChange(next)}>
                <Slider.Track className="relative h-px w-full bg-border-strong"><Slider.Range className="absolute h-full bg-highlight" /></Slider.Track>
                <Slider.Thumb aria-label={label} aria-valuetext={`${value}${suffix}`} className="block size-3 rounded-none border border-highlight bg-background focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring" />
            </Slider.Root>
            <span className="fd-nums whitespace-nowrap text-right text-xs font-medium">
                {Number.isInteger(value) ? value : value.toFixed(1)}
                {suffix}
            </span>
        </div>
    );
}

function previewTransform(params: ImageAngleParams) {
    const scale = 1.08 - params.cameraDistance * 0.035 + (params.wideAngle ? -0.08 : 0);
    return `perspective(520px) rotateY(${params.horizontalAngle * -0.45}deg) rotateX(${params.pitchAngle * 0.35}deg) scale(${Math.max(0.72, Math.min(1.08, scale))})`;
}
