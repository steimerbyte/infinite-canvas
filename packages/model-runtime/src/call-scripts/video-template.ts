import type { CallScript } from "@infinite-canvas/shared/models";
import { createCallScriptSource } from "./template.js";

/**
 * Generates complete video protocol source code that can be edited and exported separately.
 */
export function createVideoProtocolScript(id: string, name: string, path: string, description: string, brand: Pick<CallScript, "logo" | "invertInDark">, body: { query: string; create: string }, authorization = "Bearer"): CallScript {
    return {
        id,
        name,
        description: description.replaceAll("{root}", path),
        capability: "video",
        ...brand,
        source: createCallScriptSource("video", `const {
    model,
    prompt,
    images,
    videos,
    audios,
    taskId,
    options,
    baseUrl,
    apiKey,
    utils,
} = params;
// The channel may specify the service root URL or the full path below; preserve any subdirectory from deployment.
const path = ${JSON.stringify(path)};
const base = baseUrl.replace(/\\/$/, "");
const root = base.endsWith(path) ? base : base.replace(/\\/v1$/, "") + path;
const headers = {
    Authorization: ${JSON.stringify(authorization + " ")} + apiKey,
};
${body.query}
${body.create}`),
    };
}
