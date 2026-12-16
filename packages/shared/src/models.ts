export const modelCapabilities = ["image", "video", "text", "audio"] as const;
export type ModelCapability = typeof modelCapabilities[number];

export type ModelOption = {
    /**
     * Model identifier used when calling.
     */
    value: string;
    /**
     * Model display name.
     */
    label: string;
};

/** Value types a call script can declare for one of its own parameters. */
export type CallScriptOptionValue = string | number | boolean;

/**
 * A parameter a call script declares so the host can render a control and send the value as an API field.
 * Keys are snake_case because they map to the API field names of the protocol the script calls.
 */
export type CallScriptOption =
    | { key: string; label: string; type: "select"; values: { value: string; label: string }[]; default?: string; help?: string }
    | { key: string; label: string; type: "toggle"; default?: boolean; help?: string }
    | { key: string; label: string; type: "number"; min?: number; max?: number; step?: number; default?: number; help?: string }
    | { key: string; label: string; type: "text"; placeholder?: string; default?: string; help?: string };

export type CallScript = {
    /**
     * Unique identifier in the script library; models use it to choose a call method.
     */
    id: string;
    /**
     * Name shown in the selection panel.
     */
    name: string;
    /**
     * Short description to help users choose.
     */
    description: string;
    /**
     * Optional Logo URL or data URL.
     */
    logo?: string;
    /**
     * Invert the monochrome Logo in dark themes.
     */
    invertInDark?: boolean;
    /**
     * The only use this script applies to.
     */
    capability: ModelCapability;
    /**
     * Full editable source for the current use.
     */
    source: string;
    /**
     * Parameters this script reads from the request options; the host renders them instead of the generic panel controls.
     */
    options?: CallScriptOption[];
};
