export type SketchPointerDownResult = { accept: boolean; cancelPointerId?: number };

export type SketchPointerGate = {
    down(pointerId: number, pointerType: string): SketchPointerDownResult;
    move(pointerId: number): boolean;
    up(pointerId: number): boolean;
    cancel(pointerId: number): boolean;
    reset(): void;
    activePointerId(): number | null;
    penActive(): boolean;
};

/** Single-pointer gate: one active pointer, pen wins over touch/mouse, second touch or pen is ignored. */
export function createSketchPointerGate(): SketchPointerGate {
    let active: { id: number; pen: boolean } | null = null;

    const release = (pointerId: number): boolean => {
        if (!active || active.id !== pointerId) return false;
        active = null;
        return true;
    };

    return {
        down(pointerId, pointerType) {
            const isPen = pointerType.trim().toLowerCase() === "pen";
            if (active) {
                if (isPen && !active.pen) {
                    const cancelPointerId = active.id;
                    active = { id: pointerId, pen: true };
                    return { accept: true, cancelPointerId };
                }
                return { accept: false };
            }
            active = { id: pointerId, pen: isPen };
            return { accept: true };
        },
        move(pointerId) {
            return active !== null && active.id === pointerId;
        },
        up: release,
        cancel: release,
        reset() {
            active = null;
        },
        activePointerId() {
            return active ? active.id : null;
        },
        penActive() {
            return active !== null && active.pen;
        },
    };
}
