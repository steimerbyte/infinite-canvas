import { useId, type ReactNode } from "react";

export function CanvasSegments<T extends string | number>({ label, value, options, onChange, block = false, compact = false }: { label: string; value: T; options: readonly { value: T; label: ReactNode; disabled?: boolean }[]; onChange: (next: T) => void; block?: boolean; compact?: boolean }) {
    const name = useId();
    return <div role="radiogroup" aria-label={label} className={`${block ? "flex w-full" : "inline-flex"} rounded-none border border-border bg-well p-0.5`}>
        {options.map(option => <label key={option.value} className={`relative min-w-0 ${block ? "flex-1" : ""} ${option.disabled ? "cursor-not-allowed" : "cursor-pointer"}`}>
            <input type="radio" name={name} className="peer sr-only" checked={value === option.value} disabled={option.disabled} onChange={() => onChange(option.value)} />
            <span className={`flex items-center justify-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] peer-checked:bg-surface peer-checked:text-foreground peer-focus-visible:outline-1 peer-focus-visible:outline-offset-[-1px] peer-focus-visible:outline-(--fd-ring) peer-hover:text-foreground peer-disabled:opacity-40 ${compact ? "min-h-5 px-1.5 text-xs" : "min-h-7 px-2 text-sm"}`}>{option.label}</span>
        </label>)}
    </div>;
}
