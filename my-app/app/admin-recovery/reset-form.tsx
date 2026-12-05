"use client"

import { useActionState, useSyncExternalStore } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { maxAdminPasswordLength } from "@/lib/admin-password-policy"
import { submitAdminPasswordReset, verifyRecoveryEmailLink } from "./actions"

function subscribeToHash(listener: () => void) {
  window.addEventListener("hashchange", listener)
  return () => window.removeEventListener("hashchange", listener)
}

export function AdminRecoveryForm({ mode }: { mode: "verify" | "reset" }) {
  const [state, submit, pending] = useActionState(submitAdminPasswordReset, { error: "" })
  const token = useSyncExternalStore(subscribeToHash, () => window.location.hash.slice(1), () => null)

  if (token === null) return <p role="status" className="text-sm text-muted-foreground">Loading recovery form…</p>
  if (!/^[a-f0-9]{64}$/.test(token)) return <p role="alert" className="text-sm text-destructive">This recovery link is invalid.</p>
  if (mode === "verify") {
    return (
      <form action={verifyRecoveryEmailLink} className="space-y-4">
        <input type="hidden" name="token" value={token} />
        <p className="text-sm text-muted-foreground">Confirm this email as the recovery address for your TrackSphere admin account.</p>
        <Button type="submit">Verify email</Button>
      </form>
    )
  }

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <label className="grid gap-1.5 text-sm">New password
        <Input name="password" type="password" autoComplete="new-password" maxLength={maxAdminPasswordLength} required />
      </label>
      <label className="grid gap-1.5 text-sm">Confirm new password
        <Input name="confirmation" type="password" autoComplete="new-password" maxLength={maxAdminPasswordLength} required />
      </label>
      {state.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
      <Button type="submit" disabled={pending}>{pending ? "Resetting…" : "Reset password"}</Button>
    </form>
  )
}
