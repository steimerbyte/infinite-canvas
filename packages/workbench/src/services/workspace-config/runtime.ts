import type { WorkspaceConfig, WorkspaceConfigMutation } from "@infinite-canvas/shared/workspace-config";

export interface WorkspaceConfigAdapter {
    /**
     * Load the current workspace configuration; returns null on first use.
     */
    load(): Promise<WorkspaceConfig | null>;
    /**
     * Save the full configuration; rejects on failure without switching storage.
     */
    save(config: WorkspaceConfig): Promise<void>;
    /** Merge and save by actual transport identity; returns false when the confirmed connection has been replaced. */
    update(change: WorkspaceConfigMutation): Promise<boolean>;
}

export let workspaceConfig: WorkspaceConfigAdapter;

export function initializeWorkspaceConfig(adapter: WorkspaceConfigAdapter) {
    if (workspaceConfig) throw new Error("WORKSPACE_CONFIG_ALREADY_INITIALIZED");
    workspaceConfig = adapter;
}
