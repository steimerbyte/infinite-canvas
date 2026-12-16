import type { CallScript, CallScriptOption, CallScriptOptionValue } from "@infinite-canvas/shared/models";

import { defaultCallScriptId } from "@workbench/lib/model-utils";
import { findGroupModel, type AiConfig } from "@workbench/stores/use-config-store";
import { listCallScripts } from "@workbench/stores/use-call-script-store";

/** Declared keys map to API field names, so only snake_case keys are accepted. */
const optionKeyPattern = /^[a-z][a-z0-9_]*$/;

/** The options a script declares, ignoring entries that cannot be rendered or sent. */
export function declaredScriptOptions(script?: CallScript): CallScriptOption[] {
    const options = script?.options;
    if (!Array.isArray(options)) return [];
    return options.filter((option): option is CallScriptOption => {
        if (!option || typeof option.key !== "string" || !optionKeyPattern.test(option.key)) return false;
        if (typeof option.label !== "string" || !option.label.trim()) return false;
        if (option.type === "select") return Array.isArray(option.values) && option.values.some((item) => item && typeof item.value === "string");
        return option.type === "toggle" || option.type === "number" || option.type === "text";
    });
}

/** The call script the given model value would use; mirrors resolveModelRequestConfig without throwing. */
export function resolveCallScript(config: AiConfig, value: string, scripts: CallScript[] = listCallScripts()): CallScript | undefined {
    const model = findGroupModel(config, value)?.model;
    if (!model) return undefined;
    const scriptId = model.scriptId ?? defaultCallScriptId(model.name, model.capability);
    return scripts.find((item) => item.id === scriptId);
}

/** One option value: the stored value when it is still allowed, otherwise the declared default. */
export function scriptOptionValue(option: CallScriptOption, stored?: CallScriptOptionValue): CallScriptOptionValue {
    if (option.type === "select") {
        const allowed = (option.values ?? []).filter((item) => item && typeof item.value === "string");
        if (typeof stored === "string" && allowed.some((item) => item.value === stored)) return stored;
        if (typeof option.default === "string" && allowed.some((item) => item.value === option.default)) return option.default;
        return allowed[0]?.value ?? "";
    }
    if (option.type === "toggle") return typeof stored === "boolean" ? stored : option.default === true;
    if (option.type === "number") {
        const allowed = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
            && (option.min === undefined || value >= option.min) && (option.max === undefined || value <= option.max);
        if (allowed(stored)) return stored;
        if (allowed(option.default)) return option.default;
        return option.min ?? 0;
    }
    return typeof stored === "string" ? stored : option.default ?? "";
}

/** Declared keys only, defaults applied, unknown stored keys dropped. */
export function resolveScriptOptionValues(options: CallScriptOption[], stored?: Record<string, CallScriptOptionValue>): Record<string, CallScriptOptionValue> {
    return Object.fromEntries(options.map((option) => [option.key, scriptOptionValue(option, stored?.[option.key])]));
}
