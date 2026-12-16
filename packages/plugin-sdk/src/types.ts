// Shared plugin contract. Canvas, model, and plugin public types reference shared.
import type { AnchorHTMLAttributes, ComponentType, ReactElement, ReactNode } from "react";
import type { ModelCapability, ModelOption } from "@infinite-canvas/shared/models";
import type { PluginJsonValue, PluginStorage } from "@infinite-canvas/shared/plugins";
import type { ModelCallStarted, ModelCallFinished } from "@infinite-canvas/shared/model-calls";
import type { ReadonlySnapshot } from "./readonly-snapshot";
import type { CapabilityCallContext, CapabilityHandle, PluginCapabilities, PluginDeclarations, PluginExtensions, ScopeBinding } from "./runtime/contracts";
import type { Command, PluginCommands } from "./commands";
import type { CanvasSelection, CanvasViewport, CanvasSnapshot, CanvasSession, CanvasSessionEvents, CanvasTransactionOptions } from "./canvas";
import type { CanvasDocumentOp } from "@infinite-canvas/shared/canvas/ops/apply";
export type { Command, CommandContext, PluginCommand, PluginCommands } from "./commands";
/** Tool names come from contribution IDs; inputs, public outputs, and execution scope are declared by the target command. */
export type PluginAgentTool<I = unknown, O = unknown> = { description: string; command: Command<I, O>; /** Only reads data; does not modify the canvas. */ readOnly?: boolean };
export type { CanvasChangeSource, CanvasSelection, CanvasViewport, CanvasClipboardFragment, CanvasSnapshot, CanvasSessionEvents, CanvasSession, CanvasSessionCapability, CanvasTransactionOptions } from "./canvas";
export type { ReadonlySnapshot } from "./readonly-snapshot";
export type { ModelCallKind, ModelCallStarted, ModelCallFinished, ModelCallUpstream, ModelCallUsage } from "@infinite-canvas/shared/model-calls";
export type { ModelCapability, ModelOption } from "@infinite-canvas/shared/models";
export type { PluginJsonValue, PluginProjectDomainDeclaration, PluginStorage } from "@infinite-canvas/shared/plugins";
export type { PluginProjectDomainRecord, PluginProjectResource } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { Position, CanvasNodeType, CanvasNodeTypeId, CanvasNodeData, CanvasNodeMetadata, CanvasConnection, CanvasNodeStatus, CanvasGenerationMode, CanvasImageGenerationType } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { Viewport as ViewportTransform } from "@infinite-canvas/shared/canvas/tools/types";
export type { Position, CanvasNodeTypeId, CanvasNodeData, CanvasNodeMetadata, CanvasConnection, CanvasNodeStatus, CanvasGenerationMode, CanvasImageGenerationType, CanvasDocumentOp, ViewportTransform };
export type CanvasBuiltinNodeType = `${CanvasNodeType}`;
export type ReadonlyCanvasNode = ReadonlySnapshot<CanvasNodeData>;
export type ReadonlyCanvasConnection = ReadonlySnapshot<CanvasConnection>;

// ---------------------------------------------------------------------------
// Theme tokens (let plugin UI follow the canvas light/dark theme)
// ---------------------------------------------------------------------------

export type CanvasTheme = ReadonlySnapshot<{
    canvas: {
        background: string;
        dot: string;
        line: string;
        selectionStroke: string;
        selectionFill: string;
    };
    node: {
        label: string;
        fill: string;
        panel: string;
        stroke: string;
        activeStroke: string;
        placeholder: string;
        text: string;
        muted: string;
        faint: string;
    };
    toolbar: {
        panel: string;
        border: string;
        item: string;
        itemHover: string;
        activeBg: string;
        activeText: string;
    };
}>;

// ---------------------------------------------------------------------------
// Resources: what a plugin node outputs when consumed as an upstream input (integrated with generation/reference system)
// ---------------------------------------------------------------------------

export type CanvasResourceKind = "image" | "video" | "audio" | "text";
export type CanvasNodeResource = { kind: CanvasResourceKind; text?: string; url?: string; storageKey?: string };
export type NodeResourceContribution = { resolve(node: ReadonlyCanvasNode, slotId?: string): CanvasNodeResource | null };
export type CanvasAssetInput =
    | { kind: "text"; title: string; content: string }
    | { kind: "image"; title: string; url?: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string }
    | { kind: "video"; title: string; url?: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string }
    | { kind: "audio"; title: string; url?: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string };

// ---------------------------------------------------------------------------
// AI generation: plugins reuse the host's model/key configuration to start generation (image/video/text/audio)
//
// Plugins do not have access to API keys or model configuration; these capabilities are injected by the host. Prefix/system prompts are
// assembled into the prompt by the plugin itself (the host does not know about them), so different plugins can customize their own prompt strategies.
// If the host AI configuration is not ready, an error is thrown (and the host prompts the user to configure it); plugins can handle it with try/catch.
// ---------------------------------------------------------------------------

// Common generation options; references are reference images for image-to-image/image-to-video (dataURL or accessible URL)
export type ModelGenerationInput = {
    prompt: string;
    signal?: AbortSignal;
    references?: string[];
    model?: string; // Specify the model, using the value returned by models.listModels.
};

export type GenerateImageInput = ModelGenerationInput & {
    count?: number; // Desired number of images to generate (the host clamps to the model limit)
    size?: string; // e.g. "1024x1024" / "auto"; defaults to the host's current configuration
};

export type GenerateImageResult = {
    // dataURLs of generated images (ready to use directly as <img src> or a three texture)
    images: string[];
};

export type GenerateVideoInput = ModelGenerationInput & {
    size?: string;
    seconds?: string;
};

export type GenerateVideoResult = {
    /** Saved videos use storageKey; external videos use url. */
    storageKey?: string;
    url?: string;
    mimeType: string;
    width?: number;
    height?: number;
    durationMs?: number;
};

/** Query within the author and target scope that started the task; plugins may store it to reopen later. */
export type PluginTaskHandle = { token: string; workId?: string };
export type SubmitVideoInput = GenerateVideoInput & { workId?: string };
export type SubmitVideoResult = { kind: "accepted"; handle: PluginTaskHandle } | { kind: "completed"; result: GenerateVideoResult };
export type PluginVideoTaskState = { status: "pending" | "paused" | "failed" | "cancelled" | "interrupted" } | { status: "completed"; result: GenerateVideoResult };
export type TasksCapability = {
    read: (handle: PluginTaskHandle, context: CapabilityCallContext) => Promise<PluginVideoTaskState>;
};

export type GenerateTextInput = {
    prompt: string;
    signal?: AbortSignal;
    model?: string;
    system?: string; // Additional system prompt (appended after the host system prompt)
    onDelta?: (text: string) => void; // Streaming delta callback
};

export type GenerateTextResult = {
    text: string;
};

/** Workspace model service; cancellation signal comes from the scope binding at capability acquisition. */
export type ModelsCapability = {
    generateImage: (input: GenerateImageInput, context: CapabilityCallContext) => Promise<GenerateImageResult>;
    generateVideo: (input: GenerateVideoInput, context: CapabilityCallContext) => Promise<GenerateVideoResult>;
    submitVideo: (input: SubmitVideoInput, context: CapabilityCallContext) => Promise<SubmitVideoResult>;
    generateText: (input: GenerateTextInput, context: CapabilityCallContext) => Promise<GenerateTextResult>;
    listModels: (input: { capability?: ModelCapability }, context: CapabilityCallContext) => ReadonlySnapshot<ModelOption[]>;
    defaultModel: (input: { capability: ModelCapability }, context: CapabilityCallContext) => string;
};
export type PluginModels = CapabilityHandle<ModelsCapability>;

// ---------------------------------------------------------------------------
// Node context: injected when each node renders; the core interface for plugins to interact with the canvas
// ---------------------------------------------------------------------------

export type CanvasNodeContext = {
    /** Plugin capabilities and work data bound to the current node view. */
    readonly plugin: PluginContext;
    readonly scope: ScopeBinding;
    commands: PluginCommands;
    images: PluginContext["images"];
    media: PluginContext["media"];
    // Node's own data
    node: ReadonlyCanvasNode;
    theme: CanvasTheme;
    scale: number;
    isSelected: boolean; // Whether this node is currently selected (for enabling iframe interaction etc. on demand)
    isGenerating: boolean;
    expanded: boolean;
    setExpanded(expanded: boolean): void;
    updateMetadata: (patch: CanvasNodeMetadata, attachments?: { keys: readonly string[]; files: readonly PluginProjectDataFile[] }) => Promise<CanvasSnapshot>;
    updateNode: (patch: Partial<Pick<CanvasNodeData, "title" | "width" | "height">>) => Promise<CanvasSnapshot>;
    // Graph access
    getSnapshot: () => CanvasSnapshot;
    subscribe: (listener: () => void) => () => void;
    getNode: (id: string) => ReadonlyCanvasNode | null;
    getNodes: () => readonly ReadonlyCanvasNode[];
    getConnections: () => readonly ReadonlyCanvasConnection[];
    getUpstream: () => readonly ReadonlyCanvasNode[];
    getDownstream: () => readonly ReadonlyCanvasNode[];
    // Atomic document operations
    transact: (ops: CanvasDocumentOp[], options?: CanvasTransactionOptions & { signal?: AbortSignal }) => Promise<CanvasSnapshot>;
    // AI generation capabilities (image/video/text), reusing the host model configuration
    models: PluginModels;
    // Open/close the custom Panel below this node (Panel must be provided in the node definition)
    openPanel: () => void;
    closePanel: () => void;
    // Plugin-private persistence, isolated by plugin id namespace
    storage: PluginStorage;
};

// ---------------------------------------------------------------------------
// Node definitions: built-in and plugin nodes share this structure
// ---------------------------------------------------------------------------

export type CanvasNodeToolbarItem = {
    id: string;
    title: string;
    label: string;
    icon: ReactNode;
    onClick: () => void | Promise<void>;
    active?: boolean;
    danger?: boolean;
    disabled?: boolean;
    defaultVisible?: boolean;
};

export type ResolvedNodeTool = {
    title: string;
    label: string;
    icon: ReactNode;
    /** Runs on click; can call ctx.commands or ctx.transact. */
    run: () => unknown | Promise<unknown>;
    active?: boolean;
    danger?: boolean;
    disabled?: boolean;
    defaultVisible?: boolean;
};
export type NodeToolContribution = { resolve(ctx: CanvasNodeContext): ResolvedNodeTool | null };

export type VideoFramePosition = "first" | "last" | "current";
export type ImageCropRect = { x: number; y: number; width: number; height: number };
export type ImageUpscaleAlgorithm = "nearest" | "bilinear" | "high";
export type ImageUpscaleEngine = "browser" | "ai";
export type ImageUpscaleFormat = "png" | "webp";
export type ImageUpscaleParams = {
    targetLongEdge: number;
    algorithm: ImageUpscaleAlgorithm;
    /** Upscaling engine; the fast browser canvas implementation is used by default. */
    engine?: ImageUpscaleEngine;
    /** Local AI model id, required when engine is "ai". */
    model?: string;
    /** Local AI upscale factor, defaults to 4. */
    scale?: 2 | 4;
    /** Local AI output format, defaults to png. */
    format?: ImageUpscaleFormat;
};
export type ImageSplitParams = { rows: number; columns: number; horizontalLines?: number[]; verticalLines?: number[] };
export type ImageAngleParams = {
    /**
     * Horizontal angle.
     */
    horizontalAngle: number;
    /**
     * Pitch angle.
     */
    pitchAngle: number;
    /**
     * Camera distance.
     */
    cameraDistance: number;
    /**
     * Whether to use a wide-angle lens.
     */
    wideAngle: boolean;
};
export type ImageMaskEditParams = {
    /**
     * Local edit request.
     */
    prompt: string;
    /**
     * Image composed of the preview image and region mask.
     */
    maskDataUrl: string;
    /**
     * Whether to generate immediately after creating the result node.
     */
    generate: boolean;
};

export type CanvasNodeContentProps = { ctx: CanvasNodeContext };
export type CanvasNodePanelProps = { ctx: CanvasNodeContext; onClose: () => void };

// Reuse the host built-in generation panel (same component as image/video/text nodes: model selection, parameter settings,
// prompt library, and run/stop state are all consistent). Declaring it provides the full generation experience without a custom panel.
export type CanvasBuiltinPanelConfig = {
    mode: ModelCapability; // Generation type; determines the model/settings options in the panel
    // Fixed prefix automatically prepended to the user prompt before submission to the model (e.g. equirectangular constraint for panoramas)
    promptPrefix?: string;
    // When true (default), generation results are written back to this node's metadata.content; when false, results are generated into new downstream nodes using built-in logic
    writeBackToSelf?: boolean;
    // Fixed generation aspect ratio (e.g. "2:1" for panoramas): the panel no longer offers aspect ratio, custom size, or count; generation always uses this ratio.
    imageAspectRatio?: string;
};

export type CanvasNodeAppearance = {
    // Node shell and content container use theme fill or transparent background.
    background: "fill" | "transparent";
    // Only controls the normal border; selection and connection strokes are still rendered by the host.
    border: "normal" | "none";
    // Whether to render the theme gradient at the bottom of the node.
    bottomGradient: boolean;
};

export type CanvasNodeDefinition = {
    type: string; // Recommended "<pluginId>:<name>", globally unique
    title: string;
    icon: ReactNode; // emoji string or any ReactNode
    description?: string;
    defaultSize: { width: number; height: number };
    defaultMetadata?: CanvasNodeMetadata;
    minimapColor?: string;
    showInCreateMenu?: boolean; // Default true
    // Title in the connection-create menu; only definitions with this field are offered there.
    connectionCreateTitle?: string;
    // Optional description override for the connection-create menu; defaults to `description`.
    connectionCreateDescription?: string;
    // Label for the side-panel node type filter; only definitions with this field get a filter entry.
    sidePanelFilter?: string;
    hasSourceHandle?: boolean; // Right-side output connection point, default true
    hidePanel?: boolean; // When true: clicking/creating does not open the bottom panel (including the built-in image generation panel); for display-only nodes
    // When omitted, uses theme fill, normal border, and bottom gradient; the function synchronously reads the read-only node.
    appearance?: CanvasNodeAppearance | ((node: ReadonlyCanvasNode) => CanvasNodeAppearance);
    contentOverflow?: "hidden" | "visible";
    /** Fullscreen panel is opened explicitly by a node action. */
    panelPresentation?: "fullscreen";
    autoOpenPanel?: boolean; // When true: clicking the node automatically opens the custom Panel (by default only built-in nodes open automatically on click)
    // Reuse the host built-in generation panel; mutually exclusive with custom Panel (Panel takes precedence if both are provided)
    useBuiltinPanel?: CanvasBuiltinPanelConfig;
    // When true: the host automatically adds an "Interact ⇄ Move" toggle to the toolbar and controls content-layer pointer events based on metadata.interactive.
    // By default (interactive unset/false) it is in "Move" mode: content ignores pointer events and dragging moves the whole node;
    // after switching to "Interact" mode the content can be clicked/dragged (e.g. panorama view rotation, iframe interaction). Suitable for display nodes with internal interaction.
    interactionToggle?: boolean;
    // Used with interactionToggle: returning true means the current node content is "forced interactive" (e.g. edit mode),
    // in which case the interactive flag is ignored, operations are always allowed, and the Move/Interact toggle is hidden. Defaults to false.
    forceInteractive?: (node: ReadonlyCanvasNode) => boolean;
    keepAspectRatio?: (node: ReadonlyCanvasNode) => boolean;
    // Rendering
    Content?: ComponentType<CanvasNodeContentProps>;
    Panel?: ComponentType<CanvasNodePanelProps>; // Bottom panel of the node (custom)
    onDoubleClick?: (ctx: CanvasNodeContext) => boolean; // Returning true means handled
};

// ---------------------------------------------------------------------------
// Plugin runtime and plugin packages
// ---------------------------------------------------------------------------

/**
 * Canvas host internal capabilities; project capabilities exposed to plugins are bound by scope.
 */
export type CanvasPluginHost = {
    canvas: CanvasSession;
    isGenerating(nodeId: string): boolean;
    isExpanded(nodeId: string): boolean;
    setExpanded(nodeId: string, expanded: boolean): void;
    getUpstream: (nodeId: string) => readonly ReadonlyCanvasNode[];
    getDownstream: (nodeId: string) => readonly ReadonlyCanvasNode[];
    openPanel: (nodeId: string) => void;
    closePanel: (nodeId: string) => void;
};

export type PluginCanvas = {
    readonly scope: ScopeBinding;
    /**
     * Subscribes only to the current canvas; automatically unsubscribes when switching projects or disabling the plugin.
     */
    on: <K extends keyof PluginCanvasEvents>(event: K, handler: (payload: PluginCanvasEvents[K]) => void | Promise<void>) => () => void;
    projectId: string;
    /**
     * Aborts when the project exits or the plugin is disabled.
     */
    signal: AbortSignal;
    getSnapshot: () => CanvasSnapshot;
    subscribe: (listener: () => void) => () => void;
    getNodes: () => readonly ReadonlyCanvasNode[];
    getConnections: () => readonly ReadonlyCanvasConnection[];
    getSelectedIds: () => readonly string[];
    transact: (ops: CanvasDocumentOp[], options?: CanvasTransactionOptions & { signal?: AbortSignal }) => Promise<CanvasSnapshot>;
    undo: () => CanvasSnapshot;
    redo: () => CanvasSnapshot;
    setSelection: (selection: CanvasSelection) => void;
    setViewport: (viewport: CanvasViewport) => void;
    flush: () => Promise<void>;
    models: PluginModels;
};

export type PluginCanvasEvents = CanvasSessionEvents & {
    "result.applied": { projectId: string; kind: "image" | "video" | "text" | "audio"; nodeIds: readonly string[]; taskId?: string };
};

export type PluginEvents = PluginCanvasEvents & {
    "model.call.started": ModelCallStarted;
    "model.call.finished": ModelCallFinished;
};

/**
 * Global semantic colors used by theme plugins.
 */
export type PluginAppearance = {
    /** Use the host's original colors, only switching light/dark mode. */
    useDefaultColors?: boolean;
    /** Full theme contribution ID; must match the ID registered in themes. */
    id: string;
    /** Name and description shown in appearance settings; preview uses the colors below. */
    name: string;
    description: string;
    mode: "light" | "dark";
    background: string;
    panel: string;
    surface: string;
    text: string;
    muted: string;
    border: string;
    accent: string;
    accentText: string;
    /** Individually override canvas, node, and toolbar colors. */
    canvasTheme?: { [K in keyof CanvasTheme]?: Partial<CanvasTheme[K]> };
};

export type PluginNavigationEntry = {
    /** Built-in pages use product slugs; plugin pages use namespaced IDs. */
    id: string;
    title: string;
};

export type PluginNavigationItem = PluginNavigationEntry & {
    /** Only hides the navigation entry; keeps the actual page route and configuration directory. */
    hidden?: boolean;
};

export type PluginNavigation = {
    /** Synchronously returns the full directory, preserving each original ID once; order, title, and visibility can be adjusted. */
    transform: (props: { ctx: PluginContext; items: readonly Readonly<PluginNavigationItem>[] }) => PluginNavigationItem[];
};

export type PluginPageProps = {
    ctx: PluginContext;
    /** All main navigation entries, including hidden ones, useful for configuration UIs. */
    navigation: readonly PluginNavigationEntry[];
};

export type PluginPage = {
    id: string;
    title: string;
    icon?: ReactNode;
    /** When true, appears in the main navigation; otherwise only accessible by link. */
    navigation?: boolean;
    Content: ComponentType<PluginPageProps>;
};

export type PluginApplicationAction = { id: string; title: string; hidden?: boolean } & (
    | { type: "action"; icon?: ReactNode; disabled?: boolean; run: () => unknown }
    | { type: "route"; icon?: ReactNode; to: string }
    | { type: "external"; icon?: ReactNode; href: string }
    | { type: "content"; content: ReactElement }
);

export type PluginApplicationActionsTarget = {
    region: "status" | "canvas-leading";
    variant: "default" | "canvas";
    showConfig: boolean;
    /** Canvas entry explicitly provides the original project scope; the action area ctx itself remains a project-less view. */
    canvasScope?: ScopeBinding;
};

export type PluginApplicationActions = {
    transform: (props: { ctx: PluginContext; target: Readonly<PluginApplicationActionsTarget>; items: readonly Readonly<PluginApplicationAction>[] }) => PluginApplicationAction[];
};

export type PluginLayoutProps = {
    ctx: PluginContext;
    /** Visible entries, including current page state and rendered labels. */
    items: ReadonlyArray<PluginNavigationEntry & { to: string; active: boolean; label: ReactNode }>;
    /** In-app link, preserving SPA navigation and browser link behavior. */
    Link: ComponentType<Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { to: string }>;
    brand: ReactNode;
    actions: ReactNode;
    /** Host responsive main navigation, reusable for narrow-screen layouts. */
    navigation: ReactNode;
    /** Current route page. */
    children: ReactNode;
};

export type PluginLayout = {
    id: string;
    /** Name and description shown in appearance settings. */
    name: string;
    description: string;
    Frame: ComponentType<PluginLayoutProps>;
};

export type PluginSyncProgress = {
    domain?: string;
    label?: string;
    stage: string;
    current?: number;
    total?: number;
    status?: "active" | "success" | "exception";
};

export type SyncTransport = {
    read(path: string, signal?: AbortSignal): Promise<Blob | null>;
    write(path: string, file: Blob, contentType: string, signal?: AbortSignal): Promise<void>;
    readManifest(path: string, signal?: AbortSignal): Promise<{ blob: Blob; revision: string } | null>;
    publishManifest(path: string, blob: Blob, expected: string | null, signal?: AbortSignal): Promise<void>;
};

type SyncTransportContext = {
    readonly url: string;
    readonly directory: readonly string[];
    readonly values: Readonly<Record<string, string>>;
    readonly signal: AbortSignal;
};
export type SyncTransportProbe = SyncTransportContext & {
    probe(path: readonly string[], method: "GET" | "HEAD" | "OPTIONS" | "MKCOL" | "PROPFIND", headers?: HeadersInit, signal?: AbortSignal): Promise<number>;
};
export type SyncTransportSession = SyncTransportContext & {
    request(path: readonly string[], init: RequestInit): Promise<Response>;
};
export type PluginSyncTransport = {
    title: string;
    defaultDirectory?: string;
    fields: { key: string; title: string; secret?: boolean }[];
    test(context: SyncTransportProbe): Promise<void>;
    open(context: SyncTransportSession): SyncTransport | Promise<SyncTransport>;
};
export type PluginProjectDataFile = { key: string; file: Blob };
/** Can be saved with business JSON; readable only under the same work, author, and file version. */
export type PluginResourceRef = Readonly<{ kind: "canvas" | "work"; id: string; domain: string; dataVersion: number; slot: string; revision: string }>;
export type ResourcesCapability = {
    read(ref: PluginResourceRef, context: CapabilityCallContext): Promise<Blob>;
};
export type PluginProjectDataSnapshot<T> = { value: T; resources: readonly PluginResourceRef[] };
/** Project is bound by the current view; domains must be declared by this plugin; files are accessed by slots within a domain. */
export type PluginProjectData = {
    read<T>(domain: string): Promise<PluginProjectDataSnapshot<T> | null>;
    save<T>(domain: string, value: T, slots: readonly string[], files: readonly PluginProjectDataFile[]): Promise<void>;
};
export type PluginWorkInfo = { workId: string; title: string };
export type PluginWorks = {
    list(): Promise<PluginWorkInfo[]>;
    create(workId: string, title: string): Promise<PluginWorkInfo>;
    open(workId: string, signal: AbortSignal): Promise<PluginProjectData>;
    export(workIds: readonly string[], signal: AbortSignal): Promise<Blob>;
    import(file: Blob, signal: AbortSignal): Promise<PluginWorkInfo[]>;
    copy(workId: string, title: string, signal: AbortSignal): Promise<PluginWorkInfo>;
};

export type PluginContext = {
    readonly scope: ScopeBinding;
    projectData: PluginProjectData;
    works: PluginWorks;
    extensions: PluginExtensions;
    capabilities: PluginCapabilities;
    commands: PluginCommands;
    models: PluginModels;
    /** Files and plugin business records are saved separately; keys are only valid within the current plugin. */
    files: {
        read(key: string): Promise<Blob | null>;
        write(key: string, file: Blob): Promise<void>;
        remove(key: string): Promise<void>;
    };
    images: {
        store(file: Blob, signal: AbortSignal): Promise<{ url: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string }>;
        /** Only reads existing preview cache; returns null if missing, without loading the original image automatically. */
        preview(storageKey: string, signal: AbortSignal): Promise<Blob | null>;
        read(storageKey: string | undefined, url: string | undefined, signal: AbortSignal): Promise<Blob>;
    };
    media: {
        read(storageKey: string | undefined, url: string | undefined, signal: AbortSignal): Promise<Blob>;
    };
    id: string;
    signal: AbortSignal;
    layout: {
        /** Select any registered layout; null restores the base shell. */
        select: (id: string | null) => void;
    };
    appearance: {
        /**
         * Select any registered theme; null restores the base light/dark mode.
         */
        select: (id: string | null) => void;
        getSnapshot: () => PluginAppearance | null;
        subscribe: (listener: () => void) => () => void;
    };
    storage: PluginStorage;
    canvas: () => PluginCanvas;
    onDispose: (cleanup: () => void | Promise<void>) => () => Promise<void>;
    on: <K extends keyof PluginEvents>(event: K, handler: (payload: PluginEvents[K]) => void | Promise<void>) => () => void;
    emit: (event: string, payload: unknown) => void;
    onMessage: (event: string, handler: (payload: unknown) => void | Promise<void>) => () => void;
};

/**
 * Create menus use canvas coordinates, context menus use screen coordinates; target and current selection are provided separately.
 */
export type PluginMenuTarget =
    | { location: "canvas.projectMenu" | "canvas.toolbar" | "canvas.extensions" | "canvas.zoomControls" }
    | { location: "canvas.nodeToolbar"; nodeId: string }
    | { location: "canvas.selectionToolbar"; nodeIds: string[] }
    | { location: "canvas.create"; position: Position; /** When true, list extension nodes provided by plugins (submenu). */ extensions?: boolean }
    | { location: "canvas.connectionCreate"; position: Position; nodeId: string; handleType: "source" | "target" }
    | { location: "canvas.nodeContext"; position: Position; nodeId: string }
    | { location: "canvas.connectionContext"; position: Position; connectionId: string }
    | { location: "canvas.backgroundContext"; position: Position };

export type PluginMenuItem = {
    /**
     * Unique within the same menu; plugin-added items use their own namespace.
     */
    id: string;
    /**
     * Hiding only affects the menu entry; it does not delete the corresponding node type or command.
     */
    hidden?: boolean;
} & ({
    /**
     * Executable menu item.
     */
    type: "action";
    /**
     * User-facing name.
     */
    title: string;
    /**
     * Optional icon; defaults to a generic puzzle-piece icon.
     */
    icon?: ReactNode;
    /**
     * Supplementary description below the title.
     */
    description?: string;
    /**
     * Hover tooltip; shows the title if not provided.
     */
    tooltip?: string;
    /**
     * Shortcut hint on the right side of the menu.
     */
    shortcut?: string;
    /**
     * Selected state of toolbar buttons.
     */
    active?: boolean;
    /**
     * Whether to show the title next to the toolbar icon; when unspecified, follows the toolbar's preference.
     */
    showLabel?: boolean;
    /**
     * Keeps the entry visible but disallows execution.
     */
    disabled?: boolean;
    /**
     * Use danger action color.
     */
    danger?: boolean;
    /**
     * Binds the canvas when the menu was opened; async operations retain this binding.
     */
    run: () => unknown | Promise<unknown>;
} | {
    /**
     * Separator line with no action.
     */
    type: "separator";
} | {
    /** Actually mounted control; the host provides an independent view context; cancelled when hidden or unmounted. */
    type: "content";
    title: string;
    Content: ComponentType<PluginMenuItemContentProps>;
});

export type PluginMenuProps = {
    /**
     * The plugin the current menu extension belongs to.
     */
    ctx: PluginContext;
    /**
     * The canvas that opened the menu; do not re-fetch the current canvas after async completion.
     */
    canvas: PluginCanvas;
    /**
     * Menu location and context target.
     */
    target: PluginMenuTarget;
    /**
     * transform receives all items (including hidden ones); Content receives the final visible items.
     */
    items: readonly Readonly<PluginMenuItem>[];
};

export type PluginMenuItemContentProps = Pick<PluginMenuProps, "ctx" | "canvas" | "target"> & { theme: CanvasTheme };

export type PluginMenu = {
    /**
     * Contribution ID; multiple extensions run in order: built-in, plugin ID, registration order.
     */
    id: string;
    /**
     * Menus this extension applies to.
     */
    locations: PluginMenuTarget["location"][];
    /**
     * Synchronous pure function; returns a new list and may insert, hide, reorder, or replace any items.
     */
    transform: (props: PluginMenuProps) => readonly PluginMenuItem[];
};

export type PluginPanel = {
    presentation?: "workspace";
    id: string;
    title: string;
    Content: ComponentType<{ ctx: PluginContext; canvas: PluginCanvas; onClose: () => void }>;
};

export type PluginSettings = {
    id: string;
    title: string;
    /** Shown in "Settings → Plugins → Plugin details"; multiple settings appear as multiple tabs. */
    Content: ComponentType<{ ctx: PluginContext }>;
};

export type PluginStatusWidget = {
    id: string;
    title: string;
    /** Rendered by the host in the fixed status area; the root element must accept pointer events itself. */
    Content: ComponentType<{ ctx: PluginContext }>;
};

export type CanvasSideTabView = {
    getCenter(): Position;
    focusNode(nodeId: string): Promise<void>;
    setHoverNode(nodeId: string | null): void;
};

export type PluginCanvasSideTab = {
    title: string;
    icon?: ReactNode;
    hidden?: boolean;
    Content: ComponentType<{ ctx: PluginContext; view: CanvasSideTabView }>;
};

/**
 * Client code registers all contributions and declares the name and description shown in the settings page; the plugin id is the plugin directory name, and entry point, icons, etc. follow directory conventions.
 */
export type CanvasPlugin = PluginDeclarations & {
    css?: string;
    setup?: (ctx: PluginContext) => void | (() => void | Promise<void>) | Promise<void | (() => void | Promise<void>)>;
};

