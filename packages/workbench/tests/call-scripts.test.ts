import assert from "node:assert/strict";
import { test } from "node:test";
import { lexer, walkTokens } from "marked";
import { builtinCallScripts } from "@infinite-canvas/model-runtime/call-scripts/builtin";
import type { CallScript } from "@infinite-canvas/shared/models";

// Runs only the real script main; network, stream events, and asset conversion use fixed samples and need no account.
// For protocol basis and test scope, see apps/docs/content/docs/development/call-scripts.mdx "Input/Output Tests".
const root = "https://provider.example/gateway";
const imageUrl = "https://cdn.example/reference.png";
const lastImageUrl = "https://cdn.example/last.png";
const videoUrl = "https://cdn.example/result.mp4";
const audioUrl = "https://cdn.example/audio.mp3";
const imageData = "data:image/png;base64,AA==";
const videoData = "data:video/mp4;base64,AA==";
const audioData = "data:audio/wav;base64,AA==";
const imageBlob = new Blob(["image"], { type: "image/png" });
const videoBlob = new Blob(["video"], { type: "video/mp4" });
const audioBlob = new Blob(["audio"], { type: "audio/mpeg" });
const bearer = { Authorization: "Bearer test-key" };
const google = { "x-goog-api-key": "test-key" };
const messages = [
    { role: "system", content: "Please answer in Chinese" },
    { role: "user", content: "Hello" },
];
const options = {
    image: { size: "1024x1024", ratio: "1:1", resolution: "1K", quality: "high", count: 1, background: "transparent" },
    video: { mode: "frames", seconds: "6", size: "1280x720", resolution: "720p", ratio: "16:9", generateAudio: true, watermark: false },
    audio: { voice: "alloy", format: "mp3", speed: "1.25", instructions: "Read softly" },
    text: {},
};

type Input = {
    model?: string;
    images?: string[];
    videos?: string[];
    audios?: string[];
    messages?: unknown[];
    taskId?: string;
    options?: Record<string, unknown>;
};
type Request = {
    method: string;
    url: string;
    headers: Record<string, string>;
    data?: unknown;
    params?: Record<string, unknown>;
    responseType?: string;
};
type Step = Request & { response: unknown };
type Case = {
    name: string;
    input?: Input;
    steps: Step[];
    result?: unknown;
    deltas?: string[];
    error?: RegExp;
};
type Fixture = { id: string; cases: Case[] };

async function checkCase(script: CallScript, sample: Case) {
    const requests: Request[] = [];
    const deltas: string[] = [];
    const request = async (value: Request) => {
        const index = requests.length;
        requests.push(value);
        assert.ok(index < sample.steps.length, "Unexpected request");
        const response = sample.steps[index].response;
        if (response instanceof Error) throw response;
        return structuredClone(response);
    };
    const main = new Function(script.source + "\nreturn main;")();
    let result: unknown;
    let failure: unknown;
    try {
        result = await main({
            capability: script.capability,
            model: "test-model",
            baseUrl: root + "/v1",
            apiKey: "test-key",
            prompt: "Test prompt",
            systemPrompt: "Please answer in Chinese",
            reasoningEffort: "high",
            messages,
            images: [],
            videos: [],
            audios: [],
            ...sample.input,
            options: { ...options[script.capability], ...sample.input?.options },
            utils: {
                request,
                http: {
                    url: (path: string) => root + "/v1" + path,
                    post: (path: string, data: unknown, config: Partial<Request> = {}) => request({ method: "post", url: root + "/v1" + path, headers: bearer, data, ...config }),
                    get: (path: string, config: Partial<Request> = {}) => request({ method: "get", url: root + "/v1" + path, headers: bearer, ...config }),
                },
                stream: async (value: Request, onEvent: (event: unknown) => void) => {
                    const events = await request({ ...value, method: "post" }) as unknown[];
                    for (const event of events) onEvent(event);
                },
                onDelta: (text: string) => deltas.push(text),
                toBlob: async (source: string) => {
                    assert.ok([imageUrl, lastImageUrl, videoUrl, audioUrl].includes(source), "Unknown reference asset");
                    return source === videoUrl ? videoBlob : source === audioUrl ? audioBlob : imageBlob;
                },
                toDataUrl: async (source: string) => {
                    assert.ok([imageUrl, lastImageUrl, imageData, "blob:image", "blob:video", "blob:audio"].includes(source), "Unknown asset input");
                    return source === "blob:video" ? videoData : source === "blob:audio" ? audioData : imageData;
                },
                toPublicUrl: async (source: string) => {
                    assert.ok([imageUrl, lastImageUrl, videoUrl, audioUrl].includes(source), "Unknown public asset");
                    return source;
                },
                markdownImages: (text: string) => {
                    const urls: string[] = [];
                    walkTokens(lexer(text), (token) => { if (token.type === "image") urls.push(token.href); });
                    return urls;
                },
            },
        });
    } catch (error) {
        failure = error;
    }
    assert.equal(requests.length, sample.steps.length, "Unexpected number of requests");
    for (const [index, actual] of requests.entries()) {
        const { response, ...expected } = sample.steps[index];
        const data = actual.data instanceof FormData
            ? await Promise.all([...actual.data].map(async ([key, value]) => [key, typeof value === "string" ? value : { name: value.name, type: value.type, text: await value.text() }]))
            : actual.data;
        // timeout is handled by the existing call policy; compare path, auth, full body, and download type here.
        assert.deepEqual({ method: actual.method, url: actual.url, headers: actual.headers, data, params: actual.params, responseType: actual.responseType }, { data: undefined, params: undefined, responseType: undefined, ...expected });
    }
    if (sample.error) {
        assert.ok(failure instanceof Error, "Should reject this input or response");
        assert.match(failure.message, sample.error);
    } else {
        assert.ifError(failure);
        assert.deepEqual(result, sample.result);
        if (result instanceof Blob && sample.result instanceof Blob) {
            assert.equal(result.type, sample.result.type);
            assert.deepEqual(await result.arrayBuffer(), await sample.result.arrayBuffer());
        }
    }
    if (sample.deltas) assert.deepEqual(deltas, sample.deltas);
}

const fixtures: Fixture[] = [
    {
        id: "grok-image",
        cases: [
            {
                name: "Official text-to-image fields, batch count, and image URL",
                input: { model: "grok-imagine-image-2.0", options: { count: 2, resolution: "2K", quality: "medium" } },
                steps: [{
                    method: "post", url: root + "/v1/images/generations", headers: bearer,
                    data: { model: "grok-imagine-image-2.0", prompt: "Test prompt", n: 2, response_format: "url", aspect_ratio: "1:1", resolution: "2k", quality: "medium" },
                    response: { data: [{ url: imageUrl, mime_type: "image/jpeg" }, { url: lastImageUrl, mime_type: "image/png" }] },
                }],
                result: [{ url: imageUrl }, { url: lastImageUrl }],
            },
            {
                name: "Automatic settings omit size and quality and do not send Images-only fields",
                input: { model: "grok-imagine-image-2.0", options: { ratio: undefined, resolution: undefined, quality: undefined } },
                steps: [{
                    method: "post", url: root + "/v1/images/generations", headers: bearer,
                    data: { model: "grok-imagine-image-2.0", prompt: "Test prompt", n: 1, response_format: "url" },
                    response: { data: [{ url: imageUrl }] },
                }],
                result: [{ url: imageUrl }],
            },
            ...[imageUrl, "blob:image"].map((source): Case => ({
                name: "Single-image JSON edit: " + (source === imageUrl ? "keep public link" : "convert local image to Base64"),
                input: { model: "grok-imagine-image-2.0", images: [source], options: { quality: "low" } },
                steps: [{
                    method: "post", url: root + "/v1/images/edits", headers: bearer,
                    data: {
                        model: "grok-imagine-image-2.0", prompt: "Test prompt", n: 1, response_format: "url",
                        aspect_ratio: "1:1", resolution: "1k", quality: "low",
                        image: { type: "image_url", url: source === imageUrl ? imageUrl : imageData },
                    },
                    response: { data: [{ url: lastImageUrl }] },
                }],
                result: [{ url: lastImageUrl }],
            })),
            {
                name: "Multi-image JSON edit uses images, preserving image order and data URLs",
                input: { model: "grok-imagine-image-2.0", images: [imageData, lastImageUrl], options: { quality: undefined } },
                steps: [{
                    method: "post", url: root + "/v1/images/edits", headers: bearer,
                    data: {
                        model: "grok-imagine-image-2.0", prompt: "Test prompt", n: 1, response_format: "url",
                        aspect_ratio: "1:1", resolution: "1k",
                        images: [{ type: "image_url", url: imageData }, { type: "image_url", url: lastImageUrl }],
                    },
                    response: { data: [{ url: imageUrl }] },
                }],
                result: [{ url: imageUrl }],
            },
        ],
    },
    {
        id: "openai-image",
        cases: [{
            name: "Text-to-image fields and Base64 result",
            input: { model: "gpt-image-1" },
            steps: [{
                method: "post", url: root + "/v1/images/generations", headers: bearer,
                data: {
                    model: "gpt-image-1",
                    prompt: "Test prompt",
                    n: 1,
                    output_format: "png",
                    size: "1024x1024",
                    quality: "high",
                    background: "transparent",
                },
                response: { created: 123, data: [{ b64_json: "AA==" }] },
            }],
            result: [{ b64_json: "AA==" }],
        }],
    },
    {
        id: "openai-chat-image",
        cases: [{
            name: "Chat image generation reference image and structured image result",
            input: { images: [imageUrl] },
            steps: [{
                method: "post", url: root + "/v1/chat/completions", headers: bearer,
                data: {
                    model: "test-model",
                    messages: [{ role: "user", content: [{ type: "text", text: "Test prompt" }, { type: "image_url", image_url: { url: imageUrl } }] }],
                    modalities: ["text", "image"],
                    stream: false,
                    image_config: { aspect_ratio: "1:1", image_size: "1K" },
                },
                response: { choices: [{ finish_reason: "stop", message: { content: "Done", images: [{ type: "image_url", image_url: { url: imageData } }] } }] },
            }],
            result: [imageData],
        }],
    },
    {
        id: "openai-responses-image",
        cases: [{
            name: "Image tool request and mixed output parsing",
            input: { images: [imageUrl] },
            steps: [{
                method: "post", url: root + "/v1/responses", headers: bearer,
                data: {
                    model: "test-model",
                    input: [{ role: "user", content: [{ type: "input_text", text: "Test prompt" }, { type: "input_image", image_url: imageUrl }] }],
                    tools: [{ type: "image_generation", output_format: "png", size: "1024x1024", quality: "high", background: "transparent" }],
                    tool_choice: { type: "image_generation" },
                    stream: false,
                },
                response: { status: "completed", output: [{ type: "message", content: [] }, { type: "image_generation_call", status: "completed", result: "AA==" }] },
            }],
            result: [imageData],
        }],
    },
    {
        id: "gemini-image",
        cases: [{
            name: "Inline reference image, image settings, and mixed text/image result",
            input: { images: [imageData] },
            steps: [{
                method: "post", url: root + "/v1beta/models/test-model:generateContent", headers: google,
                data: {
                    contents: [{ role: "user", parts: [{ text: "Test prompt" }, { inlineData: { mimeType: "image/png", data: "AA==" } }] }],
                    generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "1:1", imageSize: "1K" } },
                },
                response: { candidates: [{ content: { parts: [{ text: "Done" }, { inlineData: { mimeType: "image/png", data: "AA==" } }, { fileData: { fileUri: imageUrl } }] } }] },
            }],
            result: [imageData, imageUrl],
        }],
    },
    {
        id: "agnes-image",
        cases: [{
            name: "Reference image extension fields and URL result",
            input: { images: [imageUrl] },
            steps: [{
                method: "post", url: root + "/v1/images/generations", headers: bearer,
                data: {
                    model: "test-model",
                    prompt: "Test prompt",
                    size: "1K",
                    ratio: "1:1",
                    extra_body: { image: [imageUrl], response_format: "b64_json" },
                },
                response: { data: [{ url: imageUrl }] },
            }],
            result: [{ url: imageUrl }],
        }],
    },
    {
        id: "openai-text",
        cases: [{
            name: "Responses request and streaming text accumulation",
            steps: [{
                method: "post", url: root + "/v1/responses", headers: bearer,
                data: { model: "test-model", input: messages, stream: true, reasoning: { effort: "high" } },
                response: [
                    { type: "response.output_text.delta", delta: "Hel" },
                    { type: "response.output_text.delta", delta: "lo" },
                    { type: "response.completed", response: { status: "completed" } },
                ],
            }],
            result: "Hello",
            deltas: ["Hel", "Hello", "Hello"],
        }],
    },
    {
        id: "openai-chat-text",
        cases: [{
            name: "Chat request, streaming deltas, and stop state",
            steps: [{
                method: "post", url: root + "/v1/chat/completions", headers: bearer,
                data: { model: "test-model", messages, stream: true, reasoning_effort: "high" },
                response: [
                    { choices: [{ delta: { content: "Hel" }, finish_reason: null }] },
                    { choices: [{ delta: { content: "lo" }, finish_reason: "stop" }] },
                ],
            }],
            result: "Hello",
            deltas: ["Hel", "Hello"],
        }],
    },
    {
        id: "anthropic-text",
        cases: [{
            name: "Separate system, messages, and text deltas",
            steps: [{
                method: "post", url: root + "/v1/messages",
                headers: { "x-api-key": "test-key", "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
                data: {
                    model: "test-model",
                    messages: [{ role: "user", content: "Hello" }],
                    system: [{ type: "text", text: "Please answer in Chinese" }],
                    max_tokens: 16384,
                    stream: true,
                },
                response: [
                    { type: "content_block_start", content_block: { type: "text", text: "Hel" } },
                    { type: "content_block_delta", delta: { type: "text_delta", text: "lo" } },
                    { type: "message_delta", delta: { stop_reason: "end_turn" } },
                    { type: "message_stop" },
                ],
            }],
            result: "Hello",
            deltas: ["Hel", "Hello", "Hello", "Hello"],
        }],
    },
    {
        id: "gemini-text",
        cases: [{
            name: "Gemini message structure, system prompt, and content accumulation",
            steps: [{
                method: "post", url: root + "/v1beta/models/test-model:streamGenerateContent?alt=sse", headers: google,
                data: {
                    contents: [{ role: "user", parts: [{ text: "Hello" }] }],
                    systemInstruction: { parts: [{ text: "Please answer in Chinese" }] },
                },
                response: [
                    { candidates: [{ content: { parts: [{ thought: true, text: "Internal thinking" }, { text: "Hel" }] } }] },
                    { candidates: [{ content: { parts: [{ text: "lo" }] }, finishReason: "STOP" }] },
                ],
            }],
            result: "Hello",
            deltas: ["Hel", "Hello"],
        }],
    },
    {
        id: "agnes-text",
        cases: [{
            name: "Raw message passthrough and text accumulation",
            steps: [{
                method: "post", url: root + "/v1/chat/completions", headers: bearer,
                data: { model: "test-model", messages, stream: true },
                response: [
                    { choices: [{ delta: { content: "Hel" } }] },
                    { choices: [{ delta: { content: "lo" }, finish_reason: "stop" }] },
                ],
            }],
            result: "Hello",
            deltas: ["Hel", "Hello"],
        }],
    },
    {
        id: "openai-audio",
        cases: [{
            name: "Speech voice, speed, and binary audio",
            steps: [{
                method: "post", url: root + "/v1/audio/speech", headers: bearer,
                data: {
                    model: "test-model",
                    input: "Test prompt",
                    voice: "alloy",
                    response_format: "mp3",
                    speed: 1.25,
                    instructions: "Read softly",
                },
                responseType: "blob",
                response: audioBlob,
            }],
            result: audioBlob,
        }],
    },
    {
        id: "openai-chat-audio",
        cases: [{
            name: "Chat audio, PCM format mapping, and Base64 result",
            input: { options: { format: "pcm" } },
            steps: [{
                method: "post", url: root + "/v1/chat/completions", headers: bearer,
                data: {
                    model: "test-model",
                    modalities: ["text", "audio"],
                    audio: { voice: "alloy", format: "pcm16" },
                    stream: false,
                    messages: [
                        { role: "system", content: "Read the user's text aloud verbatim. Do not answer or explain it.\nSpeak at 1.25 times normal speaking speed.\nRead softly" },
                        { role: "user", content: "Test prompt" },
                    ],
                },
                response: { choices: [{ finish_reason: "stop", message: { audio: { id: "audio-1", data: "AA==", transcript: "Test prompt" } } }] },
            }],
            result: { data: "AA==" },
        }],
    },
];

type VideoFixture = {
    id: string;
    create: Case;
    taskId?: string;
    query: Omit<Step, "response">;
    pending: unknown[];
    failed: unknown;
    completed: unknown;
    downloads?: Step[];
    result?: unknown;
    invalid?: Input;
};

const videoFixtures: VideoFixture[] = [
    {
        id: "grok2api-video",
        create: {
            name: "Grok2API strict JSON fields and request_id, omits audio and watermark switches",
            steps: [{
                method: "post", url: root + "/v1/videos/generations", headers: bearer,
                data: { model: "test-model", prompt: "Test prompt", duration: "6", aspect_ratio: "16:9", resolution: "720p" },
                response: { request_id: "task-1" },
            }],
            result: { id: "task-1" },
        },
        query: { method: "get", url: root + "/v1/videos/task-1", headers: bearer },
        pending: [{ status: "pending", progress: 30 }],
        failed: { status: "failed", error: { code: "generation_failed", message: "Mock service error" } },
        completed: { status: "done", video: { url: videoUrl, respect_moderation: true } },
        invalid: { images: [imageUrl, lastImageUrl] },
    },
    ...["openai-video", "openai-multimodal-video"].map((id): VideoFixture => ({
        id,
        create: {
            name: "Multipart form and task ID creation",
            input: { images: [imageUrl] },
            steps: [{
                method: "post", url: root + "/v1/videos", headers: bearer,
                data: id === "openai-video" ? [
                    ["model", "test-model"], ["prompt", "Test prompt"], ["seconds", "6"], ["size", "1280x720"],
                    ["input_reference", { name: "reference.png", type: "image/png", text: "image" }],
                ] : [
                    ["model", "test-model"], ["prompt", "Test prompt"], ["seconds", "6"], ["size", "1280x720"],
                    ["resolution_name", "720p"], ["generate_audio", "true"], ["watermark", "false"], ["mode", "frames"], ["ratio", "16:9"],
                    ["first_frame", { name: "ref.png", type: "image/png", text: "image" }],
                    ["images", { name: "ref.png", type: "image/png", text: "image" }],
                ],
                response: { id: "task-1", object: "video", status: "queued" },
            }],
            result: { id: "task-1" },
        },
        query: { method: "get", url: root + "/v1/videos/task-1", headers: bearer },
        pending: [{ id: "task-1", status: "queued" }, { id: "task-1", status: "in_progress", progress: 50 }],
        failed: { id: "task-1", status: "failed", error: { code: "generation_failed", message: "Mock service error" } },
        completed: { id: "task-1", status: "completed", progress: 100 },
        downloads: [{ method: "get", url: root + "/v1/videos/task-1/content", headers: bearer, responseType: "blob", response: videoBlob }],
        result: videoBlob,
        ...(id === "openai-video" ? { invalid: { videos: [videoUrl] } } : {}),
    })),
    {
        id: "gemini-video",
        taskId: "models/test-model/operations/task-1",
        create: {
            name: "Veo text-to-video parameters and operation name",
            steps: [{
                method: "post", url: root + "/v1beta/models/test-model:predictLongRunning", headers: google,
                data: {
                    instances: [{ prompt: "Test prompt" }],
                    parameters: { aspectRatio: "16:9", durationSeconds: 6, resolution: "720p" },
                },
                response: { name: "models/test-model/operations/task-1" },
            }],
            result: { id: "models/test-model/operations/task-1" },
        },
        query: { method: "get", url: root + "/v1beta/models/test-model/operations/task-1", headers: google },
        pending: [{ name: "models/test-model/operations/task-1", done: false }],
        failed: { done: true, error: { code: 3, message: "Mock service error" } },
        completed: { done: true, response: { generateVideoResponse: { generatedSamples: [{ video: { uri: videoUrl } }] } } },
        downloads: [{ method: "get", url: videoUrl, headers: google, responseType: "blob", response: videoBlob }],
        result: videoBlob,
    },
    {
        id: "agnes-video",
        create: {
            name: "Start/end frame request and video_id",
            input: { images: [imageUrl, lastImageUrl] },
            steps: [{
                method: "post", url: root + "/v1/videos", headers: bearer,
                data: {
                    model: "test-model",
                    prompt: "Test prompt",
                    mode: "keyframe",
                    seconds: "6",
                    size: "720P",
                    aspect_ratio: "16:9",
                    first_frame: imageUrl,
                    last_frame: lastImageUrl,
                },
                response: { video_id: "task-1" },
            }],
            result: { id: "task-1" },
        },
        query: { method: "get", url: root + "/agnesapi", headers: bearer, params: { video_id: "task-1", model_name: "test-model" } },
        pending: [{ status: "queued" }, { status: "in_progress" }],
        failed: { status: "failed", error: "Mock service error" },
        completed: { status: "completed", url: videoUrl },
    },
    {
        id: "seedance-video",
        create: {
            name: "Start/end frame roles, size, and task ID",
            input: { images: [imageUrl, lastImageUrl] },
            steps: [{
                method: "post", url: root + "/api/v3/contents/generations/tasks", headers: bearer,
                data: {
                    model: "test-model",
                    content: [
                        { type: "text", text: "Test prompt" },
                        { type: "image_url", image_url: { url: imageUrl }, role: "first_frame" },
                        { type: "image_url", image_url: { url: lastImageUrl }, role: "last_frame" },
                    ],
                    duration: 6,
                    resolution: "720p",
                    ratio: "adaptive",
                    generate_audio: true,
                    watermark: false,
                },
                response: { id: "task-1" },
            }],
            result: { id: "task-1" },
        },
        query: { method: "get", url: root + "/api/v3/contents/generations/tasks/task-1", headers: bearer },
        pending: [{ status: "queued" }, { status: "running" }],
        failed: { status: "failed", error: { code: "InvalidParameter", message: "Mock service error" } },
        completed: { status: "succeeded", content: { video_url: videoUrl } },
    },
    {
        id: "wan-video",
        create: {
            name: "Wan text-to-video request and async submission headers",
            input: { model: "wan2.6-t2v" },
            steps: [{
                method: "post", url: root + "/api/v1/services/aigc/video-generation/video-synthesis",
                headers: { ...bearer, "X-DashScope-Async": "enable" },
                data: { model: "wan2.6-t2v", input: { prompt: "Test prompt" }, parameters: { size: "1280*720", duration: 6 } },
                response: { output: { task_id: "task-1" } },
            }],
            result: { id: "task-1" },
        },
        query: { method: "get", url: root + "/api/v1/tasks/task-1", headers: bearer },
        pending: [{ output: { task_status: "PENDING" } }, { output: { task_status: "RUNNING" } }],
        failed: { output: { task_status: "FAILED", code: "InvalidParameter", message: "Mock service error" } },
        completed: { output: { task_status: "SUCCEEDED", video_url: videoUrl } },
        invalid: { model: "wan2.6-t2v", videos: [videoUrl] },
    },
    {
        id: "kling-video",
        create: {
            name: "Kling falls back to text-to-video without images; task records the creation type",
            steps: [{
                method: "post", url: root + "/v1/videos/text2video", headers: bearer,
                data: { model_name: "test-model", prompt: "Test prompt", duration: "6", aspect_ratio: "16:9" },
                response: { code: 0, data: { task_id: "task-1" } },
            }],
            result: { id: "text2video/task-1" },
        },
        taskId: "text2video/task-1",
        query: { method: "get", url: root + "/v1/videos/text2video/task-1", headers: bearer },
        pending: [{ code: 0, data: { task_status: "submitted" } }, { code: 0, data: { task_status: "processing" } }],
        failed: { code: 0, data: { task_status: "failed", task_status_msg: "Mock service error" } },
        completed: { code: 0, data: { task_status: "succeed", task_result: { videos: [{ url: videoUrl }] } } },
        invalid: { videos: [videoUrl] },
    },
    {
        id: "vidu-video",
        create: {
            name: "Vidu start/end frame request and Token auth",
            input: { images: [imageUrl, lastImageUrl] },
            steps: [{
                method: "post", url: root + "/ent/v2/start-end2video", headers: { Authorization: "Token test-key" },
                data: { model: "test-model", prompt: "Test prompt", duration: 6, resolution: "720p", images: [imageUrl, lastImageUrl] },
                response: { task_id: "task-1", state: "created" },
            }],
            result: { id: "task-1" },
        },
        query: { method: "get", url: root + "/ent/v2/tasks/task-1/creations", headers: { Authorization: "Token test-key" } },
        pending: [{ state: "created" }, { state: "queueing" }, { state: "processing" }],
        failed: { state: "failed", err_code: "ContentModeration" },
        completed: { id: "task-1", state: "success", err_code: "", creations: [{ id: "video-1", url: videoUrl }] },
        invalid: { videos: [videoUrl] },
    },
    {
        id: "hailuo-video",
        create: {
            name: "Hailuo start/end frames, resolution, and business success code",
            input: { images: [imageUrl, lastImageUrl] },
            steps: [{
                method: "post", url: root + "/v1/video_generation", headers: bearer,
                data: {
                    model: "test-model",
                    prompt: "Test prompt",
                    duration: 6,
                    resolution: "720P",
                    first_frame_image: imageUrl,
                    last_frame_image: lastImageUrl,
                },
                response: { task_id: "task-1", base_resp: { status_code: 0, status_msg: "success" } },
            }],
            result: { id: "task-1" },
        },
        query: { method: "get", url: root + "/v1/query/video_generation?task_id=task-1", headers: bearer },
        pending: ["Preparing", "Queueing", "Processing"].map((status) => ({ status, base_resp: { status_code: 0 } })),
        failed: { status: "Fail", base_resp: { status_code: 0, status_msg: "success" } },
        completed: { status: "Success", file_id: "file-1", base_resp: { status_code: 0 } },
        downloads: [{
            method: "get", url: root + "/v1/files/retrieve", headers: bearer,
            params: { file_id: "file-1" },
            response: { file: { file_id: "file-1", download_url: videoUrl }, base_resp: { status_code: 0 } },
        }],
        invalid: { images: [imageUrl, lastImageUrl, imageUrl] },
    },
    {
        id: "grok-video-generations",
        create: {
            name: "Grok start/end frame request and request_id",
            input: { images: [imageUrl, lastImageUrl] },
            steps: [{
                method: "post", url: root + "/v1/videos/generations", headers: bearer,
                data: {
                    model: "test-model",
                    prompt: "Test prompt",
                    duration: 6,
                    aspect_ratio: "16:9",
                    resolution: "720p",
                    generate_audio: true,
                    image: { url: imageUrl },
                    last_frame: { url: lastImageUrl },
                },
                response: { request_id: "task-1" },
            }],
            result: { id: "task-1" },
        },
        query: { method: "get", url: root + "/v1/videos/task-1", headers: bearer },
        pending: [{ status: "pending", progress: 30 }],
        failed: { status: "failed", error: { code: "generation_failed", message: "Mock service error" } },
        completed: { status: "done", video: { url: videoUrl, respect_moderation: true } },
        invalid: { videos: [videoUrl] },
    },
];

for (const video of videoFixtures) {
    fixtures.push({
        id: video.id,
        cases: [
            video.create,
            ...video.pending.map((response, index): Case => ({
                name: "Pending state " + (index + 1),
                input: { taskId: video.taskId || "task-1" },
                steps: [{ ...video.query, response }],
                result: { status: "pending" },
            })),
            {
                name: "Returns video or downloads the authenticated result when completed",
                input: { taskId: video.taskId || "task-1" },
                steps: [
                    { ...video.query, response: video.completed },
                    ...(video.downloads || []),
                ],
                result: { status: "completed", result: video.result || { url: videoUrl } },
            },
            {
                name: "Generation failure is terminal and does not return the service error body",
                input: { taskId: video.taskId || "task-1" },
                steps: [{ ...video.query, response: video.failed }],
                result: { status: "failed" },
            },
            ...(video.invalid ? [{ name: "Reject unsupported reference assets", input: video.invalid, steps: [], error: /SCRIPT_/ }] : []),
        ],
    });
}

const wan = fixtures.find((fixture) => fixture.id === "wan-video")!;
const wanModes = [
    {
        model: "wan2.6-i2v", images: [imageUrl], audios: [audioUrl], service: "video-generation",
        input: { prompt: "Test prompt", img_url: imageUrl, audio_url: audioUrl },
        parameters: { resolution: "720P", duration: 6 },
    },
    {
        model: "wan2.2-kf2v-flash", images: [imageUrl, lastImageUrl], service: "image2video",
        input: { prompt: "Test prompt", first_frame_url: imageUrl, last_frame_url: lastImageUrl },
        parameters: { resolution: "720P", duration: 6 },
    },
    {
        model: "wan2.2-s2v", images: [imageUrl], audios: [audioUrl], service: "image2video",
        input: { prompt: "Test prompt", image_url: imageUrl, audio_url: audioUrl },
        parameters: { resolution: "720P" },
    },
    {
        model: "wan3.0-video", images: [imageUrl], audios: [audioUrl], service: "video-generation",
        input: { prompt: "Test prompt", media: [{ type: "reference_image", url: imageUrl }, { type: "reference_audio", url: audioUrl }] },
        parameters: { resolution: "720P", ratio: "16:9", duration: 6, watermark: false, audio: true },
    },
    {
        model: "wan3.0-video", images: [imageUrl, lastImageUrl], service: "video-generation",
        input: { prompt: "Test prompt", media: [{ type: "first_frame", url: imageUrl }, { type: "last_frame", url: lastImageUrl }] },
        parameters: { resolution: "720P", ratio: "16:9", duration: 6, watermark: false, audio: true },
    },
    {
        model: "wan3.0-video", service: "video-generation", input: { prompt: "Test prompt" },
        parameters: { resolution: "720P", ratio: "16:9", duration: 6, watermark: false, audio: true },
    },
    {
        model: "wan2.7-i2v-2026-04-25", images: [imageUrl], audios: [audioUrl], service: "video-generation",
        input: { prompt: "Test prompt", media: [{ type: "first_frame", url: imageUrl }, { type: "driving_audio", url: audioUrl }] },
        parameters: { resolution: "720P", ratio: "16:9", duration: 6, watermark: false, audio: true },
    },
    {
        model: "wan2.7-r2v", images: [imageUrl], service: "video-generation",
        input: { prompt: "Test prompt", media: [{ type: "reference_image", url: imageUrl }] },
        parameters: { resolution: "720P", ratio: "16:9", duration: 6, watermark: false, audio: true },
    },
    {
        model: "wan2.7-t2v", audios: [audioUrl], service: "video-generation",
        input: { prompt: "Test prompt", audio_url: audioUrl },
        parameters: { resolution: "720P", ratio: "16:9", duration: 6 },
    },
];
for (const mode of wanModes) {
    wan.cases.push({
        name: mode.model + " automatically selects request format by model",
        input: { model: mode.model, images: mode.images ?? [], audios: mode.audios ?? [] },
        steps: [{
            method: "post", url: root + "/api/v1/services/aigc/" + mode.service + "/video-synthesis",
            headers: { ...bearer, "X-DashScope-Async": "enable" },
            data: { model: mode.model, input: mode.input, parameters: mode.parameters },
            response: { output: { task_id: "task-1" } },
        }],
        result: { id: "task-1" },
    });
}
for (const input of [
    { model: "wan2.2-kf2v-flash", images: [] },
    { model: "wan2.2-s2v", images: [imageUrl], audios: [] },
]) {
    wan.cases.push({ name: "Blocks creation when assets required by the model are missing", input, steps: [], error: /SCRIPT_/ });
}

const kling = fixtures.find((fixture) => fixture.id === "kling-video")!;
for (const images of [[imageUrl], [imageUrl, lastImageUrl]]) {
    kling.cases.push({
        name: "Kling automatically uses image-to-video with images, supporting start/end frames",
        input: { images },
        steps: [{
            method: "post", url: root + "/v1/videos/image2video", headers: bearer,
            data: { model_name: "test-model", prompt: "Test prompt", duration: "6", aspect_ratio: "16:9", image: imageUrl, ...(images.length === 2 ? { image_tail: lastImageUrl } : {}) },
            response: { code: 0, data: { task_id: "task-1" } },
        }],
        result: { id: "image2video/task-1" },
    });
}
for (const input of [{ audios: [audioUrl] }, { images: [imageUrl, lastImageUrl, imageUrl] }, { images: [imageUrl], options: { mode: "reference" } }]) {
    kling.cases.push({ name: "Reject unsupported asset combinations", input, steps: [], error: /SCRIPT_VIDEO_REFERENCES_UNSUPPORTED/ });
}

// JSON request and task response for chenyme/grok2api; the full field set matches the service's strict validation.
const grok2api = fixtures.find((fixture) => fixture.id === "grok2api-video")!;
const grok2apiCreate = grok2api.cases[0];
const grok2apiCases = [
    { name: "Public link first frame keeps original value", input: { images: [imageUrl] }, data: { image: { url: imageUrl } } },
    { name: "Local first frame converted to Base64", input: { images: ["blob:image"] }, data: { image: { url: imageData } } },
    { name: "Data URL first frame keeps original value", input: { images: [imageData] }, data: { image: { url: imageData } } },
    { name: "Single image reference does not become a first frame", input: { images: [imageUrl], options: { mode: "reference" } }, data: { reference_images: [{ url: imageUrl }] } },
    { name: "Multiple image references preserve order and convert local assets", input: { images: [imageUrl, "blob:image"], options: { mode: "reference" } }, data: { reference_images: [{ url: imageUrl }, { url: imageData }] } },
    { name: "Submits text-to-video when reference mode has no assets", input: { options: { mode: "reference" } }, data: {} },
    { name: "Disabled audio and enabled watermark still omit unsupported fields", input: { options: { generateAudio: false, watermark: true } }, data: {} },
];
for (const sample of grok2apiCases) {
    grok2api.cases.push({
        name: sample.name,
        input: sample.input,
        steps: [{
            ...grok2apiCreate.steps[0],
            data: { model: "test-model", prompt: "Test prompt", duration: "6", aspect_ratio: "16:9", resolution: "720p", ...sample.data },
        }],
        result: { id: "task-1" },
    });
}
for (const input of [{ videos: [videoUrl] }, { audios: [audioUrl] }]) {
    grok2api.cases.push({ name: "Reject video or audio file references", input, steps: [], error: /SCRIPT_VIDEO_REFERENCES_UNSUPPORTED/ });
}
for (const response of [{ error: { message: "Mock service error" } }, { id: "unexpected-id" }]) {
    grok2api.cases.push({
        ...grok2apiCreate,
        name: "Creation error or missing request_id does not return a successful task",
        steps: [{ ...grok2apiCreate.steps[0], response }],
        error: /video request failed/,
    });
}
for (const response of [
    { status: "expired" },
    { status: "done", video: { url: videoUrl, respect_moderation: false } },
    { status: "done", video: { respect_moderation: true } },
    { status: "pending", error: { message: "Mock service error" } },
]) {
    grok2api.cases.push({
        name: "Expired, unmoderated, empty result, and error responses all end the task",
        input: { taskId: "task/1" },
        steps: [{ method: "get", url: root + "/v1/videos/task%2F1", headers: bearer, response }],
        result: { status: "failed" },
    });
}

// xAI official JSON example: local assets use data URLs; audio file references require separate channel permissions.
const grokVideoEndpoint = root + "/v1/videos/";
const grokGenerations = fixtures.find((fixture) => fixture.id === "grok-video-generations")!;
const grokVideoCases = [
    { name: "Text-to-video, does not send empty reference list", input: {}, data: {} },
    { name: "Reference mode without assets is still text-to-video", input: { options: { mode: "reference" } }, data: {} },
    { name: "Local image converted to Base64 first frame, no object storage needed", input: { images: ["blob:image"] }, data: { image: { url: imageData } } },
    { name: "Data URL first frame keeps original value", input: { images: [imageData] }, data: { image: { url: imageData } } },
    { name: "Multiple image references", input: { images: [imageUrl, lastImageUrl], options: { mode: "reference" } }, data: { reference_images: [{ url: imageUrl }, { url: lastImageUrl }] } },
    { name: "Muted video", input: { options: { generateAudio: false } }, data: { generate_audio: false } },
    { name: "Start/end frames plus audio do not change image roles", input: { images: [imageUrl, lastImageUrl], audios: ["blob:audio"] }, data: { image: { url: imageUrl }, last_frame: { url: lastImageUrl }, reference_audios: [{ url: audioData }] } },
    { name: "Audio-only reference, does not send empty image list", input: { audios: [audioUrl] }, data: { reference_audios: [{ url: audioUrl }] } },
];
for (const sample of grokVideoCases) {
    grokGenerations.cases.push({
        name: sample.name,
        input: { ...sample.input, model: "grok-imagine-video-1.5" },
        steps: [{
            method: "post", url: grokVideoEndpoint + "generations", headers: bearer,
            data: { model: "grok-imagine-video-1.5", prompt: "Test prompt", duration: 6, aspect_ratio: "16:9", resolution: "720p", generate_audio: true, ...sample.data },
            response: { request_id: "task-1" },
        }],
        result: { id: "task-1" },
    });
}
for (const response of [{ error: { message: "Mock service error" } }, {}]) {
    const create = grokGenerations.cases[0];
    grokGenerations.cases.push({
        ...create,
        name: "Creation error or missing request_id does not return a successful task",
        steps: [{ ...create.steps[0], response }],
        error: /video request failed/,
    });
}
for (const response of [{ status: "expired" }, { status: "done", video: { url: videoUrl, respect_moderation: false } }, { status: "done", video: { respect_moderation: true } }]) {
    grokGenerations.cases.push({
        name: "Expired task, failed content moderation, or empty result does not return video",
        input: { taskId: "task-1" },
        steps: [{ method: "get", url: grokVideoEndpoint + "task-1", headers: bearer, response }],
        result: { status: "failed" },
    });
}

test("Every built-in script has independent input/output samples, and IDs are unique", () => {
    const actual = builtinCallScripts.map((script) => script.id).sort();
    const covered = fixtures.map((fixture) => fixture.id).sort();
    assert.equal(builtinCallScripts.some((script) => script.id.startsWith("newapi-")), false);
    for (const prefix of ["wan-", "kling-", "grok-video-"]) {
        assert.equal(builtinCallScripts.filter((script) => script.id.startsWith(prefix)).length, 1);
    }
    assert.equal(new Set(actual).size, actual.length);
    assert.equal(new Set(covered).size, covered.length);
    assert.deepEqual(covered, actual, "Keep test samples in sync when adding or removing built-in scripts");
});

for (const fixture of fixtures) {
    const script = builtinCallScripts.find((item) => item.id === fixture.id)!;
    test(`${script.name} [${fixture.id}]`, async (context) => {
        for (const sample of fixture.cases) {
            await context.test(sample.name, () => checkCase(script, sample));
        }
        const create = fixture.cases[0];
        await context.test("Request failure does not return a successful result", () => checkCase(script, {
            ...create,
            steps: [{ ...create.steps[0], response: new Error("Mock request failure") }],
            error: /Mock request failure/,
            deltas: undefined,
        }));
        if (script.capability === "image" || script.capability === "text" || fixture.id === "openai-chat-audio") {
            const error = { error: { message: "Mock service error" } };
            await context.test("Business error responses are rejected", () => checkCase(script, {
                ...create,
                steps: [{ ...create.steps[0], response: script.capability === "text" ? [error] : error }],
                error: /request failed/,
                deltas: undefined,
            }));
        }
    });
}
