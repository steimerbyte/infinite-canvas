import { Home } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Eyebrow } from "@workbench/components/ui/functional/primitives";

export default function NotFound() {
    return (
        <div className="flex h-full flex-col overflow-hidden text-foreground">
            <main className="flex h-full min-h-0 items-center justify-center overflow-y-auto px-6 py-10">
                <section className="w-full max-w-md border border-border bg-surface px-8 py-10 text-center">
                    <Eyebrow className="justify-center">404 / Not found</Eyebrow>
                    <h1 className="fd-display mt-4 text-4xl leading-tight sm:text-5xl">Page not found</h1>
                    <p className="mt-4 text-sm leading-6 text-muted-foreground">There is no page at this address; it may have been moved or merged into another entry point.</p>
                    <div className="mt-8 flex justify-center">
                        <Button asChild>
                            <Link to="/">
                                <Home className="size-4" />
                                Back to home
                            </Link>
                        </Button>
                    </div>
                </section>
            </main>
        </div>
    );
}
