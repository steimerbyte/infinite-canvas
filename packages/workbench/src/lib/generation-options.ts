import { generationLevelLabels } from "@workbench/constant/labels";
import { audioFormatOptions, audioSpeedLabel, audioVoiceOptions } from "./audio-generation";
import { mediaRatioOptions, mediaScaleOptions, videoRatioOptions } from "./media-size";

/** Generation options that can be added or removed in preferences; the runtime panel shows only enabled options. */
export type GenerationOptionCategory =
    | "quality"
    | "imageScale"
    | "imageRatio"
    | "imageCount"
    | "videoResolution"
    | "videoRatio"
    | "audioVoice"
    | "audioFormat"
    | "audioSpeed";

export type GenerationOption = { value: string; label: string; enabled: boolean };

export type GenerationOptions = Record<GenerationOptionCategory, GenerationOption[]>;

const qualityValues = ["auto", "low", "medium", "high", "xhigh", "max"];
const imageCountValues = ["1", "2", "3", "4", "5", "6"];
const videoResolutionValues = ["480", "720", "1080"];
const audioSpeedValues = ["0.75", "1", "1.25", "1.5"];

const ratioLabel = (value: string) => value === "auto" ? "Auto" : value;

export const generationOptionCatalog: Record<GenerationOptionCategory, { label: string; options: { value: string; label: string }[] }> = {
    quality: {
        label: "Image quality",
        options: qualityValues.map((value) => ({ value, label: generationLevelLabels[value] ?? value })),
    },
    imageScale: {
        label: "Image resolution",
        options: mediaScaleOptions.map((value) => ({ value, label: value === "auto" ? "Auto" : value.toUpperCase() })),
    },
    imageRatio: {
        label: "Image aspect ratio",
        options: mediaRatioOptions.map((item) => ({ value: item.value, label: ratioLabel(item.value) })),
    },
    imageCount: {
        label: "Image count",
        options: imageCountValues.map((value) => ({ value, label: `${value} image${value === "1" ? "" : "s"}` })),
    },
    videoResolution: {
        label: "Video resolution",
        options: videoResolutionValues.map((value) => ({ value, label: `${value}p` })),
    },
    videoRatio: {
        label: "Video aspect ratio",
        options: videoRatioOptions.map((item) => ({ value: item.value, label: ratioLabel(item.value) })),
    },
    audioVoice: {
        label: "Audio voice",
        options: audioVoiceOptions,
    },
    audioFormat: {
        label: "Audio format",
        options: audioFormatOptions,
    },
    audioSpeed: {
        label: "Audio speed",
        options: audioSpeedValues.map((value) => ({ value, label: audioSpeedLabel(value) })),
    },
};

export const defaultGenerationOptions: GenerationOptions = Object.fromEntries(
    Object.entries(generationOptionCatalog).map(([category, item]) => [category, item.options.map((option) => ({ ...option, enabled: true }))]),
) as GenerationOptions;

function optionEntry(value: unknown): GenerationOption | null {
    if (!value || typeof value !== "object") return null;
    const entry = value as Partial<GenerationOption>;
    if (typeof entry.value !== "string" || !entry.value.trim()) return null;
    return { value: entry.value.trim(), label: typeof entry.label === "string" && entry.label.trim() ? entry.label.trim() : entry.value.trim(), enabled: entry.enabled !== false };
}

/**
 * Version of the saved option labels. Saved labels of catalog values are reset to the catalog labels once,
 * when the persisted version is older than this constant; enabled flags and custom values always survive.
 */
export const GENERATION_OPTIONS_VERSION = 2;

export function normalizeGenerationOptions(value?: Partial<GenerationOptions> | null, version: number = GENERATION_OPTIONS_VERSION): GenerationOptions {
    const resetLabels = version < GENERATION_OPTIONS_VERSION;
    return Object.fromEntries(
        Object.entries(generationOptionCatalog).map(([category, item]) => {
            const key = category as GenerationOptionCategory;
            const saved = Array.isArray(value?.[key]) ? value[key]!.map(optionEntry).filter((entry): entry is GenerationOption => Boolean(entry)) : [];
            const byValue = new Map(saved.map((entry) => [entry.value, entry]));
            const options: GenerationOption[] = item.options.map((option) => {
                const current = byValue.get(option.value);
                return { value: option.value, label: resetLabels ? option.label : current?.label || option.label, enabled: current?.enabled !== false };
            });
            for (const entry of saved) if (!options.some((option) => option.value === entry.value)) options.push(entry);
            if (!options.some((option) => option.enabled)) options[0] = { ...options[0], enabled: true };
            return [category, options];
        }),
    ) as GenerationOptions;
}

/** Ensure the current value can still be displayed and recognized in the panel even if it was removed. */
export function visibleOptions<T extends { value: string; label: string }>(options: readonly T[], current: string) {
    const list = [...options];
    if (current && !list.some((option) => option.value === current)) list.unshift({ value: current, label: current } as unknown as T);
    return list;
}
