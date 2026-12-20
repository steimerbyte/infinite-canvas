"use client"

import * as React from "react"
import { cn } from "./utils"
import { Switch as SwitchPrimitive } from "radix-ui"

function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch inline-flex shrink-0 items-center rounded-none border border-border bg-well shadow-[inset_1px_1px_4px_var(--fd-well-shadow)] transition-[background-color,border-color] duration-200 ease-[var(--ease-default)] outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-[1.15rem] data-[size=default]:w-8 data-[size=sm]:h-3.5 data-[size=sm]:w-6 data-[state=checked]:border-highlight data-[state=checked]:bg-highlight-soft",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block rounded-none border border-border bg-foreground ring-0 transition-[transform,background-color,border-color] duration-200 ease-[var(--ease-terminal)] group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0 data-[state=checked]:border-highlight data-[state=checked]:bg-highlight"
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
