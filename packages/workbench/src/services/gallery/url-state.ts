import type { GallerySort } from "@infinite-canvas/shared/gallery";

export type HomeMode = "create" | "canvas" | "gallery";

export const HOME_MODES: readonly HomeMode[] = ["create", "canvas", "gallery"];
export const HOME_MODE_DEFAULT: HomeMode = "create";
export const GALLERY_PROJECT_ALL = "all";
export const GALLERY_PROJECT_CREATE = "create";
export const GALLERY_PROJECT_UNASSIGNED = "unassigned";
export const GALLERY_ORIGIN_ALL = "all";
export const GALLERY_SORT_DEFAULT: GallerySort = "newest";

/** UI origin filter; `unknown` items stay visible under `all` and are not offered as a separate filter. */
export type GalleryOriginFilter = "all" | "generated" | "uploaded";

export interface HomeSearchState {
    mode: HomeMode;
    /** Trimmed search string; empty means no text filter. */
    query: string;
    /** "all", "create", "unassigned", or a canvas project id. */
    project: string;
    origin: GalleryOriginFilter;
    sort: GallerySort;
}

export type HomeSearchPatch = Partial<HomeSearchState>;
export type SearchUpdateOptions = { replace?: boolean };

/** Query keys owned by the Home page; every other parameter is preserved verbatim. */
export const HOME_QUERY_KEYS = ["view", "q", "project", "origin", "sort"] as const;

function normalizeMode(value: unknown): HomeMode {
    return value === "canvas" || value === "gallery" ? value : HOME_MODE_DEFAULT;
}

function normalizeQuery(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function normalizeProject(value: unknown): string {
    if (typeof value !== "string") return GALLERY_PROJECT_ALL;
    const trimmed = value.trim();
    return trimmed.length === 0 || trimmed === GALLERY_PROJECT_ALL ? GALLERY_PROJECT_ALL : trimmed;
}

function normalizeOrigin(value: unknown): GalleryOriginFilter {
    return value === "generated" || value === "uploaded" ? value : GALLERY_ORIGIN_ALL;
}

function normalizeSort(value: unknown): GallerySort {
    return value === "oldest" ? "oldest" : GALLERY_SORT_DEFAULT;
}

function toParams(input: URLSearchParams | string): URLSearchParams {
    return typeof input === "string" ? new URLSearchParams(input) : input;
}

export function normalizeHomeSearch(state: HomeSearchState): HomeSearchState {
    return {
        mode: normalizeMode(state.mode),
        query: normalizeQuery(state.query),
        project: normalizeProject(state.project),
        origin: normalizeOrigin(state.origin),
        sort: normalizeSort(state.sort),
    };
}

export function parseHomeSearch(input: URLSearchParams | string): HomeSearchState {
    const params = toParams(input);
    return normalizeHomeSearch({
        mode: (params.get("view") ?? HOME_MODE_DEFAULT) as HomeMode,
        query: params.get("q") ?? "",
        project: params.get("project") ?? GALLERY_PROJECT_ALL,
        origin: (params.get("origin") ?? GALLERY_ORIGIN_ALL) as GalleryOriginFilter,
        sort: (params.get("sort") ?? GALLERY_SORT_DEFAULT) as GallerySort,
    });
}

/**
 * Applies a patch to the URL search params while keeping unknown params intact.
 * Defaults are omitted (`view=create`, empty `q`, `project=all`, `origin=all`, `sort=newest`).
 */
export function updateHomeSearch(current: URLSearchParams | string, patch: HomeSearchPatch): URLSearchParams {
    const base = toParams(current);
    const next = new URLSearchParams(base);
    const merged = normalizeHomeSearch({ ...parseHomeSearch(base), ...patch });

    if (merged.mode === HOME_MODE_DEFAULT) next.delete("view");
    else next.set("view", merged.mode);

    if (merged.query) next.set("q", merged.query);
    else next.delete("q");

    if (merged.project === GALLERY_PROJECT_ALL) next.delete("project");
    else next.set("project", merged.project);

    if (merged.origin === GALLERY_ORIGIN_ALL) next.delete("origin");
    else next.set("origin", merged.origin);

    if (merged.sort === GALLERY_SORT_DEFAULT) next.delete("sort");
    else next.set("sort", merged.sort);

    return next;
}

export function hasActiveGalleryFilters(state: Pick<HomeSearchState, "query" | "project" | "origin">): boolean {
    return normalizeQuery(state.query).length > 0
        || normalizeProject(state.project) !== GALLERY_PROJECT_ALL
        || normalizeOrigin(state.origin) !== GALLERY_ORIGIN_ALL;
}

export interface GalleryApiQueryInput {
    limit?: number;
    cursor?: string | null;
    q?: string | null;
    project?: string | null;
    origin?: GalleryOriginFilter | "unknown" | null;
    sort?: GallerySort;
}

/** Builds `/api/gallery` query parameters, omitting absent values and server defaults. */
export function buildGalleryApiSearch(query: GalleryApiQueryInput): string {
    const params = new URLSearchParams();
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    const cursor = query.cursor?.trim();
    if (cursor) params.set("cursor", cursor);
    const q = query.q?.trim();
    if (q) params.set("q", q);
    const project = query.project?.trim();
    if (project && project !== GALLERY_PROJECT_ALL) params.set("project", project);
    const origin = query.origin?.trim();
    if (origin && origin !== GALLERY_ORIGIN_ALL) params.set("origin", origin);
    if (normalizeSort(query.sort) === "oldest") params.set("sort", "oldest");
    return params.toString();
}
