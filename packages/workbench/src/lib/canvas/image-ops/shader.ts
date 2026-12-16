import { IMAGE_SEPIA_MATRIX, IMAGE_LUMA_WEIGHTS, IMAGE_TEMPERATURE_GAIN, IMAGE_TINT_GREEN_GAIN, IMAGE_TINT_MAGENTA_GAIN } from "@infinite-canvas/shared/canvas/image-ops/color";
import { IMAGE_ADJUST_DEFAULTS, IMAGE_ADJUST_KINDS, normalizeAdjustValue, type ImageAdjustKind } from "@infinite-canvas/shared/canvas/image-ops/params";
import type { ImageAdjustOp } from "@infinite-canvas/shared/canvas/image-ops/types";

/**
 * WebGL2 fragment pass for one contiguous adjust segment. Formulas are byte-for-byte the
 * shared CPU reference (sRGB 8-bit math, clamp after every op, alpha untouched): all ops run
 * in float and the segment is quantized to bytes once at the fragment output.
 */
export const ADJUST_VERTEX_SOURCE = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
    gl_Position = vec4(aPosition, 0.0, 1.0);
    vUv = vec2(aPosition.x * 0.5 + 0.5, 0.5 - aPosition.y * 0.5);
}`;

export const ADJUST_UNIFORM_BY_KIND: Readonly<Record<ImageAdjustKind, string>> = {
    brightness: "uBrightness",
    contrast: "uContrast",
    temperature: "uTemperature",
    tint: "uTint",
    saturation: "uSaturation",
    grayscale: "uGrayscale",
    sepia: "uSepia",
    vignette: "uVignette",
};

export type AdjustUniformValues = Record<ImageAdjustKind, number>;

const [LUMA_R, LUMA_G, LUMA_B] = IMAGE_LUMA_WEIGHTS;
const [
    [SEPIA_RR, SEPIA_RG, SEPIA_RB],
    [SEPIA_GR, SEPIA_GG, SEPIA_GB],
    [SEPIA_BR, SEPIA_BG, SEPIA_BB],
] = IMAGE_SEPIA_MATRIX;

export const ADJUST_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform float uBrightness;
uniform float uContrast;
uniform float uTemperature;
uniform float uTint;
uniform float uSaturation;
uniform float uGrayscale;
uniform float uSepia;
uniform float uVignette;
in vec2 vUv;
out vec4 outColor;

vec3 clamp01(vec3 c) {
    return clamp(c, 0.0, 1.0);
}

void main() {
    vec4 source = texture(uImage, vUv);
    vec3 c = source.rgb;

    if (uBrightness != 0.0) {
        c = clamp01(c + vec3(uBrightness));
    }
    if (uContrast != 0.0) {
        c = clamp01((c - 0.5) * (1.0 + uContrast) + 0.5);
    }
    if (uTemperature != 0.0) {
        float redGain = 1.0 + ${IMAGE_TEMPERATURE_GAIN} * uTemperature;
        float blueGain = 1.0 - ${IMAGE_TEMPERATURE_GAIN} * uTemperature;
        c = clamp01(vec3(c.r * redGain, c.g, c.b * blueGain));
    }
    if (uTint != 0.0) {
        float redGain = 1.0 + ${IMAGE_TINT_MAGENTA_GAIN} * uTint;
        float greenGain = 1.0 - ${IMAGE_TINT_GREEN_GAIN} * uTint;
        float blueGain = 1.0 + ${IMAGE_TINT_MAGENTA_GAIN} * uTint;
        c = clamp01(vec3(c.r * redGain, c.g * greenGain, c.b * blueGain));
    }
    if (uSaturation != 0.0) {
        float luma = ${LUMA_R} * c.r + ${LUMA_G} * c.g + ${LUMA_B} * c.b;
        float factor = 1.0 + uSaturation;
        c = clamp01(vec3(luma) + (c - vec3(luma)) * factor);
    }
    if (uGrayscale != 0.0) {
        float luma = ${LUMA_R} * c.r + ${LUMA_G} * c.g + ${LUMA_B} * c.b;
        c = clamp01(mix(c, vec3(luma), uGrayscale));
    }
    if (uSepia != 0.0) {
        vec3 sepia = vec3(
            ${SEPIA_RR} * c.r + ${SEPIA_RG} * c.g + ${SEPIA_RB} * c.b,
            ${SEPIA_GR} * c.r + ${SEPIA_GG} * c.g + ${SEPIA_GB} * c.b,
            ${SEPIA_BR} * c.r + ${SEPIA_BG} * c.g + ${SEPIA_BB} * c.b
        );
        c = clamp01(mix(c, sepia, uSepia));
    }
    if (uVignette != 0.0) {
        vec2 offset = (vUv - 0.5) * 2.0;
        float radiusSquared = clamp((offset.x * offset.x + offset.y * offset.y) * 0.5, 0.0, 1.0);
        c = clamp01(c * (1.0 - uVignette * radiusSquared));
    }
    outColor = vec4(c, source.a);
}`;

export function emptyAdjustUniforms(): AdjustUniformValues {
    const values = {} as AdjustUniformValues;
    for (const kind of IMAGE_ADJUST_KINDS) values[kind] = IMAGE_ADJUST_DEFAULTS[kind];
    return values;
}

/** Map a normalized adjust segment to float uniforms (last value per kind; duplicate kinds use the CPU fallback). */
export function adjustUniformsForOps(ops: readonly ImageAdjustOp[]): AdjustUniformValues {
    const values = emptyAdjustUniforms();
    for (const op of ops) values[op.kind] = normalizeAdjustValue(op.kind, op.value);
    return values;
}

export function hasDuplicateAdjustKinds(ops: readonly ImageAdjustOp[]): boolean {
    const seen = new Set<ImageAdjustKind>();
    for (const op of ops) {
        if (seen.has(op.kind)) return true;
        seen.add(op.kind);
    }
    return false;
}
