import { ZeroKeyMark } from "@/components/ui/ZeroKeyLoader"

import { cn } from "@/lib/utils"

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <ZeroKeyMark
      role="status"
      aria-label="Loading"
      aria-hidden={undefined}
      className={cn("size-4", className)}
      {...props}
    />
  )
}

export { Spinner }
