export const TAGS_PLACEHOLDER = "E.g.: rose, watercolor, painting, fanart, tutorial";

export const TAGS_INSTRUCTION = "Generate a concise comma-separated list of 5 to 10 descriptive tags for this image. Use lowercase words or short phrases, no numbering, no explanations, no hashtags. Return only the tags separated by commas.";

/** Keeps valid comma-separated output unchanged and converts common model list formatting into one comma-separated line. */
export function normalizeGeneratedTags(raw: string): string {
    const lines = raw.replace(/\r\n?/g, "\n").split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("```"));
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const token of lines.flatMap((line) => line.replace(/^(?:[-*•]+|\d+[.)])\s+/, "").split(","))) {
        const tag = token
            .replace(/^[#\s]+/, "")
            .replace(/^["'`]+|["'`]+$/g, "")
            .replace(/\s+/g, " ")
            .trim();
        if (!tag) continue;
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tags.push(tag);
    }
    return tags.join(", ");
}
