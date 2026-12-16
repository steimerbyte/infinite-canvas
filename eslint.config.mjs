import tseslint from "typescript-eslint";

// The registration entry only assembles contributions imported from the conventional directories. Business logic belongs in contribution files or setup.ts.
const pluginEntry = {
    meta: { schema: [] },
    create(context) {
        function checkEntry(program) {
            const imports = new Map();
            const contributionFactories = new Set();
            let hasDefinePlugin = false;
            const register = program.body.find((node) => node.type === "ExportDefaultDeclaration");
            for (const node of program.body) {
                if (node === register) continue;
                if (node.type === "ImportDeclaration" && !node.specifiers.length && node.source.value.startsWith("./styles/")) continue;
                if (node.type !== "ImportDeclaration" || !node.specifiers.length) {
                    context.report({ node, message: "plugin.ts may contain only named or default imports and export default definePlugin({...})." });
                    continue;
                }
                for (const item of node.specifiers) {
                    imports.set(item.local.name, node.source.value);
                    if (node.source.value === "@infinite-canvas/plugin-sdk" && item.imported?.name === "definePlugin" && item.local.name === "definePlugin") hasDefinePlugin = true;
                    if (["@infinite-canvas/plugin-sdk", "@infinite-canvas/plugin-sdk/runtime"].includes(node.source.value) && item.imported?.name === "contribute") contributionFactories.add(item.local.name);
                }
            }

            const call = register?.declaration;
            if (call?.type !== "CallExpression" || call.callee.name !== "definePlugin" || !hasDefinePlugin || call.arguments.length !== 1 || call.arguments[0].type !== "ObjectExpression") {
                context.report({ node: register ?? program, message: "Import definePlugin from the SDK and default-export definePlugin({...}) directly." });
                return;
            }

            const imported = (node) => node?.type === "Identifier" && imports.has(node.name);
            function contribution(node) {
                if (node?.type !== "CallExpression" || !contributionFactories.has(node.callee.name) || node.arguments.length !== 2 || !imported(node.arguments[0])) return false;
                const value = node.arguments[1];
                if (value.type !== "ObjectExpression" || value.properties.length !== 2 || value.properties.some((item) => item.type !== "Property" || item.computed || item.method)) return false;
                const id = value.properties.find((item) => item.key.name === "id")?.value;
                const implementation = value.properties.find((item) => item.key.name === "value")?.value;
                return imported(implementation) && (id?.type === "Literal" && typeof id.value === "string" || id?.type === "MemberExpression" && !id.computed && imported(id.object));
            }
            for (const prop of call.arguments[0].properties) {
                if (prop.type !== "Property" || prop.computed) {
                    context.report({ node: prop, message: "Register each kind of contribution explicitly." });
                    continue;
                }
                const key = prop.key.name;
                const value = prop.value;
                if (key === "name" || key === "description") {
                    if (value?.type !== "Literal" || typeof value.value !== "string") context.report({ node: prop, message: "Write the plugin name and description as string literals." });
                } else if (key === "css" || key === "setup") {
                    const path = imports.get(value?.name);
                    if (key === "setup" ? path !== "./setup" : !path?.startsWith("./styles/")) {
                        context.report({ node: prop, message: key === "setup" ? "Import the setup function from ./setup." : "Import plugin styles from ./styles/." });
                    }
                } else {
                    const check = key === "extensionPoints" ? imported : key === "contributions" ? contribution : null;
                    if (!check || value?.type !== "ArrayExpression" || !value.elements.every(check)) {
                        context.report({ node: prop, message: "Import extension points from the public contract; assemble imported implementations as contributions with contribute(extensionPoint, { id, value }). The entry must not contain business logic." });
                    }
                }
            }
        }
        return { Program: checkEntry };
    },
};

export default [{
    files: ["packages/shared/src/**/*.ts"],
    languageOptions: { parser: tseslint.parser },
    rules: {
        "no-restricted-imports": ["error", { patterns: [{ group: ["../..", "../../**"], message: "Relative imports in shared must not go outside src." }, { regex: "^(?!\\.{1,2}/|zod$|semver$)", message: "shared may only depend on internal pure-data modules, Zod, and SemVer." }] }],
        "no-restricted-globals": ["error", "window", "document", "navigator", "localStorage", "indexedDB", "fetch", "process", "Buffer", "crypto", "globalThis", "global", "self"],
        "no-restricted-syntax": ["error", { selector: "ImportExpression", message: "shared must not use dynamic runtime imports." }, { selector: "CallExpression[callee.name='require']", message: "shared must not load CommonJS runtime modules." }],
    },
}, {
    files: ["plugins/*/src/**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
        "no-restricted-imports": ["error", { paths: [{ name: "@infinite-canvas/plugin-sdk", importNames: ["definePlugin"], message: "Call definePlugin only in src/plugin.ts." }] }],
    },
}, {
    files: ["plugins/*/src/plugin.ts"],
    plugins: { canvas: { rules: { "plugin-entry": pluginEntry } } },
    rules: { "no-restricted-imports": "off", "canvas/plugin-entry": "error" },
}];
