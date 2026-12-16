// Public entry for client plugins; the Node entry is imported separately from /host.
export * from "./types";
export { definePlugin } from "./define-plugin";
export { defineCommand } from "./commands";
export { defineExtensionPoint, contribute, defineCapability } from "./runtime/contracts";
export type { ExtensionPoint, Contribution, Capability, CapabilityHandle, CapabilityCallContext, ScopeBinding, RegisteredContribution, PluginExtensions, PluginCapabilities } from "./runtime/contracts";

export class SyncTransportError extends Error {
    /** detail holds the original remote failure reason, such as an HTTP status code or network error; the host displays it alongside the message. */
    constructor(readonly code: "AUTH" | "DIRECTORY" | "TEST" | "READ" | "WRITE" | "REMOTE_CONFLICT" | "REVISION_UNAVAILABLE" | "REDIRECT", readonly detail?: string) {
        super(detail ?? code);
        this.name = "SyncTransportError";
    }
}
