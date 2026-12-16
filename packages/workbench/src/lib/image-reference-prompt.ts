import type { ReferenceImage } from "@workbench/types/image";

export function imageReferenceLabel(index: number) {
    return `Image ${index + 1}`;
}

export function buildImageReferencePromptText(prompt: string, references: ReferenceImage[]) {
    if (!references.length) return prompt;
    const labels = references.map((_, index) => imageReferenceLabel(index));
    return `Reference image numbers: ${labels.join(", ")}. Use these numbers to interpret image references in the prompt.\n\n${prompt}`;
}
