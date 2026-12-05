"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { requestAdminPasswordReset } from "@/app/admin-recovery/actions"

export function AdminLoginForm() {
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [recovery, setRecovery] = useState(false)
  const [sent, setSent] = useState(false)

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError("")
    try {
      const response = await fetch("/api/auth/tester/admin", { method: "POST", body: form })
      const result = await response.json()
      if (!response.ok) {
        setError(result.error ?? "Could not sign in.")
        return
      }
      window.location.assign(result.redirect)
    } catch {
      setError("Could not reach TrackSphere. Try again.")
    } finally {
      setPending(false)
    }
  }

  async function requestReset() {
    if (pending) return
    setPending(true)
    setError("")
    try {
      await requestAdminPasswordReset()
      setSent(true)
    } catch {
      setError("Could not reach TrackSphere. Try again.")
    } finally {
      setPending(false)
    }
  }

  if (recovery) {
    return (
      <div className="space-y-4">
        {sent ? <p role="status" className="text-sm">If a verified recovery email is set up, check its inbox for a reset link.</p>
          : <p className="text-sm text-muted-foreground">Send a reset link to the verified recovery email on file.</p>}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="ghost" disabled={pending} onClick={() => { setRecovery(false); setSent(false); setError("") }}>Back to sign in</Button>
          {!sent ? <Button type="button" onClick={() => void requestReset()} disabled={pending}>{pending ? "Sending…" : "Send reset link"}</Button> : null}
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={signIn} className="space-y-4">
      <label className="grid gap-1.5 text-sm">Username
        <Input name="username" autoComplete="username" autoCapitalize="none" required maxLength={40} />
      </label>
      <label className="grid gap-1.5 text-sm">Password
        <Input name="password" type="password" autoComplete="current-password" required maxLength={128} />
      </label>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="link" className="px-0" disabled={pending} onClick={() => { setError(""); setRecovery(true) }}>Forgot password?</Button>
        <Button type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
      </div>
    </form>
  )
}
