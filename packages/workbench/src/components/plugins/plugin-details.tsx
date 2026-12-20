import { lazy, Suspense, useEffect, useState } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { pluginDisplayVersion, type InstalledPlugin } from "@infinite-canvas/shared/plugins";
import { readPluginAsset } from "@workbench/lib/plugins/manager";

import "./plugin-readme.css";

const Streamdown = lazy(() => import("streamdown").then(({ Streamdown }) => ({ default: Streamdown })));

export function PluginDetails({ record }: { record: InstalledPlugin }) {
    const [content, setContent] = useState<string>();
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    const pkg = record.package;
    useEffect(() => {
        let active = true;
        setContent(undefined);
        setFailed(false);
        if (pkg.infiniteCanvas.readme) {
            void readPluginAsset(record, "readme").then((value) => { if (active) setContent(value); }).catch((error) => {
                console.error("[plugins] readme unavailable", error);
                if (active) setFailed(true);
            });
        }
        return () => { active = false; };
    }, [record, pkg.infiniteCanvas.readme, retry]);
    return <div className="space-y-6">
        {pkg.description ? <p className="m-0 text-sm leading-6 text-foreground">{pkg.description}</p> : null}
        <dl className="m-0 flex flex-wrap gap-x-8 gap-y-3 text-sm">
            {pluginDisplayVersion(pkg) ? <div><dt className="fd-micro text-label">Version</dt><dd className="fd-nums mt-1 text-foreground">{pluginDisplayVersion(pkg)}</dd></div> : null}
            {pkg.author ? <div><dt className="fd-micro text-label">Author</dt><dd className="mt-1 text-foreground">{pkg.author}</dd></div> : null}
        </dl>
        {failed ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-none border border-error-border bg-error-soft px-3 py-2 text-sm text-error"><span className="min-w-0 flex-1">Plugin details cannot be loaded right now. Please try again.</span><Button variant="outline" size="sm" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>
            : !pkg.infiniteCanvas.readme ? null
            : content === undefined ? <p role="status" className="py-8 text-sm text-muted-foreground">Loading instructions…</p>
            : <Suspense fallback={<p role="status" className="py-8 text-sm text-muted-foreground">Loading instructions…</p>}><Streamdown mode="static" skipHtml className="plugin-readme" controls={false} lineNumbers={false}>{content}</Streamdown></Suspense>}
    </div>;
}
