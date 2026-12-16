import { createCallScriptSource } from "@infinite-canvas/model-runtime/call-scripts/template";
import { modelCapabilities } from "@infinite-canvas/shared/models";

/** Prompt handed to the user's AI assistant: write a single-file plugin directly into the local plugin directory. */
export function pluginAiPrompt(directory: string) {
    return `Please write a plugin for "Infinite Canvas" and save it as ${directory}/<plugin-name>/client.js. Use only lowercase letters, digits, and hyphens in the plugin name; the directory name is the plugin id.

1. File format and restrictions
- A single ES module file, no build step required. It is loaded as a standalone module and cannot import relative paths, npm packages, or the SDK, nor use JSX; all capabilities come from the default-exported contributions, the ctx passed to setup(ctx), and standard browser APIs.
- The default export object may contain only these fields; extra fields cause loading to fail: contributions, setup, css. css is a style string; setup(ctx) may return a cleanup function, called when the plugin is disabled.
- When UI is needed, use React: const React = globalThis.InfiniteCanvasRuntime.React, written with React.createElement (no JSX); hooks such as React.useState are available. lucide-react and shadcn controls are not available; use React.createElement("svg", ...) or short text for icons, and do not use emoji as icons.
- You cannot write commands and agentTools in a single-file plugin (they need validated structured definitions and are available only to built plugins). To give users a clickable action, use the menus or nodeTools below; to react to canvas changes, use ctx.on.
- Contribution format: { point: { id: "builtin:<extension-point>" }, id: "<plugin-name>:<name>", value }. The id must start with "<plugin-name>:"; the host looks up the extension point by point.id and validates value. Extra or mistyped fields in value are skipped, and a log starting with [plugins] is printed in the browser console.
- Do not put secrets in the source; trust the input directly and do not pile up defensive fallback branches; put one field per line for multi-field objects and indent nested content by level.
- Also write plugin.json in the same directory: { "name": "Display name", "description": "One-sentence description", "version": "1.0.0", "author": "Author" }. All four fields are required; they appear in the list and details under "Settings → Plugins" and are read without enabling the plugin.
- Also write GUIDE.md (in Chinese) in the same directory as usage instructions, describing what the plugin does, how to use it, and any required prerequisite configuration; it appears in the plugin details.
- After modifying the files, click "Reload local plugins" under "Settings → Plugins" for the changes to take effect.

2. Available extension points (point.id and value)
1. builtin:call-scripts model call script: { name, description, capability: "image"|"video"|"text"|"audio", source, logo?, invertInDark? }, see Section 4 for details.
2. builtin:menus menu: { id, locations: [...], transform({ ctx, canvas, target, items }) => new list }. transform must be a synchronous pure function that returns a new array; you can append, hide (hidden: true), or reorder items. Locations: canvas.projectMenu, canvas.toolbar, canvas.extensions (bottom-bar extensions menu, preferred plugin entry point), canvas.zoomControls, canvas.nodeToolbar, canvas.selectionToolbar, canvas.create, canvas.connectionCreate, canvas.nodeContext, canvas.connectionContext. target.location identifies the location; node-related locations carry nodeId or nodeIds; creation and context-menu locations carry canvas coordinates position. Menu items: { id: "<plugin-name>:xxx", type: "action", title, icon?, description?, tooltip?, disabled?, danger?, run: async () => {} }, { id, type: "separator" }, { id, type: "content", title, Content } (Content is a React component). Inside run, use canvas to operate on the canvas (canvas.transact(ops), canvas.getNodes(), canvas.getSelectedIds()).
3. builtin:node-tools node floating toolbar button: { resolve(ctx) => null or { title, label, icon, run, active?, danger?, disabled?, defaultVisible? } }. ctx is the node context: ctx.node (id, type, title, position, width, height, metadata), ctx.transact(ops), ctx.updateMetadata(patch), ctx.updateNode({ title, width, height }), ctx.getUpstream(), ctx.getDownstream(), ctx.getNodes(), ctx.models, ctx.storage. Return null for nodes where it does not apply, e.g. only for text nodes: if (ctx.node.type !== "text") return null. icon must be a React element or string.
4. builtin:node-resources content output when a node acts as an upstream source: { resolve(node, slotId) => null or { kind: "text"|"image"|"video"|"audio", text?, url?, storageKey? } }; return content only for your own custom node types.
5. builtin:nodes custom canvas node: { type, title, icon, defaultSize: { width, height }, Content, Panel?, defaultMetadata?, description?, showInCreateMenu?, hasSourceHandle?, hidePanel?, minimapColor?, onDoubleClick?, useBuiltinPanel? }. The contribution id must equal type and start with "<plugin-name>:". Content is a React component that receives { ctx } (node context with ctx.node.metadata, ctx.theme, ctx.isSelected, ctx.updateMetadata(patch)); use ctx.theme for colors on the canvas (ctx.theme.node.text, ctx.theme.node.muted, ctx.theme.node.stroke, ctx.theme.node.fill, etc.), and do not hardcode black and white. Panel is the panel component below the node that receives { ctx, onClose }; also set hidePanel: false and open it via ctx.openPanel(). useBuiltinPanel: { mode: "image"|"video"|"text"|"audio" } reuses the built-in generation panel.
6. builtin:panels panel opened from the canvas extensions menu: { id, title, Content }; Content receives { ctx, canvas, onClose }.
7. builtin:canvas-side-tabs canvas left-side panel tab: { title, icon?, Content }; Content receives { ctx, view }, and view.focusNode(nodeId) can focus a node.
8. builtin:pages standalone page: { id, title, icon?, navigation?: true, Content }; when navigation is true it enters the main navigation.
9. builtin:settings plugin settings tab: { id, title, Content }, shown under "Settings → Plugins → Plugin details".
10. builtin:themes theme colors: { id, name, description, mode: "light"|"dark", background, panel, surface, text, muted, border, accent, accentText, canvasTheme? }; id must equal the contribution id, and colors are CSS color strings; canvasTheme is optional and overrides canvas colors locally in three groups: canvas, node, and toolbar. Once registered, users select it under "Settings → Appearance".
11. builtin:navigation main navigation override: { transform({ ctx, items }) => items }; entries are { id, title, hidden? }, and you can hide or reorder them.
12. builtin:application-actions application menu override: { transform({ ctx, target, items }) => items }; entries are { id, title, type: "action", run } or type route (to), external (href).
13. builtin:sync-transports sync transports (advanced: you must implement reading and writing yourself; generally not recommended for single-file plugins).

3. ctx and canvas operations
- ctx of setup(ctx): ctx.id, ctx.signal, ctx.storage.get(key) / set(key, value) / remove(key) (plugin-private JSON data), ctx.files.read / write / remove (private files, Blob), ctx.models (see below), ctx.on(event, handler) (returns an unsubscribe function; automatically unsubscribed when disabled), ctx.onDispose(cleanup), ctx.emit / ctx.onMessage, ctx.appearance.select(theme id or null), ctx.images.store / preview / read, ctx.media.read. During setup there is no current canvas, so do not call ctx.canvas() directly; when you need a canvas, use the canvas received by menu transform, the node context, or the canvas received by panel Content.
- Events ctx.on: document.committed ({ projectId, revision, source, operation }), document.saved, document.saveFailed, selection.changed, viewport.changed, result.applied (after a generation result is written to nodes; includes kind, nodeIds), model.call.started, model.call.finished. Avoid event loops when writing to the canvas in callbacks; source can be used to distinguish origins.
- Model capabilities ctx.models (each method takes a single object argument): generateText({ prompt, system?, model?, onDelta? }) returns { text }; generateImage({ prompt, references?, count?, size?, model? }) returns { images: [dataURL] }; generateVideo / submitVideo generates video; listModels({ capability? }) returns available models; defaultModel({ capability }) returns the default model id. Uses the models and keys configured in the host; throws if not configured—use try/catch to notify the user.
- Canvas object canvas (PluginCanvas): getNodes(), getConnections(), getSelectedIds(), getSnapshot(), transact(ops) (returns a Promise; operations that depend on the write must await it), undo(), redo(), setSelection({ nodeIds, connectionId: null }), setViewport({ x, y, k }), on(event, handler).
- Canvas node { id, type, title, position: { x, y }, width, height, metadata }, where type is text, image, video, audio, group, or a custom plugin type. Text node content is in metadata.content; image, video, and audio assets are in metadata (when reading, use node.metadata and prefer reusing existing fields; do not guess field names—if unsure, log the node structure first).
- transact ops (array, committed at once; if any fails, none take effect):
  - { type: "add_node", node: { id, type: "text", title, position: { x, y }, width: 340, height: 240, metadata: { content: "Text", status: "success", fontSize: 14 } } } (generate the id yourself and make it unique; do not overlap new nodes with existing ones—read canvas.getNodes() first to find free space)
  - { type: "update_node", id, patch?: { title?, position?, width?, height?, metadata? }, metadata? } (metadata only merges the provided fields)
  - { type: "move_nodes", items: [{ id, x?, y?, dx?, dy? }] } (absolute coordinates or relative offsets)
  - { type: "delete_node", ids: [...] }
  - { type: "connect_nodes", connection: { id, fromNodeId, toNodeId } }
  - { type: "delete_connections", ids: [...], all?: true }
  - { type: "group_nodes", ids, id, title }, { type: "ungroup_nodes", ids }, { type: "set_group_members", groupId, nodeIds }
- Note: apart from these APIs, do not access host internals, DOM structure, localStorage, or network storage, and do not use eval.

4. Examples (pick as needed; do not copy all of them)
Example 1: Add a button in the bottom-bar extensions menu that appends text to the end of selected text nodes
export default {
    contributions: [
        {
            point: { id: "builtin:menus" },
            id: "<plugin-name>:menu",
            value: {
                id: "<plugin-name>:menu",
                locations: ["canvas.extensions"],
                transform({ canvas, items }) {
                    return [
                        ...items,
                        {
                            id: "<plugin-name>:append",
                            type: "action",
                            title: "Append signature",
                            async run() {
                                const ids = canvas.getSelectedIds();
                                const ops = canvas.getNodes()
                                    .filter((node) => ids.includes(node.id) && node.type === "text")
                                    .map((node) => ({
                                        type: "update_node",
                                        id: node.id,
                                        metadata: { content: node.metadata.content + "\n— Signature" },
                                    }));
                                await canvas.transact(ops);
                            },
                        },
                    ];
                },
            },
        },
    ],
};

Example 2: Floating node button that calls a text model to rewrite a text node
const React = globalThis.InfiniteCanvasRuntime.React;
export default {
    contributions: [
        {
            point: { id: "builtin:node-tools" },
            id: "<plugin-name>:polish",
            value: {
                resolve(ctx) {
                    if (ctx.node.type !== "text") return null;
                    return {
                        title: "Polish text",
                        label: "Polish",
                        icon: React.createElement("span", null, "P"),
                        async run() {
                            const result = await ctx.models.generateText({ prompt: "Please polish the following text and return only the result:\n" + ctx.node.metadata.content });
                            await ctx.updateMetadata({ content: result.text });
                        },
                    };
                },
            },
        },
    ],
};

Example 3: Custom node (counter) that stores state in metadata
const React = globalThis.InfiniteCanvasRuntime.React;
function Counter({ ctx }) {
    const count = ctx.node.metadata.count || 0;
    return React.createElement(
        "button",
        {
            style: { width: "100%", height: "100%", color: ctx.theme.node.text },
            onClick: () => ctx.updateMetadata({ count: count + 1 }),
        },
        "Clicks: " + count,
    );
}
export default {
    contributions: [
        {
            point: { id: "builtin:nodes" },
            id: "<plugin-name>:counter",
            value: {
                type: "<plugin-name>:counter",
                title: "Counter",
                icon: "＋",
                defaultSize: { width: 240, height: 120 },
                hidePanel: true,
                Content: Counter,
            },
        },
    ],
};

Example 4: Listen for completed generations and log a message (setup + event)
export default {
    contributions: [],
    setup(ctx) {
        return ctx.on("result.applied", (event) => {
            console.log("Generation complete", event.kind, event.nodeIds);
        });
    },
};

Example 5: Theme
export default {
    contributions: [
        {
            point: { id: "builtin:themes" },
            id: "<plugin-name>:ocean",
            value: {
                id: "<plugin-name>:ocean",
                name: "Deep Sea",
                description: "Deep blue background",
                mode: "dark",
                background: "#0b1d2a",
                panel: "#102a3b",
                surface: "#16384d",
                text: "#e6f1f7",
                muted: "#8fb0c2",
                border: "#1f4660",
                accent: "#38bdf8",
                accentText: "#04202e",
            },
        },
    ],
};

5. Model call scripts (builtin:call-scripts)
Contribution for a single script:
{
    point: { id: "builtin:call-scripts" },
    id: "<plugin-name>:<script-name>",
    value: {
        name: "Display name",
        description: "One-sentence description",
        capability: "image",
        source: "async function main(params) { ... }",
    },
}

Call script rules:
- name and description are shown under "Settings → Plugins".
- The contribution id must start with "<plugin-name>:".
- capability is one of image, video, text, audio; each script maps to a single purpose. It is called only after the user binds it to a model of the same purpose under "Settings → Channels".
- source is the script source string and must define async function main(params); the script is executed in the browser or local service via new Function and cannot use import, require, or Node-specific APIs—only standard JavaScript and the capabilities provided by params.
- When source is placed in a template literal, do not use backticks or \${} inside the source; use \\n for line breaks and mind escaping, or use regular string concatenation instead.
- Do not put secrets in the source; read keys only from params.apiKey. Send requests with utils methods, which automatically use the channel proxy and cancellation signal.
- Trust the input directly and do not stack many branches for error tolerance; format multi-field objects such as request config and request body one field per line, and indent nested content by level.
- On failure, just throw new Error(...); the app converts errors uniformly into user-facing messages.

Common pitfalls:
- For text, params.prompt is an empty string—do not use it. The conversation is in params.messages ([{ role, content }]; content is a string, or an array of { type: "text", text } and { type: "image_url", image_url: { url } }). Usually take the last user message, or forward the entire messages array to the model.
- For text, when params.tools is present it is a canvas chat; you must return the result of utils.runTextAgent(protocol name, settings), {text, messages}, and must not assemble tool calls yourself. Ignore this if canvas chat support is not needed.
- utils.onDelta(text) passes the full text so far, not a delta; still return the complete text when streaming.
- images, videos, and audios are arrays of raw URLs and are not downloaded in advance; use utils.toBlob / utils.toDataUrl when you need a file or Base64, and utils.toPublicUrl when you need a public URL.
- Unset fields in options are undefined; options is empty when polling a video task.

Initial templates for each capability (the app calls main(params); comments list all parameters and utils methods available for that capability; write source for the capability you need and do not leave SCRIPT_NOT_IMPLEMENTED in place):

${modelCapabilities.map((capability) => `[${capability}]\n${createCallScriptSource(capability)}`).join("\n\n")}

Return values (returning the wrong type or an empty value shows "Unable to read generation result"):
- image: return an array whose elements are URLs, data URLs, or { url } / { b64_json }; at least one item.
- text: return a non-empty string (normal call); for canvas chat (params.tools present), return the utils.runTextAgent result {text, messages}.
- audio: return a Blob, URL, data URL, Base64, or { url } / { b64_json }.
- video: this is an asynchronous task; the app creates it first and then polls repeatedly.
  - params.taskId is empty: create a task and return { id: "task id" } (id must be a non-empty string); if the service completes synchronously, you may also return the video URL, Blob, or { url } directly.
  - params.taskId has a value: poll once and return { status: "pending" }, { status: "failed", message: "reason" }, or { status: "completed", result: { url } }; do not loop or wait inside the script.

Self-check after writing:
1. The default export has only contributions, setup, css; plugin.json (name, description, version, author) and GUIDE.md are written; there are no import, JSX, or SDK dependencies.
2. Each contribution's point.id and value fields match the descriptions above with no extra fields; id starts with "<plugin-name>:"; node type id equals type and theme id equals contribution id.
3. Menu transform is a synchronous pure function; node tools return null when not applicable; all canvas writes await the return value of transact.
4. Call scripts: capability matches the return value type, text reads messages instead of prompt, and the source contains no secrets.
5. New nodes do not overlap existing nodes, and colors use ctx.theme instead of hardcoded black and white.
Tell me when you're done and I'll enable it under "Settings → Plugins"; if enabling fails, I'll send you the browser console logs starting with [plugins], and you can fix it based on those.

The plugin I want:`;
}
