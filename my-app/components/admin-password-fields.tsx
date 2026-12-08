"use client"

import { useState, type ComponentProps } from "react"
import { Check, Circle, Eye, EyeOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { getAdminPasswordChecks } from "@/lib/admin-password-policy"

export function PasswordField({ label, ...props }: ComponentProps<typeof Input> & { label: string }) {
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  return (
    <div className="grid gap-1 text-sm">
      <label htmlFor={props.id}>{label}</label>
      <div className="relative">
        <Input {...props} type={visible ? "text" : "password"} className="pr-10 [&::-ms-reveal]:hidden" />
        <Button type="button" variant="ghost" size="icon"
          className="absolute inset-y-0 right-0 h-full w-9 text-muted-foreground"
          aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          aria-controls={props.id} onClick={() => setVisible((value) => !value)}>
          <Icon aria-hidden="true" className="size-4" />
        </Button>
      </div>
    </div>
  )
}

export function PasswordChecklist({ id, checks, showUnmetErrors = false }: { id: string; showUnmetErrors?: boolean; checks: ReturnType<typeof getAdminPasswordChecks> }) {
  if (!checks.length) return null
  return (
    <ul id={id} className="mt-1 grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
      {checks.map(({ label, met }) => {
        const Icon = met ? Check : Circle
        return (
          <li key={label} className={`flex items-center gap-1.5 ${met ? "text-emerald-700 dark:text-emerald-400" : showUnmetErrors ? "text-destructive" : "text-muted-foreground"}`}>
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            {label}<span className="sr-only">{met ? " (met)" : " (not yet met)"}</span>
          </li>
        )
      })}
    </ul>
  )
}
