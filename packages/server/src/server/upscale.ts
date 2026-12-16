/// <reference lib="es2024.promise" />
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import { access, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { requestSignal } from "./request-signal.js";

/**
 * Optional local AI upscaling via an externally installed Upscayl binary.
 * Binary search order: INFINITE_CANVAS_UPSCAYL_BIN, ~/.local/share/infinite-canvas/tools/upscayl/upscayl-bin,
 * /usr/bin/upscayl-bin-ncnn, /usr/bin/upscayl-bin, /usr/share/upscayl/bin/upscayl-bin, ~/.local/bin/upscayl-bin.
 * Model directory search order: INFINITE_CANVAS_UPSCAYL_MODELS, ~/.local/share/infinite-canvas/tools/upscayl/models,
 * /usr/share/upscayl/models, ~/.local/share/upscayl/models. The first directory containing *.param/*.bin files wins.
 * Paths shown in responses normalize the user's home directory to "~".
 */
export const UPSCALE_LIMITS = {
    maxInputBytes: 25 * 1024 * 1024,
    maxInputEdge: 8192,
    maxInputPixels: 40_000_000,
    maxOutputEdge: 8192,
    maxOutputPixels: 40_000_000,
    scales: [2, 4] as const,
    formats: ["png", "webp"] as const,
    timeoutMs: 120_000,
} as const;

export type UpscaleErrorCode = "UPSCALE_ENGINE_MISSING" | "VULKAN_UNAVAILABLE" | "MODEL_MISSING" | "UNSUPPORTED_FORMAT" | "TOO_LARGE" | "TIMEOUT" | "BUSY" | "FAILED" | "ABORTED";

const errorMessages: Record<UpscaleErrorCode, string> = {
    UPSCALE_ENGINE_MISSING: "The local Upscayl binary was not found. Install upscayl-bin or set INFINITE_CANVAS_UPSCAYL_BIN.",
    VULKAN_UNAVAILABLE: "Vulkan GPU support is unavailable. Install a Vulkan driver such as vulkan-intel, vulkan-radeon or nvidia-utils.",
    MODEL_MISSING: "The selected upscaling model is missing. Install Upscayl models or set INFINITE_CANVAS_UPSCAYL_MODELS.",
    UNSUPPORTED_FORMAT: "Only PNG, JPEG and WebP images can be upscaled.",
    TOO_LARGE: "The image exceeds the upscaling limits.",
    TIMEOUT: "Upscaling timed out.",
    BUSY: "The upscaler is busy with another image. Try again when it finishes.",
    FAILED: "Upscaling failed.",
    ABORTED: "Upscaling was cancelled.",
};

export class UpscaleError extends Error {
    constructor(readonly code: UpscaleErrorCode, message?: string) {
        super(message ?? errorMessages[code]);
        this.name = "UpscaleError";
    }
}

export type UpscaleModel = { id: string; label: string };
export type UpscaleStatus = {
    engine: { available: boolean; binary: string | null; models: UpscaleModel[]; reason?: UpscaleErrorCode };
    limits: typeof UPSCALE_LIMITS;
};

export type UpscaleDetectionOptions = {
    binaryPath?: string;
    modelsDir?: string;
    env?: NodeJS.ProcessEnv;
    home?: string;
};

export type UpscaleServiceOptions = UpscaleDetectionOptions & { timeoutMs?: number };

export type UpscaleResult = {
    data: Buffer;
    format: "png" | "webp";
    contentType: "image/png" | "image/webp";
    width: number;
    height: number;
    durationMs: number;
    model: string;
};

const MODEL_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const MAX_STDERR_CHARS = 16_384;
const MIN_OUTPUT_BYTES = 64;

export function upscaleBinaryCandidates(env: NodeJS.ProcessEnv = process.env, home = os.homedir()) {
    return [
        env.INFINITE_CANVAS_UPSCAYL_BIN,
        path.join(home, ".local", "share", "infinite-canvas", "tools", "upscayl", "upscayl-bin"),
        "/usr/bin/upscayl-bin-ncnn",
        "/usr/bin/upscayl-bin",
        "/usr/share/upscayl/bin/upscayl-bin",
        path.join(home, ".local", "bin", "upscayl-bin"),
    ].filter((value): value is string => typeof value === "string" && value.length > 0);
}

export function upscaleModelCandidates(env: NodeJS.ProcessEnv = process.env, home = os.homedir()) {
    return [
        env.INFINITE_CANVAS_UPSCAYL_MODELS,
        path.join(home, ".local", "share", "infinite-canvas", "tools", "upscayl", "models"),
        "/usr/share/upscayl/models",
        path.join(home, ".local", "share", "upscayl", "models"),
    ].filter((value): value is string => typeof value === "string" && value.length > 0);
}

function displayPath(value: string, home: string) {
    if (value === home) return "~";
    if (value.startsWith(home + path.sep)) return "~" + value.slice(home.length);
    return value;
}

async function isExecutableFile(file: string) {
    try {
        if (!(await stat(file)).isFile()) return false;
        await access(file, fsConstants.X_OK);
        return true;
    } catch {
        return false;
    }
}

function modelLabel(id: string) {
    return id.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

async function listModels(directory: string): Promise<UpscaleModel[]> {
    let entries: string[];
    try {
        entries = await readdir(directory);
    } catch {
        return [];
    }
    const files = new Set(entries);
    const models: UpscaleModel[] = [];
    for (const entry of entries) {
        if (!entry.endsWith(".param")) continue;
        const id = entry.slice(0, -".param".length);
        if (id === "." || id === ".." || !MODEL_ID_PATTERN.test(id) || !files.has(`${id}.bin`)) continue;
        try {
            const [param, bin] = await Promise.all([stat(path.join(directory, entry)), stat(path.join(directory, `${id}.bin`))]);
            if (!param.isFile() || !bin.isFile() || param.size === 0 || bin.size === 0) continue;
        } catch {
            continue;
        }
        models.push({ id, label: modelLabel(id) });
    }
    return models.sort((left, right) => left.id.localeCompare(right.id));
}

async function hasModelFiles(directory: string) {
    try {
        return (await readdir(directory)).some((entry) => entry.endsWith(".param") || entry.endsWith(".bin"));
    } catch {
        return false;
    }
}

export async function detectUpscale(options: UpscaleDetectionOptions = {}) {
    const env = options.env ?? process.env;
    const home = options.home ?? os.homedir();
    const binaries = options.binaryPath ? [options.binaryPath] : upscaleBinaryCandidates(env, home);
    let binary: string | undefined;
    for (const candidate of binaries) {
        if (await isExecutableFile(candidate)) { binary = candidate; break; }
    }
    const modelDirectories = options.modelsDir ? [options.modelsDir] : upscaleModelCandidates(env, home);
    let modelsDir: string | undefined;
    let models: UpscaleModel[] = [];
    for (const directory of modelDirectories) {
        if (!(await hasModelFiles(directory))) continue;
        modelsDir = directory;
        models = await listModels(directory);
        break;
    }
    const reason: UpscaleErrorCode | undefined = !binary ? "UPSCALE_ENGINE_MISSING" : models.length === 0 ? "MODEL_MISSING" : undefined;
    const status: UpscaleStatus = {
        engine: {
            available: Boolean(binary) && models.length > 0,
            binary: binary ? displayPath(binary, home) : null,
            models,
            ...(reason ? { reason } : {}),
        },
        limits: UPSCALE_LIMITS,
    };
    return { binary, modelsDir, models, status };
}

type ImageFormat = "png" | "jpeg" | "webp";

function normalizeContentType(value: string | undefined) {
    return (value ?? "").split(";")[0].trim().toLowerCase();
}

function inputFormatFromContentType(contentType: string): ImageFormat | undefined {
    if (contentType === "image/png") return "png";
    if (contentType === "image/jpeg" || contentType === "image/jpg") return "jpeg";
    if (contentType === "image/webp") return "webp";
    return undefined;
}

function sniffFormat(data: Buffer): ImageFormat | undefined {
    if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
    if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "jpeg";
    if (data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "webp";
    return undefined;
}

function imageDimensions(data: Buffer, format: ImageFormat): { width: number; height: number } | null {
    if (format === "png") {
        if (data.length < 33 || data.toString("ascii", 12, 16) !== "IHDR") return null;
        const width = data.readUInt32BE(16);
        const height = data.readUInt32BE(20);
        return width > 0 && height > 0 ? { width, height } : null;
    }
    if (format === "webp") {
        if (data.length < 16) return null;
        const chunk = data.toString("ascii", 12, 16);
        if (chunk === "VP8X") {
            if (data.length < 30) return null;
            const width = 1 + data.readUIntLE(24, 3);
            const height = 1 + data.readUIntLE(27, 3);
            return { width, height };
        }
        if (chunk === "VP8L") {
            if (data.length < 25 || data[20] !== 0x2f) return null;
            const bits = data.readUInt32LE(21);
            return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
        }
        if (chunk === "VP8 ") {
            if (data.length < 30 || data[23] !== 0x9d || data[24] !== 0x01 || data[25] !== 0x2a) return null;
            const width = data.readUInt16LE(26) & 0x3fff;
            const height = data.readUInt16LE(28) & 0x3fff;
            return width > 0 && height > 0 ? { width, height } : null;
        }
        return null;
    }
    if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
    let offset = 2;
    while (offset + 3 < data.length) {
        if (data[offset] !== 0xff) { offset += 1; continue; }
        let marker = data[offset + 1];
        while (marker === 0xff && offset + 2 < data.length) { offset += 1; marker = data[offset + 1]; }
        offset += 2;
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (marker === 0xd9 || marker === 0xda) break;
        if (offset + 1 >= data.length) break;
        const length = data.readUInt16BE(offset);
        if (length < 2) break;
        const isFrameHeader = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
        if (isFrameHeader) {
            if (offset + 7 >= data.length) break;
            const height = data.readUInt16BE(offset + 3);
            const width = data.readUInt16BE(offset + 5);
            return width > 0 && height > 0 ? { width, height } : null;
        }
        offset += length;
    }
    return null;
}

function statusForCode(code: UpscaleErrorCode) {
    switch (code) {
        case "UPSCALE_ENGINE_MISSING": return 503;
        case "VULKAN_UNAVAILABLE": return 503;
        case "MODEL_MISSING": return 422;
        case "UNSUPPORTED_FORMAT": return 415;
        case "TOO_LARGE": return 413;
        case "TIMEOUT": return 408;
        case "BUSY": return 503;
        case "ABORTED": return 499;
        case "FAILED":
        default: return 500;
    }
}

export class UpscaleService {
    private busy = false;
    private child?: ChildProcess;
    private activeDone?: Promise<void>;
    private closed = false;

    constructor(private readonly options: UpscaleServiceOptions = {}) {}

    async status(): Promise<UpscaleStatus> {
        return (await detectUpscale(this.options)).status;
    }

    async close() {
        this.closed = true;
        this.child?.kill("SIGKILL");
        await this.activeDone;
    }

    async run(input: Buffer, params: { inputFormat: ImageFormat; model: string; scale: 2 | 4; outputFormat: "png" | "webp"; signal: AbortSignal }): Promise<UpscaleResult> {
        const { inputFormat, outputFormat } = params;
        if (this.closed) throw new UpscaleError("FAILED", "The upscale service is shutting down.");
        if (this.busy) throw new UpscaleError("BUSY");
        this.busy = true;
        const done = Promise.withResolvers<void>();
        this.activeDone = done.promise;
        const { signal } = params;
        let tempDir: string | undefined;
        let aborted = signal.aborted;
        let timedOut = false;
        let abortListener: (() => void) | undefined;
        try {
            if (aborted) throw new UpscaleError("ABORTED");
            if (input.length > UPSCALE_LIMITS.maxInputBytes) throw new UpscaleError("TOO_LARGE", "The image exceeds the 25 MB upload limit for AI upscaling.");
            const detected = sniffFormat(input);
            if (detected !== inputFormat) throw new UpscaleError("UNSUPPORTED_FORMAT", "The image content does not match its Content-Type.");
            const dimensions = imageDimensions(input, inputFormat);
            if (!dimensions) throw new UpscaleError("UNSUPPORTED_FORMAT", "The image header could not be read.");
            if (Math.max(dimensions.width, dimensions.height) > UPSCALE_LIMITS.maxInputEdge || dimensions.width * dimensions.height > UPSCALE_LIMITS.maxInputPixels) {
                throw new UpscaleError("TOO_LARGE", "The image exceeds the AI upscaling input limit (8192 px edge, 40 MP).");
            }
            const expectedWidth = dimensions.width * params.scale;
            const expectedHeight = dimensions.height * params.scale;
            if (Math.max(expectedWidth, expectedHeight) > UPSCALE_LIMITS.maxOutputEdge || expectedWidth * expectedHeight > UPSCALE_LIMITS.maxOutputPixels) {
                throw new UpscaleError("TOO_LARGE", "The upscaled output would exceed the AI upscaling limit (8192 px edge, 40 MP). Choose a smaller image or scale.");
            }
            if (!MODEL_ID_PATTERN.test(params.model)) throw new UpscaleError("MODEL_MISSING");

            const engine = await detectUpscale(this.options);
            if (!engine.binary) throw new UpscaleError("UPSCALE_ENGINE_MISSING");
            if (!engine.modelsDir || !engine.models.some((model) => model.id === params.model)) throw new UpscaleError("MODEL_MISSING");
            if (aborted || signal.aborted) throw new UpscaleError("ABORTED");
            if (this.closed) throw new UpscaleError("ABORTED");

            const timeoutMs = this.options.timeoutMs ?? UPSCALE_LIMITS.timeoutMs;
            const inputExtension = inputFormat === "jpeg" ? "jpg" : inputFormat;
            const started = Date.now();
            tempDir = await mkdtemp(path.join(os.tmpdir(), "ic-upscale-"));
            const inputPath = path.join(tempDir, `input.${inputExtension}`);
            const outputPath = path.join(tempDir, `output.${outputFormat}`);
            await writeFile(inputPath, input);
            if (aborted || signal.aborted) throw new UpscaleError("ABORTED");
            if (this.closed) throw new UpscaleError("ABORTED");

            const args = ["-i", inputPath, "-o", outputPath, "-s", String(params.scale), "-m", engine.modelsDir, "-n", params.model, "-f", outputFormat];
            let stderr = "";
            const child = spawn(engine.binary, args, { cwd: tempDir, stdio: ["ignore", "pipe", "pipe"] });
            this.child = child;
            child.stdout?.resume();
            child.stderr?.setEncoding("utf8");
            child.stderr?.on("data", (chunk: string) => {
                stderr = (stderr + chunk).slice(-MAX_STDERR_CHARS);
            });
            abortListener = () => {
                aborted = true;
                child.kill("SIGKILL");
            };
            if (signal.aborted) abortListener();
            else signal.addEventListener("abort", abortListener, { once: true });
            const timer = setTimeout(() => {
                timedOut = true;
                child.kill("SIGKILL");
            }, timeoutMs);
            let exitCode: number | null;
            let spawnError: Error | undefined;
            try {
                const completion = Promise.withResolvers<{ code: number | null }>();
                let settled = false;
                const finish = (code: number | null) => {
                    if (settled) return;
                    settled = true;
                    completion.resolve({ code });
                };
                child.once("error", (error) => {
                    spawnError = error;
                    finish(null);
                });
                child.once("close", (code) => finish(code));
                exitCode = (await completion.promise).code;
            } finally {
                clearTimeout(timer);
            }
            if (aborted) throw new UpscaleError("ABORTED");
            if (spawnError) throw new UpscaleError("FAILED", "The Upscayl binary could not be started.");
            if (timedOut) throw new UpscaleError("TIMEOUT");
            if (exitCode === 255 || /vkCreateInstance failed|Invalid GPU Device|Vulkan.*(?:not supported|unavailable)/i.test(stderr)) throw new UpscaleError("VULKAN_UNAVAILABLE");
            if (/find_blob_index_by_name|blob.*(?:not found|failed)|model.*(?:not found|missing)/i.test(stderr)) throw new UpscaleError("MODEL_MISSING");
            if (exitCode !== 0) throw new UpscaleError("FAILED", `Upscaling failed${exitCode !== null ? ` (exit code ${exitCode})` : ""}.`);
            if (/Error|failed/.test(stderr)) throw new UpscaleError("FAILED");

            let output: Buffer;
            try {
                output = await readFile(outputPath);
            } catch {
                throw new UpscaleError("FAILED", "Upscaling produced no output image.");
            }
            if (output.length < MIN_OUTPUT_BYTES) throw new UpscaleError("FAILED", "Upscaling produced an invalid output image.");
            const expectedFormat: ImageFormat = outputFormat;
            if (sniffFormat(output) !== expectedFormat) throw new UpscaleError("FAILED", "Upscaling produced an output image in an unexpected format.");
            const outputDimensions = imageDimensions(output, expectedFormat);
            if (!outputDimensions || outputDimensions.width !== expectedWidth || outputDimensions.height !== expectedHeight) {
                throw new UpscaleError("FAILED", "Upscaling produced an output image with unexpected dimensions.");
            }
            const contentType = outputFormat === "png" ? "image/png" : "image/webp";
            return {
                data: output,
                format: outputFormat,
                contentType,
                width: outputDimensions.width,
                height: outputDimensions.height,
                durationMs: Date.now() - started,
                model: params.model,
            };
        } finally {
            if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => {});
            if (abortListener) signal.removeEventListener("abort", abortListener);
            this.child = undefined;
            this.busy = false;
            this.activeDone = undefined;
            done.resolve();
        }
    }
}

function sendError(res: Response, code: UpscaleErrorCode, message: string, status: number) {
    if (res.headersSent || res.writableEnded) return;
    res.status(status).json({ code, message });
}

function errorResponse(res: Response, error: unknown) {
    const failure = error instanceof UpscaleError ? error : new UpscaleError("FAILED");
    if (failure.code === "ABORTED") return;
    sendError(res, failure.code, failure.message, statusForCode(failure.code));
}

function parseScale(value: unknown): 2 | 4 {
    if (value === undefined) return 4;
    if (value === "2" || value === "4") return Number(value) as 2 | 4;
    throw new UpscaleError("FAILED", "Scale must be 2 or 4.");
}

function parseOutputFormat(value: unknown): "png" | "webp" {
    if (value === undefined || value === "png") return "png";
    if (value === "webp") return "webp";
    throw new UpscaleError("UNSUPPORTED_FORMAT", "Format must be png or webp.");
}

/**
 * Mounts GET /api/tools/upscale/status and POST /api/tools/upscale?model=<id>&scale=2|4&format=png|webp.
 * The POST route expects the raw image bytes as body; errors return { code, message }.
 */
export function mountUpscale(app: Express, service: UpscaleService = new UpscaleService()) {
    app.get("/api/tools/upscale/status", async (_req, res) => {
        try {
            res.json(await service.status());
        } catch {
            sendError(res, "FAILED", errorMessages.FAILED, 500);
        }
    });

    const rawBody = express.raw({ type: () => true, limit: UPSCALE_LIMITS.maxInputBytes });
    app.post("/api/tools/upscale", (req: Request, res: Response, next: NextFunction) => {
        const contentType = normalizeContentType(req.headers["content-type"]);
        const inputFormat = inputFormatFromContentType(contentType);
        if (!inputFormat) return sendError(res, "UNSUPPORTED_FORMAT", "Content-Type must be image/png, image/jpeg or image/webp.", 415);
        const model = typeof req.query.model === "string" ? req.query.model : "";
        if (!MODEL_ID_PATTERN.test(model)) return sendError(res, "MODEL_MISSING", "A valid model query parameter is required.", 400);
        let scale: 2 | 4;
        let outputFormat: "png" | "webp";
        try {
            scale = parseScale(req.query.scale);
            outputFormat = parseOutputFormat(req.query.format);
        } catch (error) {
            const failure = error as UpscaleError;
            return sendError(res, failure.code, failure.message, 400);
        }
        rawBody(req, res, (error?: unknown) => {
            if (error) {
                const failure = error as { type?: string; status?: number };
                if (failure?.type === "entity.too.large" || failure?.status === 413) {
                    return sendError(res, "TOO_LARGE", "The image exceeds the 25 MB upload limit for AI upscaling.", 413);
                }
                if (failure?.status === 400) return sendError(res, "UNSUPPORTED_FORMAT", "The image body could not be read.", 400);
                return next(error);
            }
            if (!Buffer.isBuffer(req.body)) return sendError(res, "FAILED", "An image body is required.", 400);
            const signal = requestSignal(res);
            void service.run(req.body, { inputFormat, model, scale, outputFormat, signal }).then((result) => {
                if (signal.aborted || res.headersSent || res.writableEnded) return;
                res.status(200);
                res.setHeader("Content-Type", result.contentType);
                res.setHeader("Content-Length", String(result.data.length));
                res.setHeader("Cache-Control", "no-store");
                res.setHeader("X-Upscale-Engine", "upscayl-ncnn");
                res.setHeader("X-Upscale-Model", result.model);
                res.setHeader("X-Upscale-Duration-Ms", String(result.durationMs));
                res.setHeader("X-Upscale-Width", String(result.width));
                res.setHeader("X-Upscale-Height", String(result.height));
                res.end(result.data);
            }).catch((error: unknown) => {
                if (signal.aborted) return;
                errorResponse(res, error);
            });
        });
    });
}
