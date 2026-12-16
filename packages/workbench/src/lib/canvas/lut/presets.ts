import { LutParseError, type Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";

export type LutPresetInfo = { id: string; name: string; size: number };

const PRESET_SIZE = 17;
type PresetTransform = (r: number, g: number, b: number) => readonly [number, number, number];
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const PRESET_TRANSFORMS: Record<string, PresetTransform> = {
    identity: (r, g, b) => [r, g, b],
    "warm-film": (r, g, b) => {
        const lift = (value: number) => clamp01((value - 0.5) * 1.12 + 0.52);
        return [clamp01(lift(r) + 0.045), clamp01(lift(g) + 0.012), clamp01(lift(b) - 0.045)];
    },
    cool: (r, g, b) => {
        const contrast = (value: number) => clamp01((value - 0.5) * 1.08 + 0.5);
        return [clamp01(contrast(r) - 0.05), clamp01(contrast(g) + 0.005), clamp01(contrast(b) + 0.06)];
    },
    mono: (r, g, b) => {
        const luma = clamp01((0.2126 * r + 0.7152 * g + 0.0722 * b - 0.5) * 1.15 + 0.5);
        return [luma, luma, luma];
    },
    "vintage-fade": (r, g, b) => {
        const fade = (value: number) => clamp01((value - 0.5) * 0.78 + 0.54);
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const desaturate = (value: number) => value * 0.9 + luma * 0.1;
        return [clamp01(desaturate(fade(r)) + 0.035), clamp01(desaturate(fade(g)) + 0.01), clamp01(desaturate(fade(b)) - 0.03)];
    },
    "teal-orange": (r, g, b) => {
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const shadows = (1 - luma) * (1 - luma);
        const highlights = luma * luma;
        const contrast = (value: number) => (value - 0.5) * 1.08 + 0.5;
        return [
            clamp01(contrast(r) + highlights * 0.085 - shadows * 0.055),
            clamp01(contrast(g) + highlights * 0.02 + shadows * 0.025),
            clamp01(contrast(b) - highlights * 0.075 + shadows * 0.07),
        ];
    },
    noir: (r, g, b) => {
        const luma = clamp01(0.2126 * r + 0.7152 * g + 0.0722 * b);
        const tone = clamp01((luma - 0.5) * 1.35 + 0.48);
        return [tone, tone, tone];
    },
    "golden-hour": (r, g, b) => {
        const luma = clamp01(0.2126 * r + 0.7152 * g + 0.0722 * b);
        const glow = luma * luma;
        return [clamp01(r * 1.05 + 0.04 * glow + 0.02), clamp01(g * 1.01 + 0.02 * glow + 0.008), clamp01(b * 0.9 - 0.03 * glow + 0.01)];
    },
    emerald: (r, g, b) => {
        const luma = clamp01(0.2126 * r + 0.7152 * g + 0.0722 * b);
        const shadows = (1 - luma) * (1 - luma);
        return [clamp01(r * 0.93 + 0.01 * shadows), clamp01(g * 1.04 + 0.03 * shadows + 0.012), clamp01(b * 0.99 + 0.018 * shadows + 0.004)];
    },
    "soft-portrait": (r, g, b) => {
        const soft = (value: number) => clamp01((value - 0.5) * 0.88 + 0.53);
        const softR = soft(r);
        const softG = soft(g);
        const softB = soft(b);
        const softLuma = 0.2126 * softR + 0.7152 * softG + 0.0722 * softB;
        const saturate = (value: number) => value * 0.9 + softLuma * 0.1;
        const warmth = 0.05 * (1 - softLuma);
        return [clamp01(saturate(softR) + warmth), clamp01(saturate(softG) + warmth * 0.25), clamp01(saturate(softB) - warmth * 0.5)];
    },
};

export const LUT_PRESETS = [
    { id: "identity", name: "Identity", size: PRESET_SIZE },
    { id: "warm-film", name: "Warm Film", size: PRESET_SIZE },
    { id: "cool", name: "Cool", size: PRESET_SIZE },
    { id: "mono", name: "Mono", size: PRESET_SIZE },
    { id: "vintage-fade", name: "Vintage Fade", size: PRESET_SIZE },
    { id: "teal-orange", name: "Teal & Orange", size: PRESET_SIZE },
    { id: "noir", name: "Noir", size: PRESET_SIZE },
    { id: "golden-hour", name: "Golden Hour", size: PRESET_SIZE },
    { id: "emerald", name: "Emerald", size: PRESET_SIZE },
    { id: "soft-portrait", name: "Soft Portrait", size: PRESET_SIZE },
] as const satisfies readonly LutPresetInfo[];

const presetCache = new Map<string, Lut3D>();

export function getPresetLut(id: string): Lut3D {
    const cached = presetCache.get(id);
    if (cached) return cached;
    const transform = PRESET_TRANSFORMS[id];
    const preset = LUT_PRESETS.find((item) => item.id === id);
    if (!transform || !preset) throw new LutParseError("LUT_INVALID_HEADER", `Unknown LUT preset "${id}".`);
    const size = preset.size;
    const data = new Float32Array(size * size * size * 3);
    for (let b = 0; b < size; b++) {
        for (let g = 0; g < size; g++) {
            for (let r = 0; r < size; r++) {
                const offset = (r + g * size + b * size * size) * 3;
                const [outR, outG, outB] = transform(r / (size - 1), g / (size - 1), b / (size - 1));
                data[offset] = clamp01(outR);
                data[offset + 1] = clamp01(outG);
                data[offset + 2] = clamp01(outB);
            }
        }
    }
    const lut: Lut3D = { size, domainMin: [0, 0, 0], domainMax: [1, 1, 1], data };
    presetCache.set(id, lut);
    return lut;
}
