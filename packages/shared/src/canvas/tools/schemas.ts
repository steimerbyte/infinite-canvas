import { z } from "zod";

const recordSchema = z.record(z.unknown());
const positionSchema = z.object({ x: z.number(), y: z.number() });
const viewportSchema = z.object({ x: z.number(), y: z.number(), k: z.number() });
const nodeTypeSchema = z.enum(["image", "text", "video", "audio", "group", "processing", "signature", "sketch", "tags", "textLayer"]);
const nodePatchSchema = z.object({ title: z.string().optional(), position: positionSchema.optional(), width: z.number().optional(), height: z.number().optional(), metadata: recordSchema.optional() }).strict();
const generationModeSchema = z.enum(["text", "image", "video", "audio"]);
const moveNodesSchema = z.object({ items: z.array(z.object({ id: z.string(), x: z.number().optional(), y: z.number().optional(), dx: z.number().optional(), dy: z.number().optional() })).min(1) });
const groupNodesSchema = z.object({ ids: z.array(z.string()).min(1), title: z.string().optional() });
const ungroupNodesSchema = z.object({ ids: z.array(z.string()).min(1) });
const groupMembersSchema = z.object({ groupId: z.string(), nodeIds: z.array(z.string()) });

/** Tool names exposed by Canvas Agent. */
export const toolNames = [
    "canvas_get_state",
    "canvas_get_nodes",
    "canvas_list_models",
    "canvas_apply_ops",
    "canvas_list_references",
    "canvas_insert_media",
    "canvas_view_image",
    "canvas_create_text_nodes",
    "canvas_create_generation_flow",
    "generation_get_status",
    "prompts_search",
    "assets_list",
    "assets_add",
] as const;
export type ToolName = (typeof toolNames)[number];

export const canvasOpSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("add_node"), nodeType: nodeTypeSchema.optional(), id: z.string().optional(), title: z.string().optional(), x: z.number().optional(), y: z.number().optional(), width: z.number().optional(), height: z.number().optional(), position: positionSchema.optional(), metadata: recordSchema.optional() }).passthrough(),
    z.object({ type: z.literal("update_node"), id: z.string(), patch: nodePatchSchema.optional(), metadata: recordSchema.optional() }).passthrough(),
    moveNodesSchema.extend({ type: z.literal("move_nodes") }),
    groupNodesSchema.extend({ type: z.literal("group_nodes"), id: z.string().optional() }),
    ungroupNodesSchema.extend({ type: z.literal("ungroup_nodes") }),
    groupMembersSchema.extend({ type: z.literal("set_group_members") }),
    z.object({ type: z.literal("delete_node"), id: z.string().optional(), ids: z.array(z.string()).optional(), nodeType: nodeTypeSchema.optional() }).passthrough(),
    z.object({ type: z.literal("delete_connections"), id: z.string().optional(), ids: z.array(z.string()).optional(), all: z.boolean().optional() }).passthrough(),
    z.object({ type: z.literal("connect_nodes"), id: z.string().optional(), fromNodeId: z.string(), toNodeId: z.string() }).passthrough(),
    z.object({ type: z.literal("set_viewport"), viewport: viewportSchema }).passthrough(),
    z.object({ type: z.literal("select_nodes"), ids: z.array(z.string()) }).passthrough(),
    z.object({ type: z.literal("run_generation"), nodeId: z.string(), mode: generationModeSchema.optional(), prompt: z.string().optional() }).passthrough(),
]);

const textNodeSchema = z.object({
    text: z.string(),
    title: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
});

const generationOptionsSchema = z.object({
    model: z.string().optional(),
    size: z.string().optional(),
    quality: z.string().optional(),
    count: z.number().optional(),
    seconds: z.string().optional(),
    vquality: z.string().optional(),
    generateAudio: z.string().optional(),
    watermark: z.string().optional(),
    videoMode: z.string().optional(),
    audioVoice: z.string().optional(),
    audioFormat: z.string().optional(),
    audioSpeed: z.string().optional(),
    audioInstructions: z.string().optional(),
});

const generationFlowSchema = z.object({
    prompt: z.string(),
    title: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    referenceNodeIds: z.array(z.string()).optional().describe("IDs of existing reference nodes or group nodes. Groups expand to their valid text, image, video, and audio members; the same asset is not used twice."),
});

export const toolInputSchemas = {
    canvas_get_state: z.object({ ids: z.array(z.string()).optional(), types: z.array(nodeTypeSchema).optional(), selectedOnly: z.boolean().optional(), groupId: z.string().optional(), keyword: z.string().optional(), includeConnections: z.boolean().optional(), offset: z.number().int().min(0).optional() }),
    canvas_get_nodes: z.object({ ids: z.array(z.string()).min(1).max(50) }),
    canvas_list_models: z.object({ capability: generationModeSchema.optional(), keyword: z.string().optional() }),
    canvas_apply_ops: z.object({ ops: z.array(canvasOpSchema).max(200) }),
    canvas_list_references: z.object({}),
    canvas_insert_media: z.object({ assetId: z.string().optional(), storageKey: z.string().optional(), title: z.string().optional(), x: z.number().optional(), y: z.number().optional() }),
    canvas_view_image: z.object({ nodeId: z.string().optional(), storageKey: z.string().optional() }),
    canvas_create_text_nodes: z.object({ items: z.array(textNodeSchema).min(1), x: z.number().optional(), y: z.number().optional(), gap: z.number().optional(), direction: z.enum(["row", "column"]).optional() }),
    canvas_create_generation_flow: generationFlowSchema.extend({ mode: generationModeSchema.optional(), autoRun: z.boolean().optional() }).merge(generationOptionsSchema),
    generation_get_status: z.object({ scope: z.enum(["all", "canvas", "image", "video"]).optional(), taskId: z.string().optional(), nodeIds: z.array(z.string()).optional(), limit: z.number().optional() }),
    prompts_search: z.object({ keyword: z.string().optional(), category: z.string().optional(), tags: z.array(z.string()).optional(), page: z.number().optional(), pageSize: z.number().optional() }),
    assets_list: z.object({ ids: z.array(z.string()).optional(), includeContent: z.boolean().optional(), kind: z.enum(["all", "text", "image", "video"]).optional(), keyword: z.string().optional(), page: z.number().optional(), pageSize: z.number().optional() }),
    assets_add: z.object({ kind: z.enum(["text", "image"]), title: z.string(), content: z.string().optional(), imageUrl: z.string().optional(), source: z.string().optional(), note: z.string().optional() }),
} satisfies Record<ToolName, z.AnyZodObject>;

export const toolDescriptions: Record<ToolName, string> = {
    canvas_get_state: "Reads a compact canvas overview: node IDs, types, titles, positions, sizes, statuses, group membership, and text previews. Filters can combine ids, types, selectedOnly, groupId, and keyword; includeConnections=false omits connections, otherwise related connections are returned. Returns at most 200 nodes at a time; when exceeded, truncated is true—use offset to page or narrow the filter. Read full text and generation parameters by ID with canvas_get_nodes. All positions are absolute canvas coordinates.",
    canvas_get_nodes: "Reads full text, generation parameters, media dimensions, and group membership for nodes by ids (up to 50); media encodings, historical image content, or internal fields are not returned. IDs that do not exist are listed in missingIds.",
    canvas_list_models: "Queries available model IDs, purposes, and the current default model, filterable by capability and keyword. Pass the returned id when generating; do not guess model names.",
    canvas_apply_ops: "Applies batch operations to the canvas and returns only this batch's changes and node IDs with generation submitted. ops accepts up to 200 operations; type supports add_node, update_node (title/position/width/height/metadata; use metadata.content for text and metadata.prompt for prompts), move_nodes (absolute coordinates or dx/dy), group_nodes, ungroup_nodes, set_group_members, delete_node, delete_connections, connect_nodes, set_viewport, select_nodes, run_generation (submittedNodeIds indicates submitted only). New nodes may specify an id for reference by later operations in the same batch; if a new node overlaps an existing node, it is shifted right automatically—rely on the returned position. A group is a real group: use group_nodes to group existing nodes, never substitute a text title; nested groups are unsupported; a group can be a connection source but not a target; moving a group moves its members in sync, and explicit member positions in the same batch take precedence; ungroup_nodes dissolves a group or removes members from it; set_group_members replaces full membership using nodeIds; deleting a group keeps its members, while deleting members requires explicitly listing their IDs.",
    canvas_list_references: "Lists the 50 most recently uploaded reference images in the current project's chat, returning storageKey, name, and original dimensions without image data.",
    canvas_insert_media: "Inserts an asset into the current canvas while preserving the original aspect ratio and returns the new node ID. assetId comes from assets_list and supports text, images, video, and audio; storageKey comes from canvas_list_references and inserts the original image uploaded in chat. Optional x and y specify the position; by default it is placed to the right of existing content. The node can then be used as referenceNodeIds in a generation flow. Do not use empty placeholder nodes or fabricate image URLs.",
    canvas_view_image: "Views image content: use nodeId to read an image node (for batch images, the first successful one), or storageKey to read images from assets, reference images, and node details. Returns an image scaled down to a long edge of 1024 for judging generation results or understanding reference images; view multiple images one at a time.",
    canvas_create_text_nodes: "Creates one or more text nodes; items specify text, title, and optional positions, with support for uniform arrangement.",
    canvas_create_generation_flow: "Creates a generation flow; mode selects text/image/video/audio, and referenceNodeIds reuses existing assets. autoRun=true submits generation; omit it or set false to only create the flow. Returns createdNodeIds, changed nodes, and submittedNodeIds; after submission, query results with generation_get_status.",
    generation_get_status: "Queries generation records for the current canvas and workbench. scope filters by source; taskId queries record IDs returned by the workbench; nodeIds queries canvas nodes. Batch results include success count, failure count, and local invocation IDs taskIds.",
    prompts_search: "Searches the prompt library (third-party prompt collections), supporting keyword, category, and tags filters and page/pageSize pagination; returns titles, prompts, categories, and tags.",
    assets_list: "Lists assets in the user's My Assets collection, supporting ids, kind, keyword, and pagination. By default returns only identifiers and summaries; includeContent=true reads full text on demand (up to 20 per page in that case) or image storage keys and dimensions, without media encodings.",
    assets_add: "Adds an asset to My Assets. For kind=text, pass text content in content; for kind=image, pass an image URL or dataURL in imageUrl. Optional title, source, and note may be included.",
};
