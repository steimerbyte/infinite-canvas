import type { ModelCapability } from "@infinite-canvas/shared/models";

const VIDEO_KEYWORDS = ["video", "sora", "veo", "kling", "hailuo", "seedance", "vidu", "runway", "luma", "pixverse", "gemini-omni", "jimeng"];
const AUDIO_KEYWORDS = ["audio", "tts", "speech", "voice", "music", "sound", "suno", "lyria"];
const IMAGE_KEYWORDS = ["seedream", "gpt-image", "image", "dall-e", "dalle", "imagen", "flux", "sdxl", "stable-diffusion", "midjourney", "t2i", "i2i", "nano-banana", "nano_banana", "nano banana", "nanobanana"];

/**
 * Preselect the capability of a newly added model based on its name; the saved capability is determined by the user's choice.
 */
export function guessCapability(name: string): ModelCapability {
    const value = name.toLowerCase();
    if (VIDEO_KEYWORDS.some((keyword) => value.includes(keyword))) return "video";
    if (AUDIO_KEYWORDS.some((keyword) => value.includes(keyword))) return "audio";
    if (IMAGE_KEYWORDS.some((keyword) => value.includes(keyword))) return "image";
    if (/(?:^|[\/_-])wanx?\d/.test(value)) return "video";
    return "text";
}

/**
 * Preselect a call script based on name and capability when adding a model or changing its capability.
 */
export function defaultCallScriptId(name: string, capability: ModelCapability) {
    if (capability === "image" && /gemini|nano[-_ ]?banana/i.test(name)) return "gemini-image";
    if (capability === "image" && /grok.*image/i.test(name)) return "grok-image";
    if (capability === "video" && /grok.*video/i.test(name)) return "grok-video-generations";
    if (capability === "audio") return "openai-chat-audio";
    return `openai-${capability}`;
}

/**
 * Generate initial configuration for manually added and fetched models.
 */
export function detectChannelModel(name: string) {
    const capability = guessCapability(name);
    return { name, capability, scriptId: defaultCallScriptId(name, capability) };
}

/**
 * Identify a brand icon by model name; if unrecognized, the display component uses a generic icon.
 */
export function resolveModelIcon(model: string) {
    const name = model.toLowerCase();
    if (name.includes("claude") || name.includes("anthropic")) return "/icons/claude.svg";
    if (name.includes("gemini") || name.includes("google") || name.includes("lyria")) return "/icons/gemini.svg";
    if (name.includes("gpt") || name.includes("openai")) return "/icons/openai.svg";
    if (name.includes("grok")) return "/icons/grok.svg";
    if (name.includes("suno")) return "/icons/suno.svg";
    if (name.includes("deepseek")) return "/icons/deepseek.svg";
    if (name.includes("glm")) return "/icons/glm.svg";
    return "";
}

/** Monochrome icons using only currentColor are inverted in dark mode; icons with brand colors keep their original colors. */
const MONOCHROME_ICONS = new Set(["/icons/openai.svg", "/icons/grok.svg", "/icons/suno.svg"]);

export function isMonochromeModelIcon(icon: string) {
    return MONOCHROME_ICONS.has(icon);
}
