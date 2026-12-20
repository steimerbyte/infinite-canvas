import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { GALLERY_DEFAULT_LIMIT, type GallerySort } from "@infinite-canvas/shared/gallery";
import { requireGallery } from "../services/gallery/runtime";
import type { GalleryOriginFilter } from "../services/gallery/url-state";
import { mergeGalleryPages } from "../services/gallery/format";

export type UseGeneratedGalleryOptions = {
    q: string;
    project: string;
    origin: GalleryOriginFilter;
    sort: GallerySort;
    limit?: number;
    enabled?: boolean;
};

/**
 * Cursor-paginated gallery query shared by local-app and pure-web builds. The adapter stays interchangeable because
 * both sides normalize, filter, sort and paginate through `@infinite-canvas/shared/gallery`.
 */
export function useGeneratedGallery({ q, project, origin, sort, limit = GALLERY_DEFAULT_LIMIT, enabled = true }: UseGeneratedGalleryOptions) {
    const query = q.trim();
    const projectFilter = project.trim() && project.trim() !== "all" ? project.trim() : null;
    const originFilter = origin === "generated" || origin === "uploaded" ? origin : null;

    const infinite = useInfiniteQuery({
        queryKey: ["gallery", query, projectFilter, originFilter, sort, limit],
        queryFn: ({ pageParam, signal }) => requireGallery().list({
            limit,
            cursor: pageParam,
            q: query || null,
            project: projectFilter,
            origin: originFilter,
            sort,
        }, signal),
        initialPageParam: null as string | null,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        staleTime: 0,
        retry: false,
        enabled,
    });

    const pages = infinite.data?.pages;
    const items = useMemo(() => mergeGalleryPages(pages), [pages]);
    const total = pages?.length ? pages[pages.length - 1].total : 0;

    return { query: infinite, items, total };
}
