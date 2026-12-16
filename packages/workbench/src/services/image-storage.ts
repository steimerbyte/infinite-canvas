import { network } from "@workbench/services/network/runtime";
import { storedAssetFromUrl } from "@workbench/lib/media-source";
import { storage } from "@workbench/services/storage/runtime";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { nanoid } from "nanoid";
import { createImageThumbnail } from "@workbench/lib/image-thumbnail";
import type { SchedulerPriority } from "@workbench/lib/canvas/rendering/scheduler";
import { ByteLruCache } from "../lib/canvas/rendering/lru";

export type UploadedImage = {
    url: string;
    storageKey?: string;
    width: number;
    height: number;
    bytes: number;
    mimeType: string;
};

const PREVIEW_URL_CACHE_ENTRIES = 64;
const previewUrlLru = new ByteLruCache<string, string>({
    maxEntries: PREVIEW_URL_CACHE_ENTRIES,
    onEvict: (url) => URL.revokeObjectURL(url),
});
const previewListeners = new Set<() => void>();
const previewKeyListeners = new Map<string, Set<() => void>>();
const previewRevisions = new Map<string, number>();
let previewRevision = 0;

type PreviewFlight = { controller: AbortController; waiters: number; promise: Promise<string | undefined> };
const previewFlights = new Map<string, PreviewFlight>();

function notifyPreview(storageKey: string) {
    previewRevision += 1;
    previewRevisions.set(storageKey, (previewRevisions.get(storageKey) ?? 0) + 1);
    for (const listener of [...previewListeners]) listener();
    const listeners = previewKeyListeners.get(storageKey);
    if (listeners) for (const listener of [...listeners]) listener();
}
const IMAGE_DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const IMAGE_REMOTE_LOAD_TIMEOUT_MS = 10 * 60_000;
const IMAGE_DECODE_TIMEOUT_MS = 10_000;
const IMAGE_RESPONSE_ERROR = "ImageResponseError";
const IMAGE_TIMEOUT_ERROR = "ImageTimeoutError";

type ImageReadOptions = { signal?: AbortSignal };

export async function readImageBlob(storageKey: string | undefined, url: string | undefined, options?: ImageReadOptions): Promise<Blob> {
    throwIfAborted(options?.signal);
    if (!storageKey && !url) throw new PluginError("PLUGIN_NOT_FOUND");
    let blob: Blob | null;
    try { blob = storageKey ? await storage.images.getItem<Blob>(storageKey) : await fetchImageBlob(url!, options); }
    finally { throwIfAborted(options?.signal); }
    if (!blob) throw new PluginError("PLUGIN_NOT_FOUND");
    return blob;
}

/** Read the untouched original blob for an image storage key (used by the editor stage and mid-tier generation). */
export async function readOriginalBlob(storageKey: string, signal?: AbortSignal): Promise<Blob> {
    throwIfAborted(signal);
    const blob = await storage.images.getItem<Blob>(storageKey);
    throwIfAborted(signal);
    if (!blob) throw new PluginError("PLUGIN_NOT_FOUND");
    return blob;
}

export async function resolveImageInput(input: string | Blob, options?: ImageReadOptions): Promise<{ blob: Blob } | { storageKey: string; url: string } | { external: UploadedImage }> {
    throwIfAborted(options?.signal);
    if (typeof input !== "string") return { blob: input };
    const asset = storedAssetFromUrl(input);
    if (asset?.collection === "images") return { storageKey: asset.key, url: input };
    try {
        return { blob: await fetchImageBlob(input, options) };
    } catch (error) {
        if (options?.signal?.aborted || isNamedError(error, IMAGE_RESPONSE_ERROR) || isNamedError(error, IMAGE_TIMEOUT_ERROR) || !/^https?:\/\//i.test(input)) throw error;
        const meta = await loadImageMeta(input, options, IMAGE_REMOTE_LOAD_TIMEOUT_MS);
        if (!meta) throw error;
        return { external: { url: input, width: meta.width, height: meta.height, bytes: 0, mimeType: "" } };
    }
}

/** Already-saved images reuse their original key; other content is written under a new key with a thumbnail. */
export async function uploadImage(input: string | Blob, options?: ImageReadOptions): Promise<UploadedImage> {
    const result = await resolveImageInput(input, options);
    throwIfAborted(options?.signal);
    if ("external" in result) return result.external;
    const blob = "blob" in result ? result.blob : await readImageBlob(result.storageKey, undefined, options);
    const size = await imageBlobDimensions(blob, options?.signal);
    const storageKey = "storageKey" in result ? result.storageKey : await saveImageBlob(blob);
    return { url: URL.createObjectURL(blob), storageKey, width: size.width, height: size.height, bytes: blob.size, mimeType: blob.type.startsWith("image/") ? blob.type : "" };
}

export type SaveImageBlobOptions = { priority?: SchedulerPriority; signal?: AbortSignal };

/** The original image is written under a new key and never overwritten; the thumbnail is saved under the same key (worker by default). */
export async function saveImageBlob(blob: Blob, options: SaveImageBlobOptions = {}) {
    const storageKey = `image:${nanoid()}`;
    await storage.images.setItem(storageKey, blob);
    await createImageThumbnail(blob, undefined, { priority: options.priority ?? "background", signal: options.signal }).then((thumbnail) => thumbnail && storage.previews.setItem(storageKey, thumbnail)).catch((error) => console.error("[images] thumbnail", error));
    return storageKey;
}

export async function imageBlobDimensions(blob: Blob, signal?: AbortSignal) {
    const url = URL.createObjectURL(blob);
    try {
        const meta = await loadImageMeta(url, { signal });
        if (!meta) throw new Error("Failed to read image");
        return meta;
    } finally { URL.revokeObjectURL(url); }
}

export async function fetchImageBlob(url: string, options?: ImageReadOptions) {
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    if (options?.signal?.aborted) abort();
    else options?.signal?.addEventListener("abort", abort, { once: true });
    const timer = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, IMAGE_DOWNLOAD_TIMEOUT_MS);
    try {
        const response = await fetch(network.url(url), { signal: controller.signal });
        if (!response.ok) throw namedError(IMAGE_RESPONSE_ERROR);
        return await response.blob();
    } catch (error) {
        if (timedOut) throw namedError(IMAGE_TIMEOUT_ERROR);
        if (options?.signal?.aborted) throw abortReason(options.signal);
        throw error;
    } finally {
        window.clearTimeout(timer);
        options?.signal?.removeEventListener("abort", abort);
    }
}

function loadImageMeta(url: string, options?: ImageReadOptions, timeoutMs = IMAGE_DECODE_TIMEOUT_MS) {
    return new Promise<{ width: number; height: number } | null>((resolve, reject) => {
        if (options?.signal?.aborted) return reject(abortReason(options.signal));
        const image = new Image();
        let settled = false;
        const finish = (value: { width: number; height: number } | null) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            options?.signal?.removeEventListener("abort", abort);
            image.onload = null;
            image.onerror = null;
            resolve(value);
        };
        const abort = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            image.onload = null;
            image.onerror = null;
            reject(abortReason(options!.signal!));
        };
        const timer = window.setTimeout(() => finish(null), timeoutMs);
        options?.signal?.addEventListener("abort", abort, { once: true });
        image.onload = () => finish(image.naturalWidth && image.naturalHeight ? { width: image.naturalWidth, height: image.naturalHeight } : null);
        image.onerror = () => finish(null);
        image.src = url;
    });
}

function namedError(name: string) {
    const error = new Error("Failed to read image");
    error.name = name;
    return error;
}

function isNamedError(error: unknown, name: string) {
    return error instanceof Error && error.name === name;
}

function abortReason(signal: AbortSignal) {
    return signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError");
}

function throwIfAborted(signal?: AbortSignal) {
    if (signal?.aborted) throw abortReason(signal);
}

export async function getImageBlob(storageKey: string) {
    return storage.images.getItem<Blob>(storageKey);
}

export function previewUrlFor(storageKey?: string) {
    return storageKey ? previewUrlLru.peek(storageKey) : undefined;
}

// Notify the UI when thumbnail loading completes.
export function subscribeImagePreviews(listener: () => void) {
    previewListeners.add(listener);
    return () => { previewListeners.delete(listener); };
}

/** Per-key subscription: only the affected node re-renders when its preview changes or is evicted. */
export function subscribeImagePreview(storageKey: string | undefined, listener: () => void) {
    if (!storageKey) return () => {};
    let listeners = previewKeyListeners.get(storageKey);
    if (!listeners) {
        listeners = new Set();
        previewKeyListeners.set(storageKey, listeners);
    }
    listeners.add(listener);
    return () => {
        const current = previewKeyListeners.get(storageKey);
        if (!current) return;
        current.delete(listener);
        if (current.size === 0) previewKeyListeners.delete(storageKey);
    };
}

export function getImagePreviewRevision() {
    return previewRevision;
}

export function getImagePreviewRevisionFor(storageKey?: string) {
    return storageKey ? previewRevisions.get(storageKey) ?? 0 : 0;
}

export function readImagePreview(storageKey: string) {
    return storage.previews.getItem<Blob>(storageKey);
}

async function buildPreviewUrl(storageKey: string, signal: AbortSignal) {
    throwIfAborted(signal);
    let preview = await storage.previews.getItem<Blob>(storageKey);
    throwIfAborted(signal);
    if (!preview) {
        const original = await storage.images.getItem<Blob>(storageKey);
        throwIfAborted(signal);
        preview = original && await createImageThumbnail(original, undefined, { priority: "background", signal }).catch(() => undefined) || null;
        throwIfAborted(signal);
        if (!preview) return undefined;
        await storage.previews.setItem(storageKey, preview);
        throwIfAborted(signal);
    }
    const existing = previewUrlFor(storageKey);
    if (existing) {
        previewUrlLru.touch(storageKey);
        return existing;
    }
    const url = URL.createObjectURL(preview);
    if (signal.aborted) {
        URL.revokeObjectURL(url);
        throw abortReason(signal);
    }
    const evicted = previewUrlLru.set(storageKey, url);
    notifyPreview(storageKey);
    for (const key of evicted) if (key !== storageKey) notifyPreview(key);
    return url;
}

/** Read a thumbnail; if missing, build one once from the original so images imported elsewhere can also be displayed. */
export async function loadImagePreview(storageKey?: string, options?: ImageReadOptions) {
    if (!storageKey) return undefined;
    const signal = options?.signal;
    throwIfAborted(signal);
    const cached = previewUrlFor(storageKey);
    if (cached) {
        previewUrlLru.touch(storageKey);
        return cached;
    }
    let flight = previewFlights.get(storageKey);
    if (!flight) {
        const controller = new AbortController();
        const created: PreviewFlight = { controller, waiters: 0, promise: Promise.resolve(undefined) };
        created.promise = buildPreviewUrl(storageKey, controller.signal).finally(() => {
            if (previewFlights.get(storageKey) === created) previewFlights.delete(storageKey);
        });
        created.promise.catch(() => {});
        flight = created;
        previewFlights.set(storageKey, flight);
    }
    flight.waiters += 1;
    const activeFlight = flight;
    return new Promise<string | undefined>((resolve, reject) => {
        let settled = false;
        const finish = () => {
            if (settled) return true;
            settled = true;
            signal?.removeEventListener("abort", onAbort);
            activeFlight.waiters = Math.max(0, activeFlight.waiters - 1);
            return false;
        };
        const onAbort = () => {
            if (finish()) return;
            if (activeFlight.waiters === 0) {
                activeFlight.controller.abort(abortReason(signal!));
                if (previewFlights.get(storageKey) === activeFlight) previewFlights.delete(storageKey);
            }
            reject(abortReason(signal!));
        };
        if (signal) {
            if (signal.aborted) return onAbort();
            signal.addEventListener("abort", onAbort, { once: true });
        }
        activeFlight.promise.then(
            (url) => { if (!finish()) resolve(url); },
            (error) => { if (!finish()) reject(error); },
        );
    });
}

export async function imageToDataUrl(image: { url?: string; dataUrl?: string; storageKey?: string }, options?: ImageReadOptions) {
    throwIfAborted(options?.signal);
    const url = image.dataUrl || image.url;
    if (!image.storageKey && url?.startsWith("data:")) return url;
    const blob = await readImageBlob(image.storageKey, url, options);
    const dataUrl = await blobToDataUrl(blob);
    throwIfAborted(options?.signal);
    return dataUrl;
}

export function blobToDataUrl(blob: Blob) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Failed to read image"));
        reader.readAsDataURL(blob);
    });
}
