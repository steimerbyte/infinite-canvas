import { useId } from "react";

export function ChannelSegments<T extends string>({ label, options, labels, value, onChange }: { label: string; options: readonly T[]; labels: Record<NoInfer<T>, string>; value: T; onChange: (next: T) => void }) {
    const name = useId();
    return <div role="radiogroup" aria-label={label} className="inline-flex items-center rounded-none border border-border bg-well p-0.5 text-muted-foreground">
        {options.map((option) => <label key={option} className="relative cursor-pointer">
            <input type="radio" name={name} className="peer sr-only" value={option} checked={value === option} onChange={() => onChange(option)} />
            <span className="block rounded-none border border-transparent px-2 leading-5 whitespace-nowrap transition-colors duration-200 ease-[var(--ease-default)] hover:text-foreground peer-checked:border-highlight-border peer-checked:bg-highlight-soft peer-checked:text-highlight peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">{labels[option]}</span>
        </label>)}
    </div>;
}
