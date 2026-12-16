export function CanvasRefreshShell() {
    return (
        <main className="relative h-full min-h-0 overflow-hidden bg-background text-foreground">
            <div
                className="absolute inset-0 opacity-60"
                style={{
                    backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)",
                    backgroundSize: "28px 28px",
                }}
            />

            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[var(--z-canvas-chrome)] flex max-w-full flex-wrap items-end gap-4 p-5" aria-hidden="true">
                <div className="flex min-w-0 max-w-full flex-col gap-4">
                    <div className="relative h-40 w-[240px] max-w-full overflow-hidden rounded-lg border shadow-2xl backdrop-blur-sm" style={{ background: "var(--background)", borderColor: "var(--border)" }}>
                        <div className="absolute left-7 top-7 h-5 w-12 rounded-sm bg-current opacity-10" />
                        <div className="absolute left-28 top-16 h-6 w-16 rounded-sm bg-current opacity-10" />
                        <div className="absolute bottom-7 left-16 h-8 w-20 rounded-sm bg-current opacity-10" />
                        <div className="absolute inset-5 rounded border border-current opacity-15" />
                    </div>

                    <div className="thin-scrollbar flex h-14 w-[260px] max-w-full items-center gap-2 overflow-x-auto rounded-xl border px-2 shadow-lg backdrop-blur" style={{ background: "var(--background)", borderColor: "var(--border)" }}>
                        <div className="size-8 shrink-0 rounded-md bg-current opacity-10" />
                        <div className="size-8 shrink-0 rounded-md bg-current opacity-10" />
                        <div className="h-1 min-w-8 flex-1 rounded-full bg-current opacity-10" />
                        <div className="h-4 w-10 shrink-0 rounded bg-current opacity-10" />
                        <div className="size-8 shrink-0 rounded-md bg-current opacity-10" />
                    </div>
                </div>

                <div className="flex min-w-0 max-w-full justify-center" style={{ flex: "1 1 auto" }}>
                    <div className="thin-scrollbar flex h-14 max-w-full items-center gap-1 overflow-x-auto rounded-xl border px-2 shadow-lg backdrop-blur" style={{ background: "var(--background)", borderColor: "var(--border)" }}>
                        {Array.from({ length: 7 }).map((_, index) => (
                            <div key={index} className="size-8 shrink-0 rounded-md bg-current opacity-10" />
                        ))}
                    </div>
                </div>
            </div>
        </main>
    );
}
