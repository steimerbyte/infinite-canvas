export type ReadonlySnapshot<T> = T extends object ? { readonly [K in keyof T]: ReadonlySnapshot<T[K]> } : T;

const snapshots = new WeakMap<object, object>();

/** Recognizes only snapshots constructed and recursively frozen by this tool; plain shallow-frozen objects are not treated as safe snapshots. */
export function isReadonlySnapshot(value: object) {
    return snapshots.get(value) === value;
}

/**
 * Canvas data is maintained with immutable updates; unchanged branches are reused, and read references held by plugins are isolated.
 */
export function readonlySnapshot<T>(value: T): ReadonlySnapshot<T> {
    if (value === null || typeof value !== "object") return value as ReadonlySnapshot<T>;
    const cached = snapshots.get(value);
    if (cached) return cached as ReadonlySnapshot<T>;
    const snapshot = Object.freeze(Array.isArray(value)
        ? value.map((item) => readonlySnapshot(item))
        : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, readonlySnapshot(item)])));
    snapshots.set(value, snapshot);
    snapshots.set(snapshot, snapshot);
    return snapshot as ReadonlySnapshot<T>;
}
