import { useEffect, useRef, useState } from "react";
import { Slider } from "radix-ui";
import { Download, Image as ImageIcon, LoaderCircle } from "lucide-react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import {
    IMAGE_EXPORT_DEFAULT_BACKGROUND,
    IMAGE_EXPORT_DEFAULT_QUALITY,
    IMAGE_EXPORT_MAX_EDGE,
    IMAGE_EXPORT_MAX_PIXELS,
    ImageExportError,
    exportFileName,
    exportFormatFromMimeType,
    imageExportFileExtension,
    resolveExportDimensions,
    type ImageExportSpecInput,
} from "@infinite-canvas/shared/canvas/image-ops/export-spec";
import type { ImageExportFormat, ImageExportScale } from "@infinite-canvas/shared/canvas/image-ops/types";
import type { ImageNodeEditorProps } from "@workbench/components/canvas/use-image-node-edits";
import { fitNodeSize } from "@workbench/lib/canvas/canvas-node-size";
import { hostActions } from "@workbench/lib/canvas/host-actions";
import { defaultExportBaseName, imageExportErrorMessage, sourceMayHaveAlpha } from "@workbench/lib/canvas/image-export";
import { formatBytes } from "@workbench/lib/image-utils";
import { CanvasDialog } from "./canvas-dialog";
import { CanvasSegments } from "./canvas-segments";
import { OrientedImage } from "./oriented-image";

type ScaleMode = "100" | "50" | "25" | "custom";
type OutputSize = { width: number; height: number };

const scaleOptions = [
    { value: "100", label: "100%" },
    { value: "50", label: "50%" },
    { value: "25", label: "25%" },
    { value: "custom", label: "Custom" },
] as const;

const formatOptions = [
    { value: "png", label: "PNG" },
    { value: "jpeg", label: "JPEG" },
    { value: "webp", label: "WebP" },
] as const;

function parsePositiveDimension(value: string) {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

/** Scan a small, downscaled copy of the preview so already-opaque PNG/WebP sources do not show JPEG background controls. */
async function detectImageAlpha(url: string, signal: AbortSignal): Promise<boolean | null> {
    try {
        const response = await fetch(url, { signal });
        const blob = await response.blob();
        const bitmap = await createImageBitmap(blob);
        try {
            if (signal.aborted) return null;
            const scale = Math.min(1, 96 / Math.max(1, bitmap.width, bitmap.height));
            const width = Math.max(1, Math.round(bitmap.width * scale));
            const height = Math.max(1, Math.round(bitmap.height * scale));
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (!context) return null;
            context.clearRect(0, 0, width, height);
            context.drawImage(bitmap, 0, 0, width, height);
            const data = context.getImageData(0, 0, width, height).data;
            for (let index = 3; index < data.length; index += 4) {
                if (data[index] !== 255) return true;
            }
            return false;
        } finally {
            bitmap.close();
        }
    } catch {
        return null;
    }
}

export function CanvasImageExportDialog({ nodeId, scope, dataUrl, image, open, onClose, title, mimeType, hasAlpha, transform }: ImageNodeEditorProps) {
    const sourceWidth = image?.width ?? 0;
    const sourceHeight = image?.height ?? 0;
    const hasSource = sourceWidth > 0 && sourceHeight > 0;
    const [format, setFormat] = useState<ImageExportFormat>(() => exportFormatFromMimeType(mimeType));
    const [qualityPct, setQualityPct] = useState(() => Math.round(IMAGE_EXPORT_DEFAULT_QUALITY * 100));
    const [scaleMode, setScaleMode] = useState<ScaleMode>("100");
    const [customWidth, setCustomWidth] = useState("");
    const [customHeight, setCustomHeight] = useState("");
    const [background, setBackground] = useState(IMAGE_EXPORT_DEFAULT_BACKGROUND);
    const [filename, setFilename] = useState(() => defaultExportBaseName(title));
    const [detectedAlpha, setDetectedAlpha] = useState<boolean | null>(null);
    const [estimate, setEstimate] = useState<{ bytes: number } | null>(null);
    const [estimating, setEstimating] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const exportAbortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        if (!open) { exportAbortRef.current?.abort(); return; }
        if (typeof hasAlpha === "boolean" || !dataUrl) { setDetectedAlpha(null); return; }
        const controller = new AbortController();
        setDetectedAlpha(null);
        void detectImageAlpha(dataUrl, controller.signal).then((result) => {
            if (!controller.signal.aborted) setDetectedAlpha(result);
        });
        return () => controller.abort();
    }, [open, dataUrl, hasAlpha]);

    useEffect(() => () => exportAbortRef.current?.abort(), []);

    const transparentSource = typeof hasAlpha === "boolean" ? hasAlpha : detectedAlpha ?? sourceMayHaveAlpha(mimeType, hasAlpha);
    const showBackground = format === "jpeg" && transparentSource;
    const customW = parsePositiveDimension(customWidth);
    const customH = parsePositiveDimension(customHeight);
    const scaleSpec: ImageExportScale | null = scaleMode === "custom"
        ? customW && customH ? { width: customW, height: customH } : null
        : scaleMode === "100" ? 1 : scaleMode === "50" ? 0.5 : 0.25;

    let requestedSize: OutputSize | null = null;
    let dimensionError: string | null = null;
    if (!hasSource) {
        dimensionError = "Image dimensions are unavailable.";
    } else if (scaleSpec === null) {
        dimensionError = "Enter positive whole-number width and height.";
    } else {
        requestedSize = typeof scaleSpec === "number"
            ? { width: Math.max(1, Math.round(sourceWidth * scaleSpec)), height: Math.max(1, Math.round(sourceHeight * scaleSpec)) }
            : scaleSpec;
        try {
            resolveExportDimensions(sourceWidth, sourceHeight, scaleSpec);
        } catch (caught) {
            dimensionError = caught instanceof ImageExportError ? caught.message : "Invalid output dimensions.";
        }
    }

    const buildSpec = (): ImageExportSpecInput => ({
        format,
        ...(format !== "png" ? { quality: qualityPct / 100 } : {}),
        ...(format === "jpeg" ? { background } : {}),
        scale: scaleSpec ?? 1,
        filename: filename.trim(),
    });

    const scaleKey = scaleMode === "custom" ? `custom:${customW ?? ""}x${customH ?? ""}` : scaleMode;
    useEffect(() => {
        setEstimate(null);
        if (!open || !hasSource || dimensionError || exporting) {
            setEstimating(false);
            return;
        }
        setEstimating(true);
        const controller = new AbortController();
        const spec: ImageExportSpecInput = {
            format,
            ...(format !== "png" ? { quality: qualityPct / 100 } : {}),
            ...(format === "jpeg" ? { background } : {}),
            scale: scaleSpec ?? 1,
            filename: filename.trim(),
        };
        const timer = window.setTimeout(() => {
            if (controller.signal.aborted) return;
            void hostActions.nodeEstimateImageExport({ nodeId, spec }, controller.signal).then((result) => {
                if (controller.signal.aborted) return;
                setEstimate({ bytes: result.bytes });
                setEstimating(false);
            }).catch(() => {
                if (controller.signal.aborted) return;
                setEstimate(null);
                setEstimating(false);
            });
        }, 350);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, nodeId, hasSource, dimensionError, exporting, format, qualityPct, background, scaleMode, scaleKey, sourceWidth, sourceHeight]);

    const changeScaleMode = (next: ScaleMode) => {
        if (next === "custom" && scaleMode !== "custom") {
            const factor = scaleMode === "100" ? 1 : scaleMode === "50" ? 0.5 : 0.25;
            if (hasSource) {
                setCustomWidth(String(Math.max(1, Math.round(sourceWidth * factor))));
                setCustomHeight(String(Math.max(1, Math.round(sourceHeight * factor))));
            }
        }
        setScaleMode(next);
    };

    const changeCustomWidth = (next: string) => {
        setCustomWidth(next);
        const parsed = parsePositiveDimension(next);
        if (parsed !== null && hasSource) setCustomHeight(String(Math.max(1, Math.round(parsed * sourceHeight / sourceWidth))));
    };

    const changeCustomHeight = (next: string) => {
        setCustomHeight(next);
        const parsed = parsePositiveDimension(next);
        if (parsed !== null && hasSource) setCustomWidth(String(Math.max(1, Math.round(parsed * sourceWidth / sourceHeight))));
    };

    const closeDialog = () => {
        exportAbortRef.current?.abort();
        onClose();
    };

    const confirmExport = async () => {
        if (exporting || dimensionError || !hasSource) return;
        setExporting(true);
        setError(null);
        const controller = new AbortController();
        exportAbortRef.current = controller;
        const signal = AbortSignal.any([scope.signal, controller.signal]);
        try {
            await hostActions.nodeExportImage({ nodeId, spec: buildSpec() }, signal);
            if (!signal.aborted) {
                exportAbortRef.current = null;
                onClose();
            }
        } catch (caught) {
            if (!signal.aborted) setError(`Export failed: ${imageExportErrorMessage(caught)}`);
        } finally {
            if (exportAbortRef.current === controller) exportAbortRef.current = null;
            if (!controller.signal.aborted) setExporting(false);
        }
    };

    const previewBox = hasSource ? fitNodeSize(sourceWidth, sourceHeight, 220, 180) : null;
    const finalFilename = requestedSize ? exportFileName(filename.trim(), requestedSize.width, requestedSize.height, imageExportFileExtension(format)) : null;
    const sourceFormatLabel = exportFormatFromMimeType(mimeType).toUpperCase();

    return (
        <CanvasDialog title="Export Image" open={open} onClose={closeDialog} width={560}>
            <div className="space-y-4">
                <div className="flex gap-4">
                    <div className="flex h-[180px] w-[220px] shrink-0 items-center justify-center rounded-none border border-border bg-well">
                        {dataUrl && previewBox ? (
                            <div className="relative overflow-hidden" style={{ width: previewBox.width, height: previewBox.height }}>
                                <OrientedImage src={dataUrl} alt="" draggable={false} decoding="async" transform={transform} box={previewBox} className="size-full object-contain" />
                            </div>
                        ) : <ImageIcon className="size-8 text-muted-foreground" aria-hidden="true" />}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1 py-0.5">
                        <div className="truncate text-sm font-medium text-foreground">{title || "Image"}</div>
                        <div className="text-xs fd-nums text-muted-foreground">{hasSource ? `${sourceWidth} × ${sourceHeight} px` : "Dimensions unavailable"}</div>
                        <div className="text-xs text-muted-foreground">Source: {sourceFormatLabel}</div>
                        {transform ? <div className="text-xs text-muted-foreground">Active rotation/flip is applied to the export.</div> : null}
                    </div>
                </div>

                <div className="grid grid-cols-[110px_1fr] items-center gap-3">
                    <span className="text-sm text-label">Format</span>
                    <CanvasSegments label="Format" value={format} options={formatOptions} onChange={setFormat} block />
                </div>

                {format !== "png" ? (
                    <div className="grid grid-cols-[110px_1fr] items-center gap-3">
                        <span className="text-sm text-label">Quality</span>
                        <div className="flex items-center gap-3">
                            <Slider.Root className="relative flex h-4 flex-1 touch-none select-none items-center" min={10} max={100} step={1} value={[qualityPct]} onValueChange={([next]) => { if (next !== undefined) setQualityPct(next); }}>
                                <Slider.Track className="relative h-px w-full bg-border-strong"><Slider.Range className="absolute h-px bg-highlight" /></Slider.Track>
                                <Slider.Thumb aria-label="Quality" aria-valuetext={`${qualityPct}%`} className="block size-3 rounded-none border border-highlight bg-surface focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" />
                            </Slider.Root>
                            <span className="w-10 text-right font-mono text-sm fd-nums text-foreground">{qualityPct}%</span>
                        </div>
                    </div>
                ) : null}

                <div className="grid grid-cols-[110px_1fr] items-center gap-3">
                    <span className="text-sm text-label">Scale</span>
                    <CanvasSegments label="Scale" value={scaleMode} options={scaleOptions} onChange={changeScaleMode} block />
                </div>

                {scaleMode === "custom" ? (
                    <div className="flex flex-wrap items-center gap-2 pl-[122px]">
                        <Input aria-label="Output width" type="number" min={1} step={1} value={customWidth} onChange={(event) => changeCustomWidth(event.target.value)} className="h-8 w-24" />
                        <span className="text-sm text-muted-foreground">×</span>
                        <Input aria-label="Output height" type="number" min={1} step={1} value={customHeight} onChange={(event) => changeCustomHeight(event.target.value)} className="h-8 w-24" />
                        <span className="text-xs text-muted-foreground">px · aspect ratio locked</span>
                    </div>
                ) : null}

                <div className="grid grid-cols-[110px_1fr] items-center gap-3">
                    <span className="text-sm text-label">Output</span>
                    <div className="space-y-0.5">
                        <div className="font-mono text-sm fd-nums text-foreground">{requestedSize ? `${requestedSize.width} × ${requestedSize.height} px` : "—"}</div>
                        <div className="text-xs fd-nums text-muted-foreground">Limit: {IMAGE_EXPORT_MAX_EDGE} px edge / {Math.round(IMAGE_EXPORT_MAX_PIXELS / 1_000_000)} MP</div>
                    </div>
                </div>

                {showBackground ? (
                    <div className="grid grid-cols-[110px_1fr] items-start gap-3">
                        <span className="pt-1.5 text-sm text-label">Background</span>
                        <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                                <input type="color" aria-label="Background color" value={background} onChange={(event) => setBackground(event.target.value)} className="h-8 w-10 cursor-pointer rounded-none border border-border bg-transparent p-0.5" />
                                <span className="font-mono text-xs uppercase fd-nums text-label">{background}</span>
                            </div>
                            <p role="note" className="text-xs leading-5 text-muted-foreground">This image has transparency. JPEG does not support transparency, so transparent areas will be filled with the selected background color.</p>
                        </div>
                    </div>
                ) : null}

                <div className="grid grid-cols-[110px_1fr] items-center gap-3">
                    <span className="text-sm text-label">Filename</span>
                    <div className="min-w-0 space-y-1">
                        <Input aria-label="Filename" value={filename} onChange={(event) => setFilename(event.target.value)} className="h-8" />
                        <div className="truncate font-mono text-xs fd-nums text-muted-foreground">{finalFilename ?? "Filename preview unavailable"}</div>
                    </div>
                </div>

                <div className="min-h-5 font-mono text-xs fd-nums text-muted-foreground" aria-live="polite">
                    {estimating ? <span className="inline-flex items-center gap-1.5"><LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />Estimating size…</span> : estimate ? `Estimated size: ${formatBytes(estimate.bytes)}` : null}
                </div>

                {dimensionError ? <p role="alert" className="text-xs leading-5 text-error">{dimensionError}</p> : null}
                {error ? <p role="alert" className="text-xs leading-5 text-error">{error}</p> : null}

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" data-cancel onClick={closeDialog}>Cancel</Button>
                    <Button type="button" size="sm" disabled={exporting || Boolean(dimensionError) || !hasSource} aria-busy={exporting} onClick={() => { void confirmExport(); }}>
                        {exporting ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}
                        {exporting ? "Exporting…" : "Export"}
                    </Button>
                </div>
            </div>
        </CanvasDialog>
    );
}
