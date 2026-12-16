import type { CallScript } from "@infinite-canvas/shared/models";
import { createCallScriptSource } from "./template.js";

export const grok2apiScripts: CallScript[] = [
    {
        id: "grok2api-video",
        name: "Grok2API Protocol Video",
        description: "POST /v1/videos/generations\nQuery: GET /v1/videos/{request_id}\nSupports text-to-video, single first frame, and multi-image reference; does not support last frames, video, or audio assets. Audio and watermark are determined by the service.",
        logo: "/icons/grok.svg",
        invertInDark: true,
        capability: "video",
        source: createCallScriptSource("video", String.raw`const {
    model,
    prompt,
    images,
    videos,
    audios,
    taskId,
    options,
    utils,
} = params;
// chenyme/grok2api: creation returns request_id; query returns pending / done / failed.
if (taskId) {
    const state = await utils.http.get("/videos/" + encodeURIComponent(taskId));
    if (state.error) {
        return { status: "failed" };
    }
    if (state.status === "done" && state.video?.url && state.video.respect_moderation === true) {
        return {
            status: "completed",
            result: { url: state.video.url },
        };
    }
    if (state.status === "pending") {
        return { status: "pending" };
    }
    return { status: "failed" };
}
// Last-frame and audio/video file references are unsupported; do not drop assets or repurpose them.
if (
    videos.length ||
    audios.length ||
    (options.mode === "frames" && images.length > 1)
) {
    throw new Error("SCRIPT_VIDEO_REFERENCES_UNSUPPORTED");
}
// duration accepts an integer string; unsupported fields such as audio, watermark, and last frame must not be submitted.
const data = {
    model,
    prompt,
    duration: options.seconds,
    aspect_ratio: options.ratio,
    resolution: options.resolution,
};
const references = [];
for (const source of images) {
    references.push({
        url: source.startsWith("blob:") ? await utils.toDataUrl(source) : source,
    });
}
if (references.length) {
    if (options.mode === "reference") {
        data.reference_images = references;
    } else {
        data.image = references[0];
    }
}
const created = await utils.http.post("/videos/generations", data);
if (created.error || !created.request_id) {
    throw new Error("video request failed");
}
return { id: created.request_id };`),
    },
];
