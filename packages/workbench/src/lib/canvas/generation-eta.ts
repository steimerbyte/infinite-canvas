import type { CanvasGenerationMode } from "@infinite-canvas/shared/canvas/schema/canvas";

const STORAGE_KEY = "infinite-canvas:generation-durations";
const MAX_HISTORY = 5;
const MIN_DURATION_MS = 500;
const MAX_DURATION_MS = 600_000;

// Starting estimates (ms) used until completed generations have been recorded for a kind.
const DEFAULT_DURATIONS: Record<CanvasGenerationMode, number> = {
    image: 12_000,
    video: 45_000,
    audio: 15_000,
    text: 4_000,
};

const MODES: readonly CanvasGenerationMode[] = ["image", "video", "audio", "text"];

type DurationHistory = Partial<Record<CanvasGenerationMode, number[]>>;

function isGenerationMode(value: unknown): value is CanvasGenerationMode {
    return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

function clampDuration(ms: number) {
    return Math.min(MAX_DURATION_MS, Math.max(MIN_DURATION_MS, ms));
}

function readHistory(): DurationHistory {
    try {
        const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        const record = parsed as Record<string, unknown>;
        const history: DurationHistory = {};
        for (const mode of MODES) {
            const values = record[mode];
            if (!Array.isArray(values)) continue;
            const clean = values
                .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0)
                .map((value) => clampDuration(Math.round(value)))
                .slice(-MAX_HISTORY);
            if (clean.length) history[mode] = clean;
        }
        return history;
    } catch {
        return {};
    }
}

function writeHistory(history: DurationHistory) {
    try {
        globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch {
        // Storage may be missing or blocked; estimates fall back to defaults without throwing.
    }
}

export function readGenerationDurations(kind: CanvasGenerationMode): number[] {
    if (!isGenerationMode(kind)) return [];
    return [...(readHistory()[kind] ?? [])];
}

export function recordGenerationDuration(kind: CanvasGenerationMode, ms: number): void {
    if (!isGenerationMode(kind) || typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return;
    const history = readHistory();
    const values = [...(history[kind] ?? []), clampDuration(Math.round(ms))].slice(-MAX_HISTORY);
    writeHistory({ ...history, [kind]: values });
}

export function estimateGenerationDuration(kind: CanvasGenerationMode): number {
    const values = readGenerationDurations(kind);
    if (!values.length) return DEFAULT_DURATIONS[kind] ?? DEFAULT_DURATIONS.image;
    return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}
