export function CanvasRefreshShell() {
    return (
        <main className="relative h-full min-h-0 overflow-hidden bg-page text-foreground">
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[var(--z-canvas-chrome)] flex max-w-full flex-wrap items-end gap-4 p-5" aria-hidden="true">
                <div className="flex min-w-0 max-w-full flex-col gap-4">
                    <div className="relative h-40 w-[240px] max-w-full overflow-hidden border border-border bg-surface">
                        <div className="fd-skeleton absolute left-7 top-7 h-5 w-12" />
                        <div className="fd-skeleton absolute left-28 top-16 h-6 w-16" />
                        <div className="fd-skeleton absolute bottom-7 left-16 h-8 w-20" />
                        <div className="absolute inset-5 border border-border" />
                    </div>

                    <div className="flex h-12 w-[260px] max-w-full items-center gap-2 overflow-hidden border border-border bg-surface px-2">
                        <div className="fd-skeleton size-8 shrink-0" />
                        <div className="fd-skeleton size-8 shrink-0" />
                        <div className="fd-skeleton h-1 min-w-8 flex-1" />
                        <div className="fd-skeleton h-4 w-10 shrink-0" />
                        <div className="fd-skeleton size-8 shrink-0" />
                    </div>
                </div>

                <div className="flex min-w-0 max-w-full justify-center" style={{ flex: "1 1 auto" }}>
                    <div className="flex h-12 max-w-full items-center gap-1 overflow-hidden px-1">
                        {Array.from({ length: 7 }).map((_, index) => (
                            <div key={index} className="fd-skeleton size-8 shrink-0" />
                        ))}
                    </div>
                </div>
            </div>
        </main>
    );
}
