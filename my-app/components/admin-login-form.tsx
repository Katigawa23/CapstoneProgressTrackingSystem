"use client"

import { useState, type FormEvent } from "react"
import { Eye, EyeOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { requestAdminPasswordReset } from "@/app/admin-recovery/actions"

export function AdminLoginForm({ onBackToLogin }: { onBackToLogin: () => void }) {
  const [passwordVisible, setPasswordVisible] = useState(false)
  const PasswordIcon = passwordVisible ? EyeOff : Eye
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
      <div className="grid gap-1.5 text-sm">
        <label htmlFor="admin-login-password">Password</label>
        <div className="relative">
          <Input id="admin-login-password" name="password" type={passwordVisible ? "text" : "password"}
            autoComplete="current-password" required maxLength={128} className="pr-10 [&::-ms-reveal]:hidden" />
          <Button type="button" variant="ghost" size="icon"
            className="absolute inset-y-0 right-0 h-full w-9 text-muted-foreground"
            aria-label={passwordVisible ? "Hide password" : "Show password"}
            aria-controls="admin-login-password" onClick={() => setPasswordVisible((visible) => !visible)}>
            <PasswordIcon aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="button" variant="link" className="h-auto px-0 py-0" disabled={pending} onClick={() => { setError(""); setPasswordVisible(false); setRecovery(true) }}>Forgot password?</Button>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" disabled={pending} onClick={onBackToLogin}>
          Back to login
        </Button>
        <Button type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
      </div>
    </form>
  )
}
