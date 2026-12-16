/**
 * Pure 3D LUT parsing and CPU sampling for Adobe/Resolve .cube files.
 * No DOM or WebGL dependencies so the module can be shared by the workbench and tests.
 */

export const MAX_LUT_FILE_BYTES = 8 * 1024 * 1024;
export const MIN_LUT_SIZE = 2;
export const MAX_LUT_SIZE = 65;

export type Vec3 = [number, number, number];

export type Lut3D = {
    readonly size: number;
    readonly domainMin: Vec3;
    readonly domainMax: Vec3;
    /** RGB triples in .cube row order: red changes fastest. */
    readonly data: Float32Array;
    readonly title?: string;
};

export type LutParseErrorCode =
    | "LUT_TOO_LARGE"
    | "LUT_1D_UNSUPPORTED"
    | "LUT_SIZE_MISSING"
    | "LUT_SIZE_DUPLICATE"
    | "LUT_SIZE_RANGE"
    | "LUT_DOMAIN_INVALID"
    | "LUT_INVALID_HEADER"
    | "LUT_DATA_COUNT"
    | "LUT_DATA_INVALID";

export class LutParseError extends Error {
    readonly code: LutParseErrorCode;

    constructor(code: LutParseErrorCode, message: string) {
        super(message);
        this.name = "LutParseError";
        this.code = code;
        Object.setPrototypeOf(this, new.target.prototype);
    }
}

const NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const INTEGER_PATTERN = /^\d+$/;
const TITLE_PATTERN = /^TITLE\s+"([^"]*)"\s*(?:#.*)?$/i;
const NON_FINITE_TOKEN = /^[+-]?(?:nan|inf(?:inity)?)$/i;

function parseFiniteNumber(token: string, message: string) {
    if (!NUMBER_PATTERN.test(token)) throw new LutParseError("LUT_INVALID_HEADER", message);
    const value = Number(token);
    if (!Number.isFinite(value)) throw new LutParseError("LUT_INVALID_HEADER", message);
    return value;
}

function decodeCubeBytes(bytes: Uint8Array) {
    if (bytes.byteLength > MAX_LUT_FILE_BYTES) throw new LutParseError("LUT_TOO_LARGE", "LUT file is too large. The maximum size is 8 MB.");
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        throw new LutParseError("LUT_INVALID_HEADER", "LUT file is not valid UTF-8 text.");
    }
}

function parseDomain(tokens: string[], name: string, lineNumber: number): Vec3 {
    if (tokens.length !== 4) throw new LutParseError("LUT_INVALID_HEADER", `Invalid ${name} line ${lineNumber}: expected ${name} r g b.`);
    const channels = tokens.slice(1).map((token) => parseFiniteNumber(token, `Invalid ${name} value on line ${lineNumber}: "${token}" is not a finite number.`));
    return [channels[0], channels[1], channels[2]];
}

/** Parse a .cube 3D LUT. Throws LutParseError with a user-readable message on invalid input. */
export function parseCubeLut(input: string | Uint8Array): Lut3D {
    let text: string;
    if (typeof input === "string") {
        if (input.length > MAX_LUT_FILE_BYTES) throw new LutParseError("LUT_TOO_LARGE", "LUT file is too large. The maximum size is 8 MB.");
        text = input;
    } else text = decodeCubeBytes(input);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

    let size: number | undefined;
    let title: string | undefined;
    let domainMin: Vec3 | undefined;
    let domainMax: Vec3 | undefined;
    let data: Float32Array | undefined;
    let dataCount = 0;
    let expectedCount = 0;
    let seenSize = false;
    let seenDomainMin = false;
    let seenDomainMax = false;
    let seenData = false;

    const lines = text.split(/\r\n|\n|\r/);
    for (let index = 0; index < lines.length; index++) {
        const rawLine = lines[index];
        const lineNumber = index + 1;
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;

        if (/^TITLE(?:\s|$)/i.test(line)) {
            if (seenData) throw new LutParseError("LUT_INVALID_HEADER", `Header TITLE must appear before LUT data (line ${lineNumber}).`);
            if (title !== undefined) throw new LutParseError("LUT_INVALID_HEADER", `TITLE may only be declared once (line ${lineNumber}).`);
            const match = TITLE_PATTERN.exec(line);
            if (!match) throw new LutParseError("LUT_INVALID_HEADER", `Invalid TITLE line ${lineNumber}: expected TITLE "name".`);
            title = match[1];
            continue;
        }

        const commentStart = line.indexOf("#");
        const content = (commentStart >= 0 ? line.slice(0, commentStart) : line).trim();
        if (!content) continue;
        const tokens = content.split(/\s+/);
        const key = tokens[0].toUpperCase();

        if (key === "LUT_3D_SIZE") {
            if (seenData) throw new LutParseError("LUT_INVALID_HEADER", `Header LUT_3D_SIZE must appear before LUT data (line ${lineNumber}).`);
            if (seenSize) throw new LutParseError("LUT_SIZE_DUPLICATE", `LUT_3D_SIZE may only be declared once (line ${lineNumber}).`);
            if (tokens.length !== 2 || !INTEGER_PATTERN.test(tokens[1])) throw new LutParseError("LUT_INVALID_HEADER", `Invalid LUT_3D_SIZE line ${lineNumber}: expected LUT_3D_SIZE N.`);
            size = Number(tokens[1]);
            if (size < MIN_LUT_SIZE || size > MAX_LUT_SIZE) throw new LutParseError("LUT_SIZE_RANGE", `LUT_3D_SIZE must be between ${MIN_LUT_SIZE} and ${MAX_LUT_SIZE}.`);
            seenSize = true;
            expectedCount = size * size * size;
            data = new Float32Array(expectedCount * 3);
            continue;
        }
        if (key === "LUT_1D_SIZE") throw new LutParseError("LUT_1D_UNSUPPORTED", "1D LUTs are not supported yet. Use a 3D .cube LUT.");
        if (key === "DOMAIN_MIN" || key === "DOMAIN_MAX") {
            if (seenData) throw new LutParseError("LUT_INVALID_HEADER", `Header ${key} must appear before LUT data (line ${lineNumber}).`);
            const isMin = key === "DOMAIN_MIN";
            if (isMin ? seenDomainMin : seenDomainMax) throw new LutParseError("LUT_DOMAIN_INVALID", `${key} may only be declared once (line ${lineNumber}).`);
            const domain = parseDomain(tokens, key, lineNumber);
            if (isMin) { domainMin = domain; seenDomainMin = true; } else { domainMax = domain; seenDomainMax = true; }
            continue;
        }

        if (/^[A-Za-z_]/.test(tokens[0]) && !NON_FINITE_TOKEN.test(tokens[0])) throw new LutParseError("LUT_INVALID_HEADER", `Unexpected LUT header "${tokens[0]}" on line ${lineNumber}.`);

        if (size === undefined || data === undefined) throw new LutParseError("LUT_SIZE_MISSING", `LUT_3D_SIZE is missing. Declare LUT_3D_SIZE before the LUT data (line ${lineNumber}).`);
        seenData = true;
        if (tokens.length !== 3) throw new LutParseError("LUT_DATA_INVALID", `Invalid LUT data on line ${lineNumber}: expected 3 numbers.`);
        if (dataCount >= expectedCount) throw new LutParseError("LUT_DATA_COUNT", `LUT_3D_SIZE ${size} expects ${expectedCount} data rows, but found more (line ${lineNumber}).`);
        const offset = dataCount * 3;
        for (let channel = 0; channel < 3; channel++) {
            const token = tokens[channel];
            if (!NUMBER_PATTERN.test(token)) throw new LutParseError("LUT_DATA_INVALID", `Invalid LUT data on line ${lineNumber}: "${token}" is not a number.`);
            const value = Number(token);
            if (!Number.isFinite(value)) throw new LutParseError("LUT_DATA_INVALID", `Invalid LUT data on line ${lineNumber}: "${token}" is not a finite number.`);
            if (value < 0 || value > 1) throw new LutParseError("LUT_DATA_INVALID", `LUT value out of range on line ${lineNumber}: expected numbers between 0 and 1.`);
            data[offset + channel] = value;
        }
        dataCount++;
    }

    if (size === undefined || data === undefined) throw new LutParseError("LUT_SIZE_MISSING", "LUT_3D_SIZE is missing.");
    if (dataCount !== expectedCount) throw new LutParseError("LUT_DATA_COUNT", `LUT_3D_SIZE ${size} expects ${expectedCount} data rows, found ${dataCount}.`);
    const min = domainMin ?? [0, 0, 0];
    const max = domainMax ?? [1, 1, 1];
    for (let channel = 0; channel < 3; channel++) {
        if (!(max[channel] > min[channel])) throw new LutParseError("LUT_DOMAIN_INVALID", "DOMAIN_MAX must be greater than DOMAIN_MIN for every channel.");
    }
    return { size, domainMin: min, domainMax: max, data, ...(title !== undefined ? { title } : {}) };
}

function clamp01(value: number) {
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

function lerp(a: number, b: number, t: number) {
    return a + (b - a) * t;
}

function sampleInto(lut: Lut3D, r: number, g: number, b: number, mix: number, out: Vec3) {
    const n = lut.size;
    const data = lut.data;
    const [minR, minG, minB] = lut.domainMin;
    const [maxR, maxG, maxB] = lut.domainMax;
    const tr = clamp01((r - minR) / (maxR - minR));
    const tg = clamp01((g - minG) / (maxG - minG));
    const tb = clamp01((b - minB) / (maxB - minB));
    const pr = tr * (n - 1);
    const pg = tg * (n - 1);
    const pb = tb * (n - 1);
    const r0 = Math.min(Math.floor(pr), n - 2);
    const g0 = Math.min(Math.floor(pg), n - 2);
    const b0 = Math.min(Math.floor(pb), n - 2);
    const fr = pr - r0;
    const fg = pg - g0;
    const fb = pb - b0;
    const i000 = (r0 + g0 * n + b0 * n * n) * 3;
    const i100 = (r0 + 1 + g0 * n + b0 * n * n) * 3;
    const i010 = (r0 + (g0 + 1) * n + b0 * n * n) * 3;
    const i110 = (r0 + 1 + (g0 + 1) * n + b0 * n * n) * 3;
    const i001 = (r0 + g0 * n + (b0 + 1) * n * n) * 3;
    const i101 = (r0 + 1 + g0 * n + (b0 + 1) * n * n) * 3;
    const i011 = (r0 + (g0 + 1) * n + (b0 + 1) * n * n) * 3;
    const i111 = (r0 + 1 + (g0 + 1) * n + (b0 + 1) * n * n) * 3;
    const source = [r, g, b];
    for (let channel = 0; channel < 3; channel++) {
        const c00 = lerp(data[i000 + channel], data[i100 + channel], fr);
        const c10 = lerp(data[i010 + channel], data[i110 + channel], fr);
        const c01 = lerp(data[i001 + channel], data[i101 + channel], fr);
        const c11 = lerp(data[i011 + channel], data[i111 + channel], fr);
        const graded = lerp(lerp(c00, c10, fg), lerp(c01, c11, fg), fb);
        out[channel] = source[channel] + (graded - source[channel]) * mix;
    }
}

/** Trilinear sample of a LUT at normalized RGB input, mixed with the source in sRGB. */
export function sampleLut(lut: Lut3D, r: number, g: number, b: number, mix = 1): Vec3 {
    const out: Vec3 = [0, 0, 0];
    sampleInto(lut, r, g, b, clamp01(mix), out);
    return out;
}

/** Apply a LUT in place to straight RGBA bytes (0..255), preserving alpha. */
export function applyLutToRgba(rgba: Uint8ClampedArray | Uint8Array, lut: Lut3D, mix = 1): void {
    const clampedMix = clamp01(mix);
    if (clampedMix === 0) return;
    const out: Vec3 = [0, 0, 0];
    const scale = 1 / 255;
    for (let offset = 0; offset < rgba.length; offset += 4) {
        const r = rgba[offset] * scale;
        const g = rgba[offset + 1] * scale;
        const b = rgba[offset + 2] * scale;
        sampleInto(lut, r, g, b, clampedMix, out);
        const outR = Math.round(clamp01(out[0]) * 255);
        const outG = Math.round(clamp01(out[1]) * 255);
        const outB = Math.round(clamp01(out[2]) * 255);
        rgba[offset] = outR;
        rgba[offset + 1] = outG;
        rgba[offset + 2] = outB;
    }
}

/** Pack LUT RGB values as RGBA8 in .cube order (red fastest) with opaque alpha for 3D textures. */
export function toUint8RGBA(lut: Lut3D): Uint8Array {
    const pixels = lut.size * lut.size * lut.size;
    const result = new Uint8Array(pixels * 4);
    for (let index = 0; index < pixels; index++) {
        const src = index * 3;
        const dst = index * 4;
        result[dst] = Math.round(clamp01(lut.data[src]) * 255);
        result[dst + 1] = Math.round(clamp01(lut.data[src + 1]) * 255);
        result[dst + 2] = Math.round(clamp01(lut.data[src + 2]) * 255);
        result[dst + 3] = 255;
    }
    return result;
}
