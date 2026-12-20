import { useRef } from "react";
import { CircleX, Search } from "lucide-react";

export function SidePanelSearch({ placeholder, value, onChange }: { placeholder: string; value: string; onChange: (value: string) => void }) {
    const input = useRef<HTMLInputElement>(null);
    return <div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-none border border-input bg-well px-2 text-foreground transition-colors duration-200 ease-[var(--ease-default)] focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
        <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <input ref={input} aria-label={placeholder} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)}
            className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-foreground outline-none placeholder:text-muted-foreground" />
        {value && <button type="button" aria-label="Clear search" className="grid size-5 shrink-0 place-items-center rounded-none text-muted-foreground transition-colors duration-200 ease-[var(--ease-terminal)] hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--fd-ring)" onClick={() => { onChange(""); input.current?.focus(); }}><CircleX className="size-3.5" /></button>}
    </div>;
}
