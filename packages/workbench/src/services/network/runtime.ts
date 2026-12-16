export type NetworkAdapter = {
    /**
     * Determines whether the current entry point shows browser-specific proxy settings.
     */
    kind: "browser" | "server";
    /**
     * Maps external URLs to request paths for the current entry point; local asset URLs stay unchanged.
     */
    url: (url: string, mode?: "sync") => string;
};

export let network: NetworkAdapter;

export function initializeNetwork(adapter: NetworkAdapter) {
    if (network) throw new Error("NETWORK_ALREADY_INITIALIZED");
    network = adapter;
}
