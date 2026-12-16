import { nanoid } from "nanoid";
import { LutParseError, MAX_LUT_FILE_BYTES, parseCubeLut, type Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";
import type { CanvasLutReference } from "@infinite-canvas/shared/canvas/schema/canvas";
import { storage } from "@workbench/services/storage/runtime";
import { getPresetLut } from "./presets";

export type LutLibraryEntry = { key: string; name: string; size: number; bytes: number; createdAt: string };

export const LUT_LIBRARY_STORAGE_KEY = "luts";
const PLUGIN_ID = "builtin";
const lutCache = new Map<string, Promise<Lut3D>>();

export function lutReferenceKey(ref: CanvasLutReference | undefined) {
    if (!ref) return "none";
    return ref.kind === "preset" ? `preset:${ref.preset ?? ""}` : `file:${ref.key ?? ""}`;
}

export async function listImportedLuts(): Promise<LutLibraryEntry[]> {
    const raw = await storage.pluginData(PLUGIN_ID).getItem<unknown>(LUT_LIBRARY_STORAGE_KEY);
    if (!Array.isArray(raw)) return [];
    return raw.filter((item): item is LutLibraryEntry => {
        if (!item || typeof item !== "object") return false;
        const entry = item as Record<string, unknown>;
        return typeof entry.key === "string" && typeof entry.name === "string" && typeof entry.size === "number" && typeof entry.bytes === "number" && typeof entry.createdAt === "string";
    });
}

export async function importLutFile(file: File, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (file.size > MAX_LUT_FILE_BYTES) throw new LutParseError("LUT_TOO_LARGE", "LUT file is too large. The maximum size is 8 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal?.throwIfAborted();
    const parsed = parseCubeLut(bytes);
    signal?.throwIfAborted();
    const key = `lut:${nanoid()}`;
    await storage.pluginFiles(PLUGIN_ID).setItem(key, new Blob([bytes], { type: "text/plain" }));
    if (signal?.aborted) {
        await storage.pluginFiles(PLUGIN_ID).removeItem(key).catch(() => {});
        signal.throwIfAborted();
    }
    const entry: LutLibraryEntry = { key, name: file.name || "Imported LUT", size: parsed.size, bytes: bytes.byteLength, createdAt: new Date().toISOString() };
    const entries = [entry, ...(await listImportedLuts()).filter((item) => item.key !== key)];
    await storage.pluginData(PLUGIN_ID).setItem(LUT_LIBRARY_STORAGE_KEY, entries);
    signal?.throwIfAborted();
    lutCache.set(`file:${key}`, Promise.resolve(parsed));
    const lut: CanvasLutReference = { kind: "file", key, name: entry.name, size: entry.size };
    return { lut, entry, entries };
}

async function createLut(ref: CanvasLutReference): Promise<Lut3D> {
    if (ref.kind === "preset") {
        if (!ref.preset) throw new LutParseError("LUT_INVALID_HEADER", "LUT preset is missing.");
        return getPresetLut(ref.preset);
    }
    if (!ref.key) throw new LutParseError("LUT_INVALID_HEADER", "LUT file reference is missing.");
    const blob = await storage.pluginFiles(PLUGIN_ID).getItem<Blob>(ref.key);
    if (!blob) throw new LutParseError("LUT_DATA_INVALID", "The selected LUT file is missing. Import it again.");
    if (blob.size > MAX_LUT_FILE_BYTES) throw new LutParseError("LUT_TOO_LARGE", "LUT file is too large. The maximum size is 8 MB.");
    return parseCubeLut(new Uint8Array(await blob.arrayBuffer()));
}

export async function resolveLutReference(ref: CanvasLutReference, signal?: AbortSignal): Promise<Lut3D> {
    signal?.throwIfAborted();
    const cacheKey = lutReferenceKey(ref);
    let promise = lutCache.get(cacheKey);
    if (!promise) {
        promise = createLut(ref);
        lutCache.set(cacheKey, promise);
        promise.catch(() => { if (lutCache.get(cacheKey) === promise) lutCache.delete(cacheKey); });
    }
    try {
        return await promise;
    } finally {
        signal?.throwIfAborted();
    }
}
