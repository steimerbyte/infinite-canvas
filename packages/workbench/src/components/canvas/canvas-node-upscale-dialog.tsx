import { useEffect, useState } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { CanvasDialog } from "./canvas-dialog";
import { CanvasSegments } from "./canvas-segments";
import { ImageStageOverlay } from "./image-editor-action";
import { ImagePlus, LoaderCircle } from "lucide-react";

import type { ImageUpscaleAlgorithm, ImageUpscaleEngine, ImageUpscaleFormat, ImageUpscaleParams } from "@infinite-canvas/plugin-sdk";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { resolveUpscaleFactorSize } from "@workbench/lib/canvas/canvas-image-data";
import { hostActions } from "@workbench/lib/canvas/host-actions";
import type { ImageNodeEditorProps } from "@workbench/components/canvas/use-image-node-edits";
import { fetchUpscaleStatus, isLocalUpscaleMode, upscaleErrorMessage, upscaleIssueMessage, type UpscaleStatus } from "@workbench/services/api/upscale";

const algorithms: ImageUpscaleAlgorithm[] = ["high", "bilinear", "nearest"];

const defaultParams: ImageUpscaleParams = {
    targetLongEdge: 2048,
    algorithm: "high",
    engine: "browser",
    scale: 4,
    format: "png",
};

const scaleOptions: { value: 2 | 4; label: string }[] = [
    { value: 2, label: "2×" },
    { value: 4, label: "4×" },
];

const formatOptions: { value: ImageUpscaleFormat; label: string; hint: string }[] = [
    { value: "png", label: "PNG", hint: "Lossless, keeps transparency" },
    { value: "webp", label: "WebP", hint: "Smaller file, keeps transparency" },
];

export function CanvasNodeUpscaleDialog({ nodeId, scope, dataUrl, image, loadingPreview, open, onClose, onLoadPreview, stageReady = true, stageError }: ImageNodeEditorProps) {
    const [submitting, setSubmitting] = useState(false);
    const [failedPreview, setFailedPreview] = useState<string>();
    const hasPreview = Boolean(dataUrl && dataUrl !== failedPreview && image);
    const localMode = isLocalUpscaleMode();
    const [params, setParams] = useState<ImageUpscaleParams>(defaultParams);
    const [aiStatus, setAiStatus] = useState<UpscaleStatus>();
    const [aiState, setAiState] = useState<"idle" | "loading" | "ready" | "error">("idle");
    const [aiError, setAiError] = useState<string>();

    const engine: ImageUpscaleEngine = localMode && params.engine === "ai" ? "ai" : "browser";
    const models = aiStatus?.engine.models ?? [];
    const aiAvailable = aiState === "ready" && Boolean(aiStatus?.engine.available);
    const aiLoading = localMode && aiState === "loading";
    const limits = aiStatus?.limits;
    const selectedModel = models.some((model) => model.id === params.model) ? params.model : models[0]?.id;
    const aiScale = params.scale === 2 ? 2 : 4;
    const aiFormat: ImageUpscaleFormat = params.format === "webp" ? "webp" : "png";
    const browserScale = params.scale === 2 ? 2 : 4;
    const browserFormat: ImageUpscaleFormat = params.format === "webp" ? "webp" : "png";
    const browserOutputSize = image ? resolveUpscaleFactorSize(image.width, image.height, browserScale) : null;
    const aiOutputSize = image ? { width: image.width * aiScale, height: image.height * aiScale } : null;
    const aiInputTooLarge = Boolean(image && limits && (Math.max(image.width, image.height) > limits.maxInputEdge || image.width * image.height > limits.maxInputPixels));
    const aiOutputTooLarge = Boolean(aiOutputSize && limits && (Math.max(aiOutputSize.width, aiOutputSize.height) > limits.maxOutputEdge || aiOutputSize.width * aiOutputSize.height > limits.maxOutputPixels));
    const aiProblem = !localMode ? undefined
        : aiState === "error" ? aiError
            : aiState === "ready" && !aiAvailable ? upscaleIssueMessage(aiStatus?.engine.reason)
                : engine === "ai" && aiInputTooLarge ? `This image exceeds the AI upscaler input limit (${limits?.maxInputEdge} px edge, ${Math.round((limits?.maxInputPixels ?? 0) / 1_000_000)} MP).`
                    : engine === "ai" && aiOutputTooLarge ? `Output would be ${aiOutputSize?.width} x ${aiOutputSize?.height} px, above the AI upscaler limit (${limits?.maxOutputEdge} px edge, ${Math.round((limits?.maxOutputPixels ?? 0) / 1_000_000)} MP).`
                        : engine === "ai" && !selectedModel ? "No AI upscaling models were found."
                            : undefined;
    const browserCanUpscale = Boolean(image);
    const aiCanUpscale = Boolean(image && aiAvailable && selectedModel && !aiInputTooLarge && !aiOutputTooLarge);
    const canUpscale = engine === "ai" ? aiCanUpscale : browserCanUpscale;
    const outputSize = engine === "ai" ? aiOutputSize : browserOutputSize;

    useEffect(() => {
        if (!open) return;
        setParams(defaultParams);
    }, [open]);

    useEffect(() => {
        if (!open || !localMode) {
            setAiStatus(undefined);
            setAiState("idle");
            setAiError(undefined);
            return;
        }
        const controller = new AbortController();
        setAiState("loading");
        setAiError(undefined);
        fetchUpscaleStatus(controller.signal).then((status) => {
            if (controller.signal.aborted) return;
            setAiStatus(status);
            setAiState("ready");
            const firstModel = status.engine.models[0]?.id;
            if (firstModel) setParams((current) => (current.model ? current : { ...current, model: firstModel }));
        }).catch((error) => {
            if (controller.signal.aborted) return;
            setAiStatus(undefined);
            setAiState("error");
            setAiError(upscaleErrorMessage(error));
        });
        return () => controller.abort();
    }, [open, localMode]);

    const selectEngine = (next: ImageUpscaleEngine) => {
        if (next === "ai" && !aiAvailable) return;
        setParams((current) => next === "ai"
            ? {
                ...current,
                engine: "ai",
                model: current.model && models.some((model) => model.id === current.model) ? current.model : models[0]?.id,
                scale: current.scale === 2 ? 2 : 4,
                format: current.format === "webp" ? "webp" : "png",
            }
            : { ...current, engine: "browser" });
    };

    const confirm = async () => {
        if (!stageReady || submitting || !hasPreview || !canUpscale) return;
        setSubmitting(true);
        try {
            const request: ImageUpscaleParams = engine === "ai"
                ? { ...params, engine: "ai", model: selectedModel, scale: aiScale, format: aiFormat }
                : { ...params, engine: "browser", scale: browserScale, format: browserFormat };
            await hostActions.nodeUpscaleImage({ nodeId, params: request }, scope.signal);
            onClose();
        }
        catch (error) {
            if (!scope.signal.aborted) toast.error(engine === "ai" ? upscaleErrorMessage(error) : getPluginErrorMessage(error), workbenchMessageOptions.error);
        }
        finally {
            if (!scope.signal.aborted) setSubmitting(false);
        }
    };

    const showUnavailableHint = localMode && aiState === "ready" && !aiAvailable && aiProblem;
    const formatChoiceOptions = formatOptions.map((option) => ({
        value: option.value,
        label: (
            <span className="flex min-h-12 flex-col justify-center text-left leading-5">
                <span className="font-medium">{option.label}</span>
                <span className="text-xs text-muted-foreground">{option.hint}</span>
            </span>
        ),
    }));

    return (
        <CanvasDialog title="Upscale Image" hideTitle open={open} onClose={onClose} width={820}>
            <div className="space-y-5">
                <div>
                    <h2 className="fd-display text-xl">Upscale Image</h2>
                </div>
                <div className="grid gap-6 md:grid-cols-[minmax(260px,1fr)_360px]">
                    <div className="rounded-none border border-border p-4">
                        <div className="relative grid min-h-[280px] place-items-center rounded-none bg-surface-2">
                            {hasPreview ? <img src={dataUrl} alt="" className="max-h-[320px] max-w-full rounded-none border border-border object-contain" draggable={false} onError={() => setFailedPreview(dataUrl)} /> : <Button variant="outline" aria-busy={loadingPreview} disabled={loadingPreview} onClick={onLoadPreview}>{loadingPreview && <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />}Load image preview</Button>}
                            <ImageStageOverlay active={!stageReady} error={stageError} onRetry={onLoadPreview} />
                        </div>
                        <div className="mt-3 flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Source</span>
                            <span className="fd-nums text-xs font-medium">{image ? `${image.width} x ${image.height} px` : "Loading"}</span>
                        </div>
                    </div>
                    <div inert={!stageReady} className={`space-y-6 py-2 ${stageReady ? "" : "pointer-events-none opacity-60"}`}>
                        {localMode ? (
                            <div className="space-y-2">
                                <div className="fd-micro text-label">Upscaling engine</div>
                                <CanvasSegments label="Upscaling engine"
                                    block
                                    value={engine}
                                    options={[
                                        {
                                            value: "browser",
                                            label: (
                                                <span className="flex min-h-12 flex-col justify-center text-left leading-5">
                                                    <span className="font-medium">Fast (browser)</span>
                                                    <span className="text-xs text-muted-foreground">Instant interpolation, no GPU</span>
                                                </span>
                                            ),
                                        },
                                        {
                                            value: "ai",
                                            disabled: !aiAvailable,
                                            label: (
                                                <span className="flex min-h-12 flex-col justify-center text-left leading-5">
                                                    <span className="font-medium">AI (local)</span>
                                                    <span className="text-xs text-muted-foreground">Upscayl on your GPU</span>
                                                </span>
                                            ),
                                        },
                                    ]}
                                    onChange={selectEngine}
                                />
                                {aiLoading ? (
                                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                        <LoaderCircle aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />
                                        Checking local AI engine…
                                    </div>
                                ) : null}
                                {aiState === "error" && aiProblem ? (
                                    <div className="rounded-none border border-error-border bg-error-soft px-3 py-2 text-xs leading-5 text-error">{aiProblem}</div>
                                ) : null}
                                {showUnavailableHint ? (
                                    <div className="rounded-none border border-dashed border-border px-3 py-2 text-xs leading-5 text-muted-foreground">
                                        {aiProblem}
                                        <div className="mt-1">The engine stays external and is not bundled (upscayl-bin is AGPL-3.0; models may have separate licenses).</div>
                                    </div>
                                ) : null}
                            </div>
                        ) : null}
                        {engine === "ai" ? (
                            <>
                                <div className="space-y-2">
                                    <div className="fd-micro text-label">AI model</div>
                                    <Select value={selectedModel ?? ""} onValueChange={(value) => setParams((current) => ({ ...current, model: value }))}>
                                        <SelectTrigger aria-label="AI model" className="h-9 w-full">
                                            <SelectValue placeholder="Select model" />
                                        </SelectTrigger>
                                        <SelectContent position="popper" className="z-[1200]">
                                            {models.map((model) => <SelectItem key={model.id} value={model.id}>{model.label || model.id}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <div className="fd-micro text-label">Upscale factor</div>
                                    <CanvasSegments label="Upscale factor"
                                        block
                                        value={aiScale}
                                        options={scaleOptions.map((option) => ({ ...option, disabled: Boolean(image && limits && (Math.max(image.width * option.value, image.height * option.value) > limits.maxOutputEdge || image.width * image.height * option.value * option.value > limits.maxOutputPixels)) }))}
                                        onChange={(value) => setParams((current) => ({ ...current, scale: value }))}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <div className="fd-micro text-label">Output format</div>
                                    <CanvasSegments label="Output format"
                                        block
                                        value={aiFormat}
                                        options={formatChoiceOptions}
                                        onChange={(value) => setParams((current) => ({ ...current, format: value }))}
                                    />
                                </div>
                                {aiProblem && aiState !== "error" && !(aiState === "ready" && !aiAvailable) ? (
                                    <div className="text-xs font-medium text-destructive">{aiProblem}</div>
                                ) : null}
                                <div className="text-xs leading-5 text-muted-foreground">
                                    Runs asynchronously on your GPU through an externally installed Upscayl engine. Large images or heavier models can take up to a minute.
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="space-y-2">
                                    <div className="fd-micro text-label">Upscale factor</div>
                                    <CanvasSegments label="Upscale factor"
                                        block
                                        value={browserScale}
                                        options={scaleOptions}
                                        onChange={(value) => setParams((current) => ({ ...current, scale: value }))}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <div className="fd-micro text-label">Output format</div>
                                    <CanvasSegments label="Output format"
                                        block
                                        value={browserFormat}
                                        options={formatChoiceOptions}
                                        onChange={(value) => setParams((current) => ({ ...current, format: value }))}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <div className="fd-micro text-label">Upscaling algorithm</div>
                                    <CanvasSegments label="Upscaling algorithm"
                                        block
                                        value={params.algorithm}
                                        options={algorithms.map((algorithm) => ({
                                            value: algorithm,
                                            label: (
                                                <span className="flex min-h-12 flex-col justify-center text-left leading-5">
                                                    <span className="font-medium">{({ "high": "High-quality", "bilinear": "Bilinear", "nearest": "Nearest neighbor" } as Record<string, string>)[algorithm]}</span>
                                                    <span className="text-xs text-muted-foreground">{({ "high": "Best for photos and detailed images", "bilinear": "Smooth and fast", "nearest": "Best for pixel art" } as Record<string, string>)[algorithm]}</span>
                                                </span>
                                            ),
                                        }))}
                                        onChange={(value) => setParams((current) => ({ ...current, algorithm: value }))}
                                    />
                                </div>
                            </>
                        )}
                        <div className="rounded-none border border-border px-4 py-3 text-sm">
                            <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Output size</span>
                                <span className="fd-nums font-medium">{outputSize ? `${outputSize.width} x ${outputSize.height} px` : "Unknown"}</span>
                            </div>
                        </div>
                    </div>
                </div>
                <div className="flex justify-end">
                    <Button size="lg" aria-busy={submitting} disabled={submitting || !hasPreview || !canUpscale || !stageReady} onClick={() => { void confirm(); }}>
                        {submitting ? <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : <ImagePlus className="size-4" />}{submitting ? "Upscaling…" : engine === "ai" ? "Upscale with AI" : "Generate Upscaled Image"}
                    </Button>
                </div>
            </div>
        </CanvasDialog>
    );
}
