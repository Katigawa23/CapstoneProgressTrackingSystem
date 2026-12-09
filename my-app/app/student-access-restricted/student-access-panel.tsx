"use client"

import { useState } from "react"
import { CircleAlert, ShieldOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { clearClientAuthSession, saveClientAuthSession } from "@/lib/auth-client"

export function StudentAccessPanel({ email, initialStatus }: { email: string; initialStatus: "disabled" | "unavailable" }) {
  const [status, setStatus] = useState(initialStatus)
  const [pending, setPending] = useState<"check" | "signout" | null>(null)
  const [message, setMessage] = useState("")
  const disabled = status === "disabled"
  const Icon = disabled ? ShieldOff : CircleAlert

  async function checkAccess() {
    setPending("check")
    setMessage("")
    try {
      const response = await fetch("/api/auth/student-access", { method: "POST", cache: "no-store" })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result) throw new Error(result?.error ?? "Could not check your access. Try again.")
      if (result.status === "authorized") {
        saveClientAuthSession(result.user, result.tenantId, result.sessionId)
        window.location.replace("/dashboard")
        return
      }
      setStatus(result.status === "disabled" ? "disabled" : "unavailable")
      setMessage("Access is still restricted.")
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not check your access. Try again.")
    } finally { setPending(null) }
  }

  async function signOut() {
    setPending("signout")
    setMessage("")
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" })
      if (!response.ok) throw new Error()
      clearClientAuthSession()
      window.location.replace("/")
    } catch {
      setMessage("Could not sign out. Try again.")
      setPending(null)
    }
  }

  return <main className="grid min-h-dvh place-items-center bg-background px-4 py-8">
    <section className="w-full max-w-md rounded-xl border bg-card p-5 sm:p-6" aria-labelledby="access-title">
      <div className="mb-3 inline-flex rounded-lg bg-muted p-2 text-muted-foreground"><Icon aria-hidden="true" className="size-5" /></div>
      <h1 id="access-title" className="font-display text-xl font-semibold">{disabled ? "Account Disabled" : "Access Not Available"}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {disabled ? "Your program coordinator has disabled your access to TrackSphere."
          : "This Microsoft email is not currently on the authorized student list."} Contact your program coordinator for assistance.
      </p>
      <p className="mt-4 break-all rounded-md border px-3 py-2 text-sm">
        <span className="block text-xs text-muted-foreground">Signed-in Microsoft email</span>{email}
      </p>
      {message && <p role="status" className="mt-3 text-sm text-muted-foreground">{message}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={Boolean(pending)} onClick={() => void checkAccess()}>{pending === "check" ? "Checking…" : "Check Access Again"}</Button>
        <Button variant="outline" disabled={Boolean(pending)} onClick={() => void signOut()}>{pending === "signout" ? "Signing out…" : "Sign Out"}</Button>
      </div>
    </section>
  </main>
}
