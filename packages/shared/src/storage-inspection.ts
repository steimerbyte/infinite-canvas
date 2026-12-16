export type StorageCategory = {
    /**
     * Stable identifier for the category, independent of actual directory or table names.
     */
    id: string;
    /**
     * User-facing category name.
     */
    label: string;
    /**
     * How content is presented; summary shows usage only and does not allow reading content.
     */
    kind: "records" | "images" | "media" | "summary";
};

export type StorageCategoryUsage = StorageCategory & {
    /**
     * Number of browsable items; for summary categories, the actual number of files or records.
     */
    records: number;
    /**
     * Bytes used by the category.
     */
    bytes: number;
};

export type StorageUsage = {
    /**
     * Measurement scope, distinguishing the browser quota from the disk hosting the workspace.
     */
    scope: "browser" | "workspace";
    /**
     * Sum of usage across all categories; not the same as used space on the underlying disk.
     */
    contentBytes: number;
    /**
     * Used space of the browser site or hosting disk; null if unavailable.
     */
    usedBytes: number | null;
    /**
     * Browser site quota or hosting disk capacity; null if unavailable.
     */
    totalBytes: number | null;
    /**
     * Space available to the current user; null if unavailable.
     */
    availableBytes: number | null;
    /**
     * Category usage and browsable content.
     */
    categories: StorageCategoryUsage[];
};

export type StorageEntry = {
    /**
     * Identifier of the item within its category.
     */
    key: string;
    /**
     * Original file name or content identifier.
     */
    name: string;
    /**
     * Byte size of the file body or record.
     */
    bytes: number;
    /**
     * Media type of the file; null for regular records.
     */
    mimeType: string | null;
};

export const storageCategoryInfo = {
    state: { label: "App data", kind: "records" },
    projects: { label: "Canvas projects", kind: "records" },
    works: { label: "Standalone works", kind: "records" },
    preferences: { label: "Display preferences", kind: "records" },
    images: { label: "Image files", kind: "images" },
    previews: { label: "Image thumbnails", kind: "images" },
    media: { label: "Audio/video files", kind: "media" },
    imageRecords: { label: "Image generation records", kind: "records" },
    videoRecords: { label: "Video records", kind: "records" },
    audioRecords: { label: "Audio records", kind: "records" },
    agentRecords: { label: "Agent records", kind: "records" },
    chats: { label: "Assistant messages", kind: "records" },
    promptCache: { label: "Prompt cache", kind: "records" },
    library: { label: "Asset library", kind: "records" },
    scripts: { label: "Invocation scripts", kind: "records" },
    pluginPackages: { label: "Installed plugins", kind: "summary" },
    pluginData: { label: "Plugin data", kind: "summary" },
    private: { label: "Private configuration and tasks", kind: "summary" },
    other: { label: "Other files", kind: "summary" },
} satisfies Record<string, Pick<StorageCategory, "label" | "kind">>;
