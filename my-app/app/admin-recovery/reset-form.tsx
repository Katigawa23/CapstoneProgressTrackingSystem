"use client"

import { useActionState, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { PasswordChecklist, PasswordField } from "@/components/admin-password-fields"
import { getAdminPasswordChecks, maxAdminPasswordLength } from "@/lib/admin-password-policy"
import { submitAdminPasswordReset, verifyRecoveryEmailLink } from "./actions"

function subscribeToHash(listener: () => void) {
  window.addEventListener("hashchange", listener)
  return () => window.removeEventListener("hashchange", listener)
}

export function AdminRecoveryForm({ mode }: { mode: "verify" | "reset" }) {
  const [state, submit, pending] = useActionState(submitAdminPasswordReset, { error: "" })
  const [password, setPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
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
      <div className="grid gap-1">
        <PasswordField id="admin-reset-password" label="New password" name="password"
          value={password} onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password" maxLength={maxAdminPasswordLength} required
          aria-describedby={password ? "admin-reset-password-checks" : undefined} />
        <PasswordChecklist id="admin-reset-password-checks" checks={password ? getAdminPasswordChecks(password) : []} />
      </div>
      <PasswordField id="admin-reset-confirmation" label="Confirm new password" name="confirmation"
        value={confirmation} onChange={(event) => setConfirmation(event.target.value)}
        autoComplete="new-password" maxLength={maxAdminPasswordLength} required />
      {state.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline" disabled={pending}>Cancel</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancel password reset?</AlertDialogTitle>
              <AlertDialogDescription>
                Leaving this page will discard what you entered.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction asChild>
                <Link href="/" prefetch={false}>Yes, cancel reset</Link>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <Button type="submit" disabled={pending}>{pending ? "Resetting…" : "Reset password"}</Button>
      </div>
    </form>
  )
}
