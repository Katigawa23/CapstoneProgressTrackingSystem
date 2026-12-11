import { CalendarDays } from "lucide-react"

export function ProjectSyTerm({ term }: { term?: string | null }) {
  const label = term?.trim() || "SY Term not assigned"
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={label}>
      <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  )
}
