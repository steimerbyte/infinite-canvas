import { useState } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Label } from "@infinite-canvas/plugin-sdk/ui/label";
import { RadioGroup, RadioGroupItem } from "@infinite-canvas/plugin-sdk/ui/radio-group";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import type { PluginContext, PluginSettings } from "@infinite-canvas/plugin-sdk";
import { Overview } from "../components/overview";
import { saveStatisticsSettings, type StatisticsSettings } from "../lib/statistics";
import { statistics } from "../setup";

function StatisticsPreferences({ ctx }: { ctx: PluginContext }) {
    const [value, setValue] = useState<StatisticsSettings>(() => statistics.getSnapshot().settings);
    const [saving, setSaving] = useState(false);
    const [result, setResult] = useState<"saved" | "failed">();
    return <form className="api-stats-settings" onSubmit={(event) => {
        event.preventDefault();
        setSaving(true);
        setResult(undefined);
        void saveStatisticsSettings(ctx, value).then(() => setResult("saved")).catch((error) => {
            console.error("[api-stats] settings save failed", error);
            setResult("failed");
        }).finally(() => setSaving(false));
    }}>
        <fieldset disabled={saving || ctx.signal.aborted}>
            <legend id="stats-period-label">Default time range</legend>
            <RadioGroup aria-labelledby="stats-period-label" value={value.defaultPeriod} disabled={saving || ctx.signal.aborted} className="api-stats-period-options" onValueChange={(period) => { setValue({ ...value, defaultPeriod: period as StatisticsSettings["defaultPeriod"] }); setResult(undefined); }}>
                {Object.entries({ today: "Today", week: "Last 7 days", month: "Last 30 days", all: "All time" }).map(([period, label]) => <Label key={period} htmlFor={`stats-period-${period}`} className="api-stats-period"><RadioGroupItem id={`stats-period-${period}`} value={period} />{label}</Label>)}
            </RadioGroup>
        </fieldset>
        <div className="api-stats-recording">
            <div className="api-stats-recording-label">
                <Label htmlFor="stats-recording">Record new calls</Label>
                <p id="stats-recording-description" className="api-stats-description">When paused, existing records are kept and calls already in progress still record their results.</p>
            </div>
            <Switch id="stats-recording" aria-describedby="stats-recording-description" checked={value.recordingEnabled} disabled={saving || ctx.signal.aborted} onCheckedChange={(checked) => { setValue({ ...value, recordingEnabled: checked }); setResult(undefined); }} />
        </div>
        <div className="api-stats-recording">
            <div className="api-stats-recording-label">
                <Label htmlFor="stats-payloads">Record request and response content</Label>
                <p id="stats-payloads-description" className="api-stats-description">Includes prompts, message text, model response text, and the actual requests and responses sent to the model service for image, audio, and video calls (including service URLs); stored only in local plugin storage. Secrets are masked, files such as images keep only their type and size, and prompts and response text are capped at 8,000 characters with the last 12 messages retained.</p>
            </div>
            <Switch id="stats-payloads" aria-describedby="stats-payloads-description" checked={value.capturePayloads !== false} disabled={saving || ctx.signal.aborted} onCheckedChange={(checked) => { setValue({ ...value, capturePayloads: checked }); setResult(undefined); }} />
        </div>
        <div className="api-stats-recording">
            <div className="api-stats-recording-label">
                <Label htmlFor="stats-sidebar">Show Call Statistics in sidebar</Label>
                <p id="stats-sidebar-description" className="api-stats-description">When enabled, a "Call Statistics" entry is added to the sidebar; you can also view it anytime in the "Call Statistics" tab here.</p>
            </div>
            <Switch id="stats-sidebar" aria-describedby="stats-sidebar-description" checked={value.showInSidebar} disabled={saving || ctx.signal.aborted} onCheckedChange={(checked) => { setValue({ ...value, showInSidebar: checked }); setResult(undefined); }} />
        </div>
        <div className="api-stats-settings-actions"><Button type="submit" disabled={saving || ctx.signal.aborted}>{saving ? "Saving…" : "Save settings"}</Button>{result ? <span role={result === "failed" ? "alert" : "status"} className="api-stats-caption">{result === "saved" ? "Settings saved" : "Could not save settings. Please try again."}</span> : null}</div>
    </form>;
}

export const settings: PluginSettings = { id: "api-stats:settings", title: "Statistics Settings", Content: StatisticsPreferences };
export const overview: PluginSettings = { id: "api-stats:overview", title: "Call Statistics", Content: ({ ctx }) => <Overview ctx={ctx} embedded /> };
