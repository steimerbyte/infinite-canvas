import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { settings as settingsPoint, statusWidgets } from "@infinite-canvas/plugin-sdk/builtin";
import { setup } from "./setup";
import { overview, settings } from "./settings/settings";
import { usageWidget } from "./status-widgets/usage";
import "./styles/statistics.css";

export default definePlugin({
    setup,
    contributions: [
        contribute(settingsPoint, { id: settings.id, value: settings }),
        contribute(settingsPoint, { id: overview.id, value: overview }),
        contribute(statusWidgets, { id: usageWidget.id, value: usageWidget }),
    ],
});
