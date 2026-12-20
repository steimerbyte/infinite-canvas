import { z } from "zod";
import type { VideoTaskIdentity } from "./model-execution.js";
import type { ModelCallUpstream } from "./model-calls.js";

export const modelErrorMessages = {
    MODEL_LIST_AUTH: "Unable to fetch the model list. Check the group key and access permissions.",
    MODEL_LIST_LIMITED: "Too many model list requests or insufficient quota. Please try again later.",
    MODEL_LIST_CONNECTION: "Unable to connect to the model service. Check the channel URL and network, then try again.",
    MODEL_PROXY: "This request used the local proxy, but the connection failed. Start the local proxy, or turn off proxy mode in Settings > Local proxy and try again.",
    MODEL_LIST_FAILED: "Unable to fetch the model list right now. Check the channel URL and list format, then try again.",
    MODEL_CONFIG_MISSING: "The selected model configuration is no longer available. Check the channel, key, and call method, then try again.",
    MODEL_REFERENCE_MISSING: "Unable to read the reference asset. Select the asset again and retry.",
    MODEL_IMAGE_SIZE_INVALID: "A reference image cannot fit the allowed 128-8192 px range without distortion. Resize or replace the image, then try again.",
    MODEL_IMAGE_UNREADABLE: "Unable to read or decode a reference image. Resize or replace it with a valid image within 128-8192 px, then try again.",
    MODEL_FAILED: "Generation did not complete. Check the model configuration or try again later.",
    MODEL_AUTH: "Authentication failed. Check the API Key, plan permissions, or model permissions.",
    MODEL_INVALID_KEY: "Invalid token. Check whether the API Key is correct.",
    MODEL_LIMITED: "Request was rate-limited or quota is insufficient. Please try again later.",
    MODEL_NOT_FOUND: "Endpoint not found (404). Check the Base URL and model selection.",
    MODEL_BAD_GATEWAY: "Bad gateway (502). The API service is temporarily unavailable. Please try again later.",
    MODEL_BUSY: "Service is busy (503). Please try again later.",
    MODEL_TIMEOUT: "Request timed out; the API did not respond for a long time. Try again later or switch channels.",
    MODEL_NETWORK: "Network Error",
    MODEL_TASK_INTERRUPTED: "The local app has stopped and the generation result is unconfirmed. Check existing results before regenerating.",
    MODEL_TASK_RESUMABLE: "The local app restarted before this generation finished. The request is saved; click Retry to run it again.",
    MODEL_TASK_CANCELLED: "Stopped waiting for this generation.",
    MODEL_TASK_PAUSED: "Unable to retrieve the video result right now. You can check again later.",
    MODEL_TASK_CONFLICT: "This generation does not match the current content. Return to the original canvas or generation history to inspect it.",
    MODEL_VIDEO_CONNECTION_CHANGED: "The video task connection has changed. Restore the original channel URL and credentials before checking the original task.",
    MODEL_VIDEO_CONNECTION_UNVERIFIED: "Unable to verify the connection originally used by the video task. Check the task ID in the node info, then view the result on the original channel.",
    MODEL_LOCAL_VIDEO_CONNECTION_UNVERIFIED: "Unable to verify the connection originally used by the video task. Check the generation history on the channel used at submission, using the submission time and content.",
    MODEL_VIDEO_RECEIPT_UNSAVED: "The video task was submitted, but saving could not be confirmed. Click \"Check task status\" to retry.",
    MODEL_TASK_FAILED: "Video generation did not complete. Adjust the content or reference assets and try again.",
    MODEL_TASK_MISSING: "Generation task not found. Confirm that the workspace open now is the one where the task was submitted.",
    MODEL_UNAVAILABLE: "Unable to connect to the local app. Reopen the URL shown at startup and try again.",
    MODEL_RESULT_MISSING: "Unable to read the generation result. Check the task later or verify the model configuration.",
    SCRIPT_STORAGE_REQUIRED: "This reference asset needs a public link. First enter upload details in Settings > Object storage, or use a public link instead.",
    SCRIPT_STORAGE_PUBLIC_URL_REQUIRED: "Enter a publicly accessible URL in Object storage. Local or private network addresses cannot be used for generation.",
    SCRIPT_STORAGE_UPLOAD_FAILED: "Reference asset upload failed. Check the object storage URL, key, write permissions, and CORS settings, then try again.",
    SCRIPT_VIDEO_REFERENCES_UNSUPPORTED: "This call method does not support the current reference asset combination. Adjust the assets or switch call methods according to the script documentation.",
    SCRIPT_IMAGE_REQUIRED: "Connect a reference image and try again.",
    SCRIPT_IMAGE_AUDIO_REQUIRED: "This call method requires one image and one audio clip. Adjust the reference assets and try again.",
    SCRIPT_AUDIO_RESULT_MISSING: "The response contains no playable audio. Confirm that the selected model supports audio generation.",
    SCRIPT_REFERENCE_URL_REQUIRED: "Video reference assets for this call method require a public link. Replace the local file and try again.",
    SCRIPT_REFERENCE_READ_FAILED: "Unable to read the reference asset. Upload the asset again, or enable the local proxy in Settings and try again.",
    SCRIPT_IMAGE_SIZE_REQUIRED: "This call method requires an image size. Select a resolution and aspect ratio, then try again.",
    SCRIPT_ENTRY_REQUIRED: "The script must define main(params). Complete it using the initial template.",
    SCRIPT_NOT_IMPLEMENTED: "The script has no call content yet. Edit it first and try again.",
    SCRIPT_TEXT_INCOMPLETE: "The text is incomplete. Shorten the content request and try again.",
} as const;
export type ModelErrorCode = keyof typeof modelErrorMessages;

/** detail is the error explanation returned by the model service; show it directly if present, otherwise show the error code message. */
export class ModelExecutionError extends Error {
    constructor(public code: ModelErrorCode, public detail?: string) { super(detail ?? modelErrorMessages[code]); }
}

export type ModelMediaInput = { url?: string; storageKey?: string };
export const modelResourceSchema = z.object({ collection: z.enum(["images", "media"]), key: z.string() });
export type ModelResource = z.infer<typeof modelResourceSchema>;
export type ModelAsset = ModelResource & { mimeType: string };
export type ModelStreamEvent<T> = { type: "text"; text: string } | { type: "result"; result: T } | { type: "upstream"; upstream: ModelCallUpstream[] } | { type: "error"; code: ModelErrorCode; message?: string };

export function modelAssetUrl(asset: ModelAsset) {
    return `/api/assets/${asset.collection}/${encodeURIComponent(asset.key)}`;
}

export const modelCallSchema = z.object({
    groupId: z.string(), model: z.string(), scriptId: z.string(), script: z.string(), systemPrompt: z.string(),
    reasoningEffort: z.enum(["auto", "low", "medium", "high", "xhigh"]),
}).strict();
const sourceSchema = z.union([modelResourceSchema, z.object({ url: z.string().url() })]);
export const localModelRequestSchema = z.object({
    action: z.enum(["image", "audio", "text", "video", "video-query"]),
    call: modelCallSchema,
    prompt: z.string().optional(),
    images: z.array(sourceSchema).optional(),
    videos: z.array(sourceSchema).optional(),
    audios: z.array(sourceSchema).optional(),
    messages: z.array(z.object({ role: z.enum(["system", "user", "assistant"]), content: z.union([z.string(), z.array(z.union([z.object({ type: z.literal("text"), text: z.string() }), z.object({ type: z.literal("image_url"), image_url: sourceSchema })]))]) })).optional(),
    options: z.record(z.unknown()).optional(),
}).strict();
export type LocalModelRequest = z.infer<typeof localModelRequestSchema>;
export type ModelSource = z.infer<typeof sourceSchema>;

export const pluginTaskTargetSchema = z.object({ page: z.literal("plugin"), pluginId: z.string().min(1), packageName: z.string().min(1), projectId: z.string().min(1).optional(), workId: z.string().min(1).optional() }).strict();
export type PluginTaskTarget = z.infer<typeof pluginTaskTargetSchema>;
export function samePluginTaskTarget(first: PluginTaskTarget, second: PluginTaskTarget) {
    return first.pluginId === second.pluginId && first.packageName === second.packageName && first.projectId === second.projectId && first.workId === second.workId;
}
export const remoteVideoIdentitySchema = z.object({ id: z.string().min(1), model: z.string().min(1), scriptId: z.string().min(1), script: z.string().min(1) }).strict();
export const videoChannelFingerprintSchema = z.string().regex(/^[a-f0-9]{64}$/);
const pluginVideoResult = z.object({
    storageKey: z.string().min(1).optional(), url: z.string().url().regex(/^https?:\/\//i).optional(), mimeType: z.string().min(1),
    width: z.number().optional(), height: z.number().optional(), durationMs: z.number().optional(),
}).strict().refine((value) => (value.storageKey !== undefined) !== (value.url !== undefined));
const pluginVideoReceiptSchema = z.object({
    id: z.string().regex(/^[a-f0-9]{64}$/), target: pluginTaskTargetSchema,
    state: z.discriminatedUnion("status", [
        z.object({ status: z.literal("pending"), task: remoteVideoIdentitySchema, channelFingerprint: videoChannelFingerprintSchema }).strict(),
        z.object({ status: z.literal("failed") }).strict(),
        z.object({ status: z.literal("completed"), result: pluginVideoResult }).strict(),
    ]),
}).strict();
export type WebPluginVideoReceipt = z.infer<typeof pluginVideoReceiptSchema>;

export function storedPluginVideoReceipt(value: unknown, id: string, target: PluginTaskTarget) {
    const saved = pluginVideoReceiptSchema.safeParse(value);
    if (!saved.success || saved.data.id !== id || !samePluginTaskTarget(saved.data.target, target)) throw new ModelExecutionError("MODEL_TASK_CONFLICT");
    return saved.data;
}

/** Return the other query directly if it has already published a terminal state; only the original remote identity may complete first. */
export function finishPluginVideoReceipt(value: unknown, next: WebPluginVideoReceipt, previous: VideoTaskIdentity) {
    const saved = storedPluginVideoReceipt(value, next.id, next.target);
    if (next.state.status === "pending") throw new ModelExecutionError("MODEL_TASK_CONFLICT");
    if (saved.state.status !== "pending") return saved;
    const task = saved.state.task;
    if (task.id !== previous.id || task.model !== previous.model || task.scriptId !== previous.scriptId || task.script !== previous.script) throw new ModelExecutionError("MODEL_TASK_CONFLICT");
    return next;
}
export const modelTaskTargetSchema = z.discriminatedUnion("page", [
    z.object({ page: z.literal("canvas"), projectId: z.string(), nodeId: z.string(), slotId: z.string().optional() }).strict(),
    z.object({ page: z.enum(["image", "video"]), recordId: z.string() }).strict(),
    pluginTaskTargetSchema,
]);
export type ModelTaskTarget = z.infer<typeof modelTaskTargetSchema>;
export const taskSubmissionSchema = z.object({ taskId: z.string().min(1), target: modelTaskTargetSchema.optional(), request: localModelRequestSchema }).strict();

/** Public snapshot of the workspace task collection. Third-party identifiers, call scripts, and channel config are only used inside the service. */
export type ModelTask = {
    taskId: string;
    action: Exclude<LocalModelRequest["action"], "video-query">;
    status: "running" | "completed" | "failed" | "interrupted" | "cancelled" | "paused";
    revision: string;
    createdAt: number;
    updatedAt: number;
    model: string;
    target?: ModelTaskTarget;
    text?: string;
    result?: ModelAsset[] | ModelAsset | string;
    code?: ModelErrorCode;
    message?: string;
    /** The request actually sent to the model service during submission, for call statistics troubleshooting. */
    upstream?: ModelCallUpstream[];
};

export function assertModelTaskTarget(task: ModelTask, taskId: string, expected?: ModelTaskTarget): void {
    const actual = task.target;
    if (task.taskId !== taskId) throw new ModelExecutionError("MODEL_TASK_CONFLICT");
    if (!expected) return;
    if (expected.page === "plugin") {
        if (actual?.page === "plugin" && samePluginTaskTarget(actual, expected)) return;
    } else if (expected.page === "canvas") {
        if (actual?.page === "canvas" && actual.projectId === expected.projectId && actual.nodeId === expected.nodeId && actual.slotId === expected.slotId) return;
    } else if (actual?.page === expected.page && actual.recordId === expected.recordId) return;
    throw new ModelExecutionError("MODEL_TASK_CONFLICT");
}
