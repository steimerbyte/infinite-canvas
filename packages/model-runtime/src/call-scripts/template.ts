import type { ModelCapability } from "@infinite-canvas/shared/models";

const optionDocs: Record<ModelCapability, string[]> = {
    image: [
        "@param {string|undefined} params.options.size Image pixel size, e.g. 1024x1024; unset when auto",
        "@param {string|undefined} params.options.ratio Original image aspect ratio, e.g. 16:9 or 1024:768; the script converts it to a ratio supported by the protocol",
        "@param {string|undefined} params.options.resolution Preset image resolution tier, e.g. 1K, 2K, 4K; unset for custom sizes, derived by the script as needed",
        "@param {string|undefined} params.options.quality Image quality",
        "@param {number} params.options.count Number of images to generate",
        "@param {string|undefined} params.options.background transparent means transparent background",
    ],
    video: [
        "@param {string} params.options.mode frames = first/last frames; reference = multi-asset reference",
        "@param {string} params.options.seconds Video duration in seconds",
        "@param {string|null} params.options.size Video pixel size; null when auto",
        "@param {string} params.options.resolution Video resolution, e.g. 720p, 1080p",
        "@param {string} params.options.ratio Video aspect ratio, e.g. 16:9",
        "@param {boolean} params.options.generateAudio Whether to generate audio",
        "@param {boolean} params.options.watermark Whether to add a watermark",
    ],
    text: [
        "@param {object|undefined} params.tools Canvas tools used in chat; when present, messages use the AI SDK ModelMessage format",
        "@param {function(string, object=):Promise<object>} params.utils.runTextAgent Uses the responses / chat-completions / anthropic / gemini protocol and returns {text,messages}, preserving tool-call context; the second parameter provides protocol-specific providerOptions and maxOutputTokens",
    ],
    audio: [
        "@param {string} params.options.voice Voice",
        "@param {string} params.options.format Audio format",
        "@param {string} params.options.speed Speech speed",
        "@param {string} params.options.instructions Reading style instructions",
    ],
};

const results: Record<ModelCapability, string> = {
    image: "@returns {Promise<Array<string|{url:string}|{b64_json:string}>>} Array of image URLs / data URLs, or objects containing url / b64_json",
    video: "@returns {Promise<object|string|Blob>} Creation returns {id}; query returns {status:'pending'|'failed'} or {status:'completed',result:{url}}; synchronous completion may also return a URL / Blob",
    text: "@returns {Promise<string|{text:string,messages:Array<object>}>} Plain text returns a string; tool mode returns the runTextAgent result",
    audio: "@returns {Promise<Blob|string|object>} Audio Blob, URL, data URL, Base64, or {url} / {b64_json}",
};

const destructuring: Record<ModelCapability, string> = {
    image: `const { model, prompt, images, options, utils } = params;
const {
    size,
    ratio,
    resolution,
    quality,
    count,
    background,
} = options;`,
    video: `const {
    model,
    prompt,
    images,
    videos,
    audios,
    taskId,
    options,
    utils,
} = params;
const {
    mode,
    seconds,
    size,
    resolution,
    ratio,
    generateAudio,
    watermark,
} = options;`,
    text: `const {
    model,
    messages,
    systemPrompt,
    reasoningEffort,
    utils,
} = params;`,
    audio: `const { model, prompt, options, utils } = params;
const {
    voice,
    format,
    speed,
    instructions,
} = options;`,
};

/**
 * Built-in sources and new templates share the same parameter comments; maintain them only here when adding parameters.
 */
export function createCallScriptSource(capability: ModelCapability, body = `${destructuring[capability]}\n\n// Call the service here and return the result; helper methods are available via utils.xxx.\nthrow new Error("SCRIPT_NOT_IMPLEMENTED");`) {
    const lines = [
        "Called by the app as main(params); no need to call it manually. Destructure from params as needed; new parameters do not break existing code.",
        "Break request config and body by field, indent nested objects by level; split long conditions, loops, and chains across lines.",
        "@param {object} params All parameters for this call",
        "@param {'image'|'video'|'text'|'audio'} params.capability Current purpose",
        "@param {string} params.model Model name, without channel prefix",
        "@param {string} params.baseUrl Channel service URL",
        "@param {string} params.apiKey Channel key; do not hardcode it in the source",
        "@param {string} params.prompt Prompt for this call; for image generation it already includes the system prompt",
        "@param {string} params.systemPrompt Original system prompt",
        "@param {string} params.reasoningEffort Text reasoning effort; auto means automatic",
        "@param {string[]} params.images Original reference image URLs (http / blob / data URL), in input order",
        "@param {string[]} params.videos Original reference video URLs (http / blob / data URL), in input order",
        "@param {string[]} params.audios Original reference audio URLs (http / blob / data URL), in input order",
        "Assets are not downloaded or converted in advance; call utils.toBlob / utils.toDataUrl from the script when a file or Base64 is needed.",
        "@param {Array<{role:string,content:string|Array<object>}>} params.messages Text chat messages, including the system message",
        "@param {string|undefined} params.taskId Unset when creating a video; set to the id returned by creation when querying",
        "@param {AbortSignal|undefined} params.signal Cancellation signal; requests in utils carry it automatically",
        "@param {object} params.options Generation settings for the current purpose; empty when querying a video task",
        ...optionDocs[capability],
        "@param {object} params.utils Helper methods; all requests automatically use the channel proxy and cancellation signal",
        "@param {object} params.utils.http Request methods that automatically use the channel key",
        "@param {function(string, object=, object=):Promise<unknown>} params.utils.http.post post(path, body, {headers,params,responseType}); automatic Bearer auth, relative paths are prefixed with /v1",
        "@param {function(string, object=):Promise<unknown>} params.utils.http.get get(path, {headers,params,responseType}); automatic Bearer auth, relative paths are prefixed with /v1",
        "@param {function(string):string} params.utils.http.url url(path); builds a request URL including /v1",
        "@param {function(object):Promise<unknown>} params.utils.request request({method,url,headers,data,params,responseType,timeout}); set auth yourself; relative URLs are not prefixed with /v1",
        "@param {function(object, function):Promise<void>} params.utils.stream stream({url,headers,data}, onEvent); reads SSE / JSON events one by one; set auth yourself",
        "@param {(function(string):void)|undefined} params.utils.onDelta Used for text; receives the complete text so far",
        "@param {function(function, function, object=):Promise<unknown>} params.utils.poll poll(request, extract, {intervalMs,timeoutMs}); continues when extract returns null / undefined / false; default interval 2500ms, timeout 300000ms",
        "@param {function(number):Promise<void>} params.utils.sleep sleep(ms); cancellable wait",
        "@param {function(string|Blob):Promise<Blob>} params.utils.toBlob Converts a URL / data URL / File to a Blob",
        "@param {function(string|Blob):Promise<string>} params.utils.toDataUrl Converts a URL / Blob / File to a data URL",
        "@param {function(string|Blob):Promise<string>} params.utils.toPublicUrl Returns existing public URLs as-is; uploads other assets to the S3-compatible object storage configured in Settings and returns a public link; prompts to complete Settings when not configured",
        "@param {function(string):Promise<string[]>} params.utils.markdownImages Extracts image links from Markdown (including reference-style images)",
        "@param {function(string):Promise<string[]>} params.utils.markdownLinks Extracts regular links from Markdown (including reference-style links and autolinks)",
        results[capability],
    ];
    return ["/**", ...lines.map((line) => ` * ${line}`), " */", "async function main(params) {", ...body.split("\n").map((line) => line ? `    ${line}` : ""), "}"].join("\n");
}
