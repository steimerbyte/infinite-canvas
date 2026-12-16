import type { RenderMetricsEvent } from "./types";

export type RenderingMetricsSnapshot = {
    enabled: boolean;
    counters: {
        previewReady: number;
        upgradeStart: number;
        upgradeReady: number;
        upgradeFailed: number;
        upgradeEvicted: number;
        cacheHits: number;
        longTasks: number;
    };
    maxLongTaskMs: number;
    lastUpgradeMs: number | null;
    events: RenderMetricsEvent[];
};

const MAX_EVENTS = 100;
const STORAGE_KEY = "infinite-canvas:rendering-metrics";

let enabledCache: boolean | undefined;
let longTaskObserver: PerformanceObserver | undefined;
let debugInstalled = false;

const counters: RenderingMetricsSnapshot["counters"] = {
    previewReady: 0,
    upgradeStart: 0,
    upgradeReady: 0,
    upgradeFailed: 0,
    upgradeEvicted: 0,
    cacheHits: 0,
    longTasks: 0,
};
let maxLongTaskMs = 0;
let lastUpgradeMs: number | null = null;
const events: RenderMetricsEvent[] = [];

export function isRenderingMetricsEnabled() {
    if (enabledCache !== undefined) return enabledCache;
    enabledCache = detectEnabled();
    if (enabledCache) installLongTaskObserver();
    return enabledCache;
}

function detectEnabled() {
    if (typeof window === "undefined") return false;
    try {
        const stored = window.localStorage?.getItem(STORAGE_KEY);
        if (stored && stored !== "0" && stored !== "false") return true;
    } catch { /* storage can be blocked */ }
    try {
        const params = new URLSearchParams(window.location?.search ?? "");
        if (params.has("rendering-metrics")) return params.get("rendering-metrics") !== "0" && params.get("rendering-metrics") !== "false";
        if (params.get("renderingMetrics") === "1") return true;
    } catch { /* ignore malformed location */ }
    return false;
}

function performanceGuard() {
    return typeof performance !== "undefined" && typeof performance.mark === "function" ? performance : undefined;
}

function installLongTaskObserver() {
    if (longTaskObserver || typeof PerformanceObserver === "undefined") return;
    try {
        longTaskObserver = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                counters.longTasks += 1;
                if (entry.duration > maxLongTaskMs) maxLongTaskMs = entry.duration;
            }
        });
        longTaskObserver.observe({ type: "longtask", buffered: true });
    } catch { /* not supported in this browser */ }
}

export function recordRenderingMetric(event: Omit<RenderMetricsEvent, "ts"> & { ts?: number }) {
    const full: RenderMetricsEvent = { ...event, ts: event.ts ?? Date.now() };
    switch (full.type) {
        case "preview-ready":
            counters.previewReady += 1;
            break;
        case "upgrade-start":
            counters.upgradeStart += 1;
            break;
        case "upgrade-ready":
            counters.upgradeReady += 1;
            if (typeof full.durationMs === "number") lastUpgradeMs = full.durationMs;
            break;
        case "upgrade-failed":
            counters.upgradeFailed += 1;
            break;
        case "upgrade-evicted":
            counters.upgradeEvicted += 1;
            break;
        case "upgrade-aborted":
            break;
    }
    if (!isRenderingMetricsEnabled()) return;
    events.push(full);
    if (events.length > MAX_EVENTS) events.shift();
    const perf = performanceGuard();
    if (perf) {
        try {
            perf.mark(`canvas-rendering:${full.type}`);
            if (full.type === "upgrade-ready" && full.durationMs !== undefined && typeof perf.measure === "function") {
                perf.measure("canvas-rendering:upgrade", { start: full.ts - full.durationMs, duration: full.durationMs });
            }
        } catch { /* marks are best-effort */ }
    }
}

export function recordCacheHit() {
    counters.cacheHits += 1;
}

export function getRenderingMetrics(): RenderingMetricsSnapshot {
    return {
        enabled: isRenderingMetricsEnabled(),
        counters: { ...counters },
        maxLongTaskMs,
        lastUpgradeMs,
        events: events.slice(),
    };
}

export function resetRenderingMetrics() {
    for (const key of Object.keys(counters) as (keyof typeof counters)[]) counters[key] = 0;
    maxLongTaskMs = 0;
    lastUpgradeMs = null;
    events.length = 0;
}

export type RenderingMetricsDebugApi = {
    getMetrics: typeof getRenderingMetrics;
    reset: typeof resetRenderingMetrics;
};

/** Installs `window.__canvasRenderingMetrics` only when metrics are explicitly opt-in. */
export function initRenderingMetricsDebugApi() {
    if (debugInstalled || typeof window === "undefined") return;
    if (!isRenderingMetricsEnabled()) return;
    debugInstalled = true;
    // Well-known browser global augmented for opt-in rendering diagnostics.
    const debugWindow = window as Window & { __canvasRenderingMetrics?: RenderingMetricsDebugApi };
    debugWindow.__canvasRenderingMetrics = {
        getMetrics: getRenderingMetrics,
        reset: resetRenderingMetrics,
    };
}

/** Test helper only: clears the cached opt-in detection. */
export function __resetMetricsEnabledCacheForTests() {
    enabledCache = undefined;
    debugInstalled = false;
}
