"use client"

import * as React from "react"
import { UserRound, X } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { assigneeOptions, getAssigneeOption } from "../types"

type Props = {
  value?: string[]
  onChange: (value: string[]) => void
  disabled?: boolean
  showNames?: boolean
  className?: string
  contentClassName?: string
  avatarClassName?: string
  fallbackClassName?: string
  unassignedIconClassName?: string
}

export function AssigneeCombobox({
  value = [], onChange, disabled, showNames, className, contentClassName,
  avatarClassName, fallbackClassName, unassignedIconClassName,
}: Props) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [draft, setDraft] = React.useState<string[]>([])
  const options = [...new Map(assigneeOptions.map((option) => [option.id, option])).values()]
  const selected = value.map((id) => getAssigneeOption(id) ?? { id, name: id, initials: "?" })
  const names = selected.map(({ name }) => name).join(", ") || "Unassigned"
  const visible = options.filter(({ name, email }) => [name, email].some((text) => text?.toLowerCase().includes(query.trim().toLowerCase())))
  const allSelected = options.length > 0 && options.every(({ id }) => draft.includes(id))

  return (
    <Popover open={open} onOpenChange={(next) => {
      if (next) { setDraft(value); setQuery("") }
      setOpen(next)
    }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" aria-label={`Assignees: ${names}`} title={names}
          className={cn("h-8 min-w-8 rounded-md px-1.5", showNames && "w-full justify-start", className)}
          onClick={(event) => event.stopPropagation()}>
          {selected.length ? <span className="flex -space-x-1.5">
            {selected.slice(0, 3).map(({ id, name, initials }) => (
              <Avatar key={id} name={name} userId={id} className={cn("size-6 border-2 border-background", avatarClassName)}>
                <AvatarFallback className={cn("text-[9px]", fallbackClassName)}>{initials || name.slice(0, 2)}</AvatarFallback>
              </Avatar>
            ))}
            {selected.length > 3 && <span className="grid size-6 place-items-center rounded-full border-2 border-background bg-muted text-[9px]">+{selected.length - 3}</span>}
          </span> : <UserRound className={cn("size-4 text-muted-foreground", unassignedIconClassName)} aria-hidden="true" />}
          {showNames && <span className="truncate">{names}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className={cn("z-[100] w-64 max-w-[85vw] space-y-2 p-2", contentClassName)}
        onClick={(event) => event.stopPropagation()}>
        {disabled ? <p className="break-words px-2 py-1 text-sm">{names}</p> : <>
          <Input aria-label="Search project members" placeholder="Search members" value={query} onChange={(event) => setQuery(event.target.value)} />
          {draft.length > 0 && <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
            {draft.map((id) => {
              const name = getAssigneeOption(id)?.name ?? id
              return <button key={id} type="button" aria-label={`Remove ${name}`}
                className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs"
                onClick={() => setDraft((current) => current.filter((member) => member !== id))}>
                <span className="truncate">{name}</span><X className="size-3 shrink-0" aria-hidden="true" />
              </button>
            })}
          </div>}
          <label className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted">
            <input type="checkbox" checked={allSelected} disabled={!options.length}
              onChange={() => setDraft((current) => allSelected
                ? current.filter((id) => !options.some((option) => option.id === id))
                : [...new Set([...current, ...options.map(({ id }) => id)])])} />
            Select All Members
          </label>
          <div className="max-h-48 overflow-y-auto">
            {visible.map(({ id, name, initials }) => <label key={id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted">
              <input type="checkbox" checked={draft.includes(id)}
                onChange={() => setDraft((current) => current.includes(id) ? current.filter((member) => member !== id) : [...current, id])} />
              <Avatar name={name} userId={id} className="size-6"><AvatarFallback className="text-[9px]">{initials}</AvatarFallback></Avatar>
              <span className="truncate">{name}</span>
            </label>)}
            {!visible.length && <p className="p-2 text-xs text-muted-foreground">No members found.</p>}
          </div>
          <Button type="button" size="sm" className="w-full" onClick={() => { onChange(draft); setOpen(false) }}>Apply</Button>
        </>}
      </PopoverContent>
    </Popover>
  )
}
