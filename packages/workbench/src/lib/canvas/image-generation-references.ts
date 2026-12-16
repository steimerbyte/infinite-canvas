import type { ReferenceImage } from "@workbench/types/image";

/**
 * References sent with an image generation. Connected images make the run a fresh generation: the node's own image is
 * left out, so the model works from the connected images and the prompt instead of editing the existing picture.
 * Without connected images the node's own image stays the reference, which keeps the regenerate-in-place behavior.
 */
export function imageGenerationReferences(own: readonly ReferenceImage[], connected: readonly ReferenceImage[]): ReferenceImage[] {
    const source = connected.length ? [] : own;
    return [...new Map([...source, ...connected].map((image) => [image.id, image])).values()];
}
