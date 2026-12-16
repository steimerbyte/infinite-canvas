import type { AiConfig } from "@workbench/stores/use-config-store";

/** Generation parameters that can be adjusted temporarily at runtime on the Create page; preference values act as defaults each time the page opens. */
export const runtimeOptionKeys = [
    "quality", "size", "count", "background",
    "vquality", "videoSeconds", "videoGenerateAudio", "videoWatermark", "videoMode",
    "audioVoice", "audioFormat", "audioSpeed",
] as const;

export type RuntimeOptionKey = (typeof runtimeOptionKeys)[number];

export function isRuntimeOptionKey(key: PropertyKey): key is RuntimeOptionKey {
    return typeof key === "string" && (runtimeOptionKeys as readonly string[]).includes(key);
}

export type RuntimeOptions = Partial<Pick<AiConfig, RuntimeOptionKey>>;
