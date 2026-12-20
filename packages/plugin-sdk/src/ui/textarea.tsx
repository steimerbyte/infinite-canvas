import * as React from "react"
import { cn } from "./utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-none border border-input bg-well px-3 py-2 text-base text-foreground shadow-[inset_1px_1px_4px_var(--fd-well-shadow),inset_0_-1px_0_var(--fd-bevel)] transition-[border-color,box-shadow,background-color] duration-200 ease-[var(--ease-default)] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/40 md:text-sm dark:border-border-strong",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
