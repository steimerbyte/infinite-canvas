import { ModelExecutionError, modelErrorMessages } from "@infinite-canvas/shared/model-http";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";

export const GENERATION_CANCELLED_MESSAGE = "Generation was stopped. Click Retry to run it again.";
export const MISSING_REFERENCE_IMAGES_MESSAGE = "The reference images for this edit are no longer available. Reconnect or replace them, then retry.";
export const PROVIDER_REJECTED_MESSAGE = "The model provider rejected this request. Check the prompt and inputs, then try again.";
export const CONNECTION_FAILED_MESSAGE = "Unable to reach the model service. Check the network and channel settings, then try again.";
export const GENERIC_GENERATION_MESSAGE = "Generation did not complete. Check the model settings and inputs, then try again.";

const INDEXED_DIMENSION_ERROR = /image\[(\d+)\]:(?:[^\n]*?)\b(?:image\s+)?(width|height)\s*(?:is|:|=)?\s*(\d+(?:\.\d+)?)\.?\s*(?:\(([^)]*)\))?/i;
const UNINDEXED_DIMENSION_ERROR = /\binvalid\s+param:?\s*image\s+(width|height)\s*(?:is|:|=)?\s*(\d+(?:\.\d+)?)\.?\s*(?:\(([^)]*)\))?/i;
const DIMENSIONS = /(?:>=|>|~)?\s*(\d+)\s*[x×]\s*(\d+)/i;
const ALLOWED_RANGE = /expected\s+in\s*\[\s*(\d+)\s*,\s*(\d+)\s*\]/i;

function describeImageDimensionError(text: string) {
    const indexed = INDEXED_DIMENSION_ERROR.exec(text);
    const unindexed = indexed ? null : UNINDEXED_DIMENSION_ERROR.exec(text);
    const match = indexed ?? unindexed;
    if (!match) return undefined;
    const index = indexed ? Number(indexed[1]) + 1 : undefined;
    const field = (indexed ? indexed[2] : unindexed![1]).toLowerCase() as "width" | "height";
    const rawValue = indexed ? indexed[3] : unindexed![2];
    const details = indexed ? indexed[4] : unindexed![3];
    const dimensions = details ? DIMENSIONS.exec(details) : null;
    const width = dimensions ? Number(dimensions[1]) : undefined;
    const height = dimensions ? Number(dimensions[2]) : undefined;
    const allowed = (details ? ALLOWED_RANGE.exec(details) : null) ?? ALLOWED_RANGE.exec(text);
    const min = allowed ? Number(allowed[1]) : undefined;
    const max = allowed ? Number(allowed[2]) : undefined;
    const actual = field === "width" ? (width ?? Number(rawValue)) : (height ?? Number(rawValue));
    const label = index ? `Image ${index}` : "A reference image";
    const size = width !== undefined && height !== undefined
        ? `${label} is ${width} × ${height} px`
        : `${label}'s ${field} is ${rawValue} px`;
    let requirement: string;
    if (min !== undefined && max !== undefined) {
        if (actual < min) requirement = `image generation needs at least ${min} px on each side (allowed: ${min}–${max} px)`;
        else if (actual > max) requirement = `image generation allows at most ${max} px on each side (allowed: ${min}–${max} px)`;
        else requirement = `the provider rejected its dimensions (allowed: ${min}–${max} px on each side)`;
    } else if (min !== undefined) {
        requirement = actual < min
            ? `image generation needs at least ${min} px on each side`
            : `image generation accepts images at least ${min} px on each side`;
    } else if (max !== undefined) {
        requirement = actual > max
            ? `image generation allows at most ${max} px on each side`
            : `image generation accepts images up to ${max} px on each side`;
    } else {
        requirement = "the provider rejected its dimensions";
    }
    const action = index ? "Resize or replace that image, then retry." : "Resize or replace the reference image, then retry.";
    return `${size}, but ${requirement}. ${action}`;
}

function isConnectionMessage(text: string) {
    return (
        /\bnetwork\s+error\b/i.test(text) ||
        /\bfailed\s+to\s+fetch\b/i.test(text) ||
        /\bload\s+failed\b/i.test(text) ||
        /\b(?:econnrefused|econnreset|etimedout|enotfound|err_network)\b/i.test(text) ||
        /\btimeout\s+of\s+\d+\s*ms\s+exceeded\b/i.test(text) ||
        /\bsocket\s+hang\s+up\b/i.test(text)
    );
}

function isProviderRejectionMessage(text: string) {
    return (
        /^image\[\d+\]\b/i.test(text) ||
        /^invalid\s+(?:param|parameter|request)\b/i.test(text) ||
        /\binvalid\s+param\s*[:=]/i.test(text) ||
        /\brequest\s+failed\b/i.test(text) ||
        /\b(?:status(?:\s+code)?|http)\s*[:=]?\s*[45]\d{2}\b/i.test(text) ||
        /\(\s*\d{3,5}\s*\)\s*$/.test(text) ||
        /\binvalid_api_key\b/i.test(text)
    );
}

function isRawTechnicalMessage(text: string) {
    return (
        /^\s*(?:uncaught\s+)?(?:[A-Za-z]*Error|DOMException)\s*:/.test(text) ||
        /(?:^|\n)\s+at\s+\S+/.test(text) ||
        /^\s*[\[{<]/.test(text) ||
        isProviderRejectionMessage(text) ||
        isConnectionMessage(text)
    );
}

function rawTechnicalFallback(text: string) {
    if (isConnectionMessage(text)) return CONNECTION_FAILED_MESSAGE;
    if (isProviderRejectionMessage(text)) return PROVIDER_REJECTED_MESSAGE;
    return GENERIC_GENERATION_MESSAGE;
}

function specialMessage(text: string) {
    if (/^request\s+cancelled\.?$/i.test(text)) return GENERATION_CANCELLED_MESSAGE;
    if (/^reference images are missing\b/i.test(text)) return MISSING_REFERENCE_IMAGES_MESSAGE;
    return describeImageDimensionError(text);
}

function knownModelMessage(code: string) {
    return Object.hasOwn(modelErrorMessages, code) ? modelErrorMessages[code as keyof typeof modelErrorMessages].trim() : undefined;
}

function modelCodeMessage(code: string) {
    const message = knownModelMessage(code);
    return message && !isRawTechnicalMessage(message) ? message : undefined;
}

/** Format error details stored on a node or slot; keeps actionable copy and translates legacy raw provider strings. */
export function formatGenerationErrorDetails(details: string | undefined): string {
    const text = details?.trim();
    if (!text) return "";
    const special = specialMessage(text);
    if (special) return special;
    return isRawTechnicalMessage(text) ? rawTechnicalFallback(text) : text;
}

/** Format any generation error into user-facing copy without exposing raw provider or HTTP details. */
export function formatGenerationError(error: unknown): string {
    if (error instanceof ModelExecutionError) {
        const detail = error.detail?.trim();
        if (detail) {
            const special = specialMessage(detail);
            if (special) return special;
            if (!isRawTechnicalMessage(detail)) return detail;
            const codeMessage = error.code === "MODEL_FAILED" || error.code === "MODEL_TASK_FAILED" ? undefined : modelCodeMessage(error.code);
            return codeMessage ?? rawTechnicalFallback(detail);
        }
        const codeMessage = modelCodeMessage(error.code);
        if (codeMessage) return codeMessage;
        return rawTechnicalFallback(knownModelMessage(error.code) ?? "");
    }
    if (error instanceof PluginError) return getPluginErrorMessage(error);
    const message = typeof error === "string" ? error : error instanceof Error ? error.message : "";
    return formatGenerationErrorDetails(message) || GENERIC_GENERATION_MESSAGE;
}
