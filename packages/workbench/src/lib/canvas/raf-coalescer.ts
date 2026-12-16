export type RafCoalescerOptions<T> = {
    commit: (value: T) => void;
    schedule?: (callback: () => void) => number;
    cancel?: (handle: number) => void;
    equals?: (a: T, b: T) => boolean;
};

export type RafCoalescer<T> = {
    push: (value: T) => void;
    flush: () => void;
    cancel: () => void;
    peek: () => T | undefined;
    isPending: () => boolean;
};

function defaultSchedule(callback: () => void): number {
    if (typeof requestAnimationFrame === "function" && typeof cancelAnimationFrame === "function") return requestAnimationFrame(callback);
    return setTimeout(callback, 16) as unknown as number;
}

function defaultCancel(handle: number): void {
    if (typeof requestAnimationFrame === "function" && typeof cancelAnimationFrame === "function") cancelAnimationFrame(handle);
    else clearTimeout(handle);
}

/**
 * Holds the latest value pushed during an animation frame and commits it at most once per frame.
 * Values pushed after the scheduled frame has started are queued for the next frame. DOM-free:
 * the scheduler is injectable, and falls back to setTimeout when requestAnimationFrame is absent.
 */
export function createRafCoalescer<T>({ commit, schedule, cancel: cancelFrame, equals = Object.is }: RafCoalescerOptions<T>): RafCoalescer<T> {
    const scheduleFrame = schedule ?? defaultSchedule;
    const cancelScheduled = cancelFrame ?? defaultCancel;
    let hasPending = false;
    let pendingValue: T | undefined;
    let scheduled = false;
    let frameHandle: number | null = null;
    let generation = 0;

    const flush = () => {
        if (!hasPending) return;
        const value = pendingValue as T;
        hasPending = false;
        pendingValue = undefined;
        if (scheduled) {
            scheduled = false;
            generation++;
            const handle = frameHandle;
            frameHandle = null;
            if (handle !== null) cancelScheduled(handle);
        }
        commit(value);
    };

    const cancel = () => {
        hasPending = false;
        pendingValue = undefined;
        if (!scheduled) return;
        scheduled = false;
        generation++;
        const handle = frameHandle;
        frameHandle = null;
        if (handle !== null) cancelScheduled(handle);
    };

    const requestCommit = () => {
        scheduled = true;
        const token = ++generation;
        const handle = scheduleFrame(() => {
            if (!scheduled || token !== generation) return;
            scheduled = false;
            frameHandle = null;
            flush();
        });
        // A synchronous scheduler may already have run (and possibly replaced) this frame.
        if (scheduled && token === generation) frameHandle = handle;
    };

    const push = (value: T) => {
        if (hasPending && equals(pendingValue as T, value)) return;
        pendingValue = value;
        hasPending = true;
        if (!scheduled) requestCommit();
    };

    return {
        push,
        flush,
        cancel,
        peek: () => (hasPending ? (pendingValue as T) : undefined),
        isPending: () => hasPending,
    };
}

export type WheelViewport = { x: number; y: number; k: number };

export const MIN_VIEWPORT_SCALE = 0.05;
export const MAX_VIEWPORT_SCALE = 5;

/**
 * Applies one wheel delta to a viewport using the mouse position as the zoom anchor.
 * Returns the same viewport reference when the clamped scale does not change, so callers can skip no-op commits.
 */
export function applyWheelZoom(viewport: WheelViewport, deltaY: number, mouseX: number, mouseY: number): WheelViewport {
    const delta = -deltaY;
    const factor = Math.pow(1.1, delta / 100);
    const k = Math.min(Math.max(viewport.k * factor, MIN_VIEWPORT_SCALE), MAX_VIEWPORT_SCALE);
    if (k === viewport.k) return viewport;

    const worldX = (mouseX - viewport.x) / viewport.k;
    const worldY = (mouseY - viewport.y) / viewport.k;
    return {
        x: mouseX - worldX * k,
        y: mouseY - worldY * k,
        k,
    };
}
