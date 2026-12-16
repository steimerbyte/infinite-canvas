import { tool, zodSchema, type ToolSet } from "ai";
import { z } from "zod";
import { toolDescriptions, toolInputSchemas } from "@infinite-canvas/shared/canvas/tools/schemas";
import { runSiteTool } from "@workbench/lib/agent/agent-site-tools";

const siteSchemas = {
    canvas_list_models: toolInputSchemas.canvas_list_models,
    prompts_search: toolInputSchemas.prompts_search,
    assets_add: toolInputSchemas.assets_add,
} as const;

const planStepSchema = z.object({
    title: z.string().min(1),
    status: z.enum(["pending", "in_progress", "completed"]),
});

/** Generation tools only create confirmation cards; actual generation starts from the card after the user confirms. */
const imageParams = {
    model: z.string().optional().describe("Optional image model ID; must come from the model list"),
    quality: z.string().optional().describe("Image quality, e.g. auto, low, medium, high"),
    ratio: z.string().optional().describe("Aspect ratio, e.g. 1:1, 2:3, 16:9"),
    scale: z.string().optional().describe("Resolution tier, e.g. 1k, 2k, 4k, auto"),
    count: z.number().int().min(1).max(10).optional().describe("Number of images to generate"),
};

const videoParams = {
    model: z.string().optional().describe("Optional video model ID; must come from the model list"),
    ratio: z.string().optional().describe("Video aspect ratio, e.g. 16:9, 9:16, 1:1"),
    resolution: z.string().optional().describe("Resolution, e.g. 720, 1080"),
    seconds: z.number().optional().describe("Video duration (seconds)"),
    generateAudio: z.boolean().optional().describe("Whether to generate audio"),
    watermark: z.boolean().optional().describe("Whether to add a watermark"),
    mode: z.enum(["frames", "reference"]).optional().describe("First/last frame or omni-reference mode"),
};

const audioParams = {
    model: z.string().optional().describe("Optional audio model ID; must come from the model list"),
    voice: z.string().optional().describe("Voice value"),
    format: z.string().optional().describe("Audio format, e.g. mp3, wav"),
    speed: z.string().optional().describe("Speech speed, e.g. 1, 1.25"),
};

export function createCreateAgentTools(): ToolSet {
    return {
        generate_image: tool({
            description: "Prepare an image generation: only creates a confirmation card, nothing is generated immediately. Write the content to generate clearly in prompt; you may provide quality, ratio, scale, count as card defaults as needed (e.g. 1:1 and 9 images for a 3x3 sticker pack), and the user can still edit the model and parameters in the card. When you can tell what to generate, call it directly instead of asking first about adjustable details.",
            inputSchema: zodSchema(z.object({ prompt: z.string().min(1), ...imageParams })),
            execute: async (input) => ({ ok: true, status: "awaiting_confirmation", kind: "image", ...input, message: "Created an image generation card, awaiting user confirmation; nothing has been generated yet." }),
        }),
        generate_video: tool({
            description: "Prepare a video generation: only creates a confirmation card, nothing is generated immediately. Write the shot, action, and mood clearly in prompt; you may provide ratio, resolution, seconds, etc. as card defaults as needed, and the user can still edit the model and parameters in the card.",
            inputSchema: zodSchema(z.object({ prompt: z.string().min(1), ...videoParams })),
            execute: async (input) => ({ ok: true, status: "awaiting_confirmation", kind: "video", ...input, message: "Created a video generation card, awaiting user confirmation; nothing has been generated yet." }),
        }),
        generate_audio: tool({
            description: "Prepare an audio generation: only creates a confirmation card, nothing is generated immediately. Write the content, tone, and purpose clearly in prompt; you may provide voice, format, speed as card defaults as needed, and the user can still edit the model and parameters in the card.",
            inputSchema: zodSchema(z.object({ prompt: z.string().min(1), ...audioParams })),
            execute: async (input) => ({ ok: true, status: "awaiting_confirmation", kind: "audio", ...input, message: "Created an audio generation card, awaiting user confirmation; nothing has been generated yet." }),
        }),
        update_plan: tool({
            description: "Create or update an execution checklist for a task that needs multiple steps. On the first call list all steps and mark them all as pending; mark a step in_progress when starting it and completed when done. Every call submits the complete step list; do not omit unfinished steps. Keep it to 2-8 steps and do not call for a simple one-step request.",
            inputSchema: zodSchema(z.object({ steps: z.array(planStepSchema).min(1).max(12) })),
            execute: async ({ steps }) => ({ ok: true, steps, message: `Task plan updated with ${steps.length} item(s).` }),
        }),
        list_models: tool({
            description: toolDescriptions.canvas_list_models,
            inputSchema: zodSchema(siteSchemas.canvas_list_models),
            execute: async (input, { abortSignal }) => {
                try { return { ok: true, result: await runSiteTool("canvas_list_models", input as Record<string, unknown>, { signal: abortSignal }) }; }
                catch (error) {
                    if (abortSignal?.aborted) throw error;
                    console.error("[create-agent] list models", error);
                    return { ok: false, error: "Unable to read the model list right now. Please try again later." };
                }
            },
        }),
        search_prompts: tool({
            description: toolDescriptions.prompts_search,
            inputSchema: zodSchema(siteSchemas.prompts_search),
            execute: async (input, { abortSignal }) => {
                try { return { ok: true, result: await runSiteTool("prompts_search", input as Record<string, unknown>, { signal: abortSignal }) }; }
                catch (error) {
                    if (abortSignal?.aborted) throw error;
                    console.error("[create-agent] search prompts", error);
                    return { ok: false, error: "Prompt search did not complete. Please try again later." };
                }
            },
        }),
        add_asset: tool({
            description: toolDescriptions.assets_add,
            inputSchema: zodSchema(siteSchemas.assets_add),
            execute: async (input, { abortSignal }) => {
                try { return { ok: true, result: await runSiteTool("assets_add", input as Record<string, unknown>, { signal: abortSignal }) }; }
                catch (error) {
                    if (abortSignal?.aborted) throw error;
                    console.error("[create-agent] add asset", error);
                    return { ok: false, error: "Saving the asset did not complete. Check the title and content and try again." };
                }
            },
        }),
    };
}

export const createAgentSystemPrompt = "You are the creation assistant on the Create page. First determine whether the user wants an image, video, or audio, then call the corresponding tool: generate_image, generate_video, generate_audio. These tools only create confirmation cards and do not generate immediately; when calling, you may provide parameters as card defaults as needed (image quality/ratio/scale/count, video ratio/resolution/seconds, audio voice/format/speed), and the user can still edit them in the card. After calling, ask the user to confirm the model and parameters in the card; do not claim that generation has started or been submitted. When you can tell what to generate, immediately call the corresponding tool to create a card instead of asking first—the card itself is the confirmation step, and after the user confirms and generation completes, later steps continue automatically, so do not ask the user to send another message to nudge you. Details such as style, count, ratio, resolution, and reference images can all be adjusted in the card; do not ask the user about these adjustable items. Only ask a brief follow-up question when it is unclear what to create or generate at all. For tasks requiring multiple steps, first list the steps with update_plan; then each time you start or finish a step, call update_plan again with the complete step list so the new plan card appears at the current progress position, without rewriting earlier plans. Do not mark unfinished steps as completed. While a generation card is awaiting confirmation, output no further text and call no other tools; end this reply directly. It continues automatically after the user confirms or rejects. Reference images on the page are carried into generation cards automatically; do not ask the user to upload them again. Use list_models for the model list, search_prompts to search existing prompts, and add_asset to save assets. Content generated by tools appears automatically in the creation records; do not fabricate results or links that were not returned. If a tool fails, explain the suggested next step and do not expose keys or internal errors. Answer in Chinese and keep it concise.";
