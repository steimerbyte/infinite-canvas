import type { z } from "zod";
import type { PluginScopeKind } from "@infinite-canvas/shared/plugins";

/** Scopes are fixed by the host per point; points defined by plugins themselves are always application. */
export type ExtensionPoint<T> = Readonly<{ id: string; scope: PluginScopeKind; schema: z.ZodType<T> }>;
export type Contribution<T> = { point: ExtensionPoint<T>; id: string; value: T };
export type CapabilityCallContext = { readonly callerId: string; readonly callerSignal: AbortSignal; readonly bindingSignal: AbortSignal; readonly signal: AbortSignal; readonly scope: ScopeBinding };
export type Capability<T extends object> = Readonly<{
    id: string;
    scope: PluginScopeKind;
    methods: { [K in keyof T]: T[K] extends (input: infer I, ...args: any[]) => infer O ? { input: z.ZodType<I>; output: z.ZodType<Awaited<O>> } : never };
}>;
export type CapabilityHandle<T extends object> = { readonly [K in keyof T]: T[K] extends (input: infer I, ...args: any[]) => infer O ? (input: I) => O : never };

/**
 * The lifecycle actually held by consumers; workspace page views do not require inventing a project.
 */
export type ScopeBinding = Readonly<{
    kind: PluginScopeKind;
    signal: AbortSignal;
    workspaceId?: string;
    projectId?: string;
    viewId?: string;
}>;

/**
 * Heterogeneous declarations erase types only in the container; the authoring entry preserves type inference between point and value.
 */
export type PluginDeclarations = {
    extensionPoints?: ExtensionPoint<any>[];
    contributions?: Contribution<any>[];
};

export type RegisteredContribution<T> = Readonly<{
    id: string;
    point: string;
    pluginId: string;
    instanceId: number;
    value: T;
    signal: AbortSignal;
    assertActive: () => void;
}>;

export interface PluginExtensions {
    define<T>(point: ExtensionPoint<T>): () => void;
    contribute<T>(point: ExtensionPoint<T>, contribution: { id: string; value: T }): () => void;
    query<T>(point: ExtensionPoint<T>, scope: ScopeBinding): readonly RegisteredContribution<T>[];
    subscribe<T>(point: ExtensionPoint<T>, scope: ScopeBinding, listener: () => void): () => void;
    track<T>(entry: RegisteredContribution<unknown>, action: () => T): T;
}

export interface PluginCapabilities {
    get<T extends object>(contract: Capability<T>, scope: ScopeBinding): CapabilityHandle<T> | null;
}

/** Plugin own extension points; only id and schema are required. */
export function defineExtensionPoint<T>(definition: { id: string; schema: z.ZodType<T> }): ExtensionPoint<T> {
    return Object.freeze({ ...definition, scope: "application" });
}

/** Used internally by the host; scope is fixed per point. */
export function defineHostPoint<T>(id: string, scope: PluginScopeKind, schema: z.ZodType<T>): ExtensionPoint<T> {
    return Object.freeze({ id, scope, schema });
}

export function contribute<T>(point: ExtensionPoint<T>, contribution: { id: string; value: T }): Contribution<T> {
    return { point, ...contribution };
}

export function defineCapability<T extends object>(definition: Capability<T>): Capability<T> {
    return Object.freeze({ ...definition, methods: Object.freeze({ ...definition.methods }) });
}
