import type { AiTextMessage } from "@infinite-canvas/shared/model-execution";
import type { CanvasGenerationMode } from "@infinite-canvas/shared/canvas/schema/canvas";

export type PromptAiAction = "edit" | "structurize";

const STRUCTURIZE_SECTIONS: Record<CanvasGenerationMode, string> = {
    image: "Subject, Environment, Composition, Lighting, Color, Style, Details",
    video: "Subject, Action, Camera, Lighting, Color, Style, Details",
    audio: "Genre, Mood, Instruments, Tempo, Vocals, Production, Details",
    text: "Task, Context, Requirements, Constraints, Output",
};

export function promptAiMessages(action: PromptAiAction, mode: CanvasGenerationMode, prompt: string, referenceLabels: readonly string[] = [], editInstruction = ""): AiTextMessage[] {
    const requestedChange = editInstruction.trim();
    const instruction = action === "edit"
        ? `Rewrite the following prompt so it is clear, concrete, and effective for a ${mode} generation model.${requestedChange ? ` Apply the user's requested change: "${requestedChange}". Preserve the original intent, all concrete details, and all referenced content unless the user's requested change explicitly requires changing them.` : " Preserve the original intent, all concrete details, and all referenced content."} Keep reference labels (for example "Image 1") exactly as written. Return only the rewritten prompt, without explanations, quotation marks, or code fences.`
        : `Rewrite the following prompt as a structured prompt using labeled lines for the sections that fit the content, in this order: ${STRUCTURIZE_SECTIONS[mode]}. Preserve the original intent, all concrete details, and all reference labels. Do not invent new subjects or unrelated details. Return only the structured prompt, without explanations, quotation marks, or code fences.`;
    const parts = [instruction];
    if (referenceLabels.length > 0) {
        parts.push(`Keep these reference labels unchanged: ${referenceLabels.map((label) => `"${label}"`).join(", ")}`);
    }
    parts.push(`Prompt:\n${prompt}`);
    return [{ role: "user", content: parts.join("\n\n") }];
}

export function promptAiResult(text: string): string {
    const trimmed = text.trim();
    const match = /^```(?:[^\r\n`]*\r?\n)?([\s\S]*?)\r?\n?```$/.exec(trimmed);
    const body = match?.[1];
    return (body !== undefined && !body.includes("```") ? body : trimmed).trim();
}
