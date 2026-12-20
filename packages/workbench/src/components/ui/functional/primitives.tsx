import type { ComponentProps, ReactNode } from "react";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";

/** Mono micro-label with functional `// LABEL //` slashes at 50% ink. */
export function Eyebrow({
    children,
    className,
    slashes = true,
    ...props
}: ComponentProps<"span"> & { slashes?: boolean }) {
    return (
        <span
            data-slot="eyebrow"
            className={cn("fd-eyebrow inline-flex items-baseline gap-1.5 text-label", className)}
            {...props}
        >
            {slashes ? <span aria-hidden className="opacity-50">//</span> : null}
            <span>{children}</span>
            {slashes ? <span aria-hidden className="opacity-50">//</span> : null}
        </span>
    );
}

/** Single 1px hairline boundary. Prefer this or row dividers over nested borders. */
export function Hairline({
    orientation = "horizontal",
    dashed = false,
    className,
}: {
    orientation?: "horizontal" | "vertical";
    dashed?: boolean;
    className?: string;
}) {
    if (orientation === "vertical") {
        return (
            <div
                role="separator"
                aria-orientation="vertical"
                data-slot="hairline"
                data-orientation="vertical"
                className={cn(
                    "w-px shrink-0 self-stretch",
                    dashed ? "bg-transparent border-l border-dashed border-border" : "bg-border",
                    className
                )}
            />
        );
    }
    return (
        <hr
            data-slot="hairline"
            className={cn(
                "w-full border-0",
                dashed ? "h-0 border-t border-dashed border-border" : "h-px bg-border",
                className
            )}
        />
    );
}

/** Zero-radius plate with one hairline boundary and an optional 36px mono strip. */
export function Plate({
    label,
    actions,
    tone = "surface",
    className,
    children,
    ...props
}: ComponentProps<"section"> & {
    label?: ReactNode;
    actions?: ReactNode;
    tone?: "surface" | "raised" | "well";
}) {
    return (
        <section
            data-slot="plate"
            data-tone={tone}
            className={cn(
                "flex min-w-0 flex-col rounded-none border border-border",
                tone === "well" ? "fd-well" : tone === "raised" ? "bg-surface-2" : "fd-plate bg-surface",
                className
            )}
            {...props}
        >
            {label || actions ? (
                <header className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-border px-3.5">
                    {label ? <Eyebrow className="truncate">{label}</Eyebrow> : <span aria-hidden />}
                    {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
                </header>
            ) : null}
            <div className="min-w-0 flex-1">{children}</div>
        </section>
    );
}

/** Compact action bar; `plain` variant drops the frame when it already sits in a plate strip. */
export function Toolbar({
    orientation = "horizontal",
    variant = "bar",
    className,
    ...props
}: ComponentProps<"div"> & {
    orientation?: "horizontal" | "vertical";
    variant?: "bar" | "plain";
}) {
    return (
        <div
            role="toolbar"
            aria-orientation={orientation}
            data-slot="toolbar"
            data-orientation={orientation}
            className={cn(
                "flex min-w-0 items-center gap-1.5",
                orientation === "vertical" ? "flex-col items-stretch" : "flex-row",
                variant === "bar" && "border border-border bg-surface px-2 py-1.5",
                className
            )}
            {...props}
        />
    );
}

/** Label + tabular numeral metric. Values stay mono/tabular; semantics only via tone. */
export function Metric({
    label,
    value,
    hint,
    tone = "default",
    className,
    ...props
}: ComponentProps<"div"> & {
    label: ReactNode;
    value: ReactNode;
    hint?: ReactNode;
    tone?: "default" | "positive" | "warning" | "error";
}) {
    return (
        <div data-slot="metric" className={cn("flex min-w-0 flex-col gap-1", className)} {...props}>
            <span className="fd-micro text-label">{label}</span>
            <span
                className={cn(
                    "fd-nums fd-display text-2xl leading-none",
                    tone === "positive" && "text-highlight",
                    tone === "warning" && "text-warning",
                    tone === "error" && "text-error",
                    tone === "default" && "text-foreground"
                )}
            >
                {value}
            </span>
            {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
        </div>
    );
}
