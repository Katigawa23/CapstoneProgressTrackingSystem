"use client"

import { DelayedLoading } from "@/components/ui/delayed-loading"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { PasswordChecklist, PasswordField } from "@/components/admin-password-fields"
import { loadAdminAccount, saveAdminAccount, saveAdminRecoveryEmail } from "@/app/(dashboard)/dashboard/admin-account/actions"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { adminPasswordRequirements, getAdminPasswordChecks, isNewAdminPassword, maxAdminPasswordLength } from "@/lib/admin-password-policy"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"

export function AdminAccountDialog({ onClose }: { onClose: () => void }) {
  const [username, setUsername] = useState<string>()
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [passwordError, setPasswordError] = useState(false)
  const [passwordChecks, setPasswordChecks] = useState<ReturnType<typeof getAdminPasswordChecks>>([])
  const [passwordFieldVersion, setPasswordFieldVersion] = useState(0)
  const [confirmationError, setConfirmationError] = useState("")
  const [recoveryEmail, setRecoveryEmail] = useState<string | null>(null)
  const [pendingEmail, setPendingEmail] = useState<string | null>(null)
  const [emailDraft, setEmailDraft] = useState("")
  const [emailNotice, setEmailNotice] = useState("")
  const [emailError, setEmailError] = useState("")
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    let active = true
    loadAdminAccount().then((account) => {
      if (!active) return
      setUsername(account.username)
      setRecoveryEmail(account.recoveryEmail)
      setPendingEmail(account.pendingEmail)
      setEmailDraft(account.pendingEmail ?? account.recoveryEmail ?? "")
    }).catch(() => {
      if (active) setError("Could not load account settings.")
    })
    return () => { active = false }
  }, [])

  function requestClose() {
    if (pending || confirmDiscard) return
    const form = formRef.current
    if (form) {
      const fields = new FormData(form)
      const hasChanges = fields.get("username") !== username ||
        emailDraft !== (pendingEmail ?? recoveryEmail ?? "") ||
        ["currentPassword", "newPassword", "confirmPassword"].some((name) => Boolean(fields.get(name)))
      if (hasChanges) {
        setConfirmDiscard(true)
        return
      }
    }
    onClose()
  }

  async function sendVerification() {
    if (pending || !formRef.current) return
    const fields = new FormData(formRef.current)
    setPending(true)
    setEmailError("")
    setEmailNotice("")
    try {
      const result = await saveAdminRecoveryEmail(fields)
      if (!result.email) {
        setEmailError(result.error ?? "Could not send the verification link.")
        return
      }
      setPendingEmail(result.email)
      setEmailDraft(result.email)
      setEmailNotice("Verification link sent. Open it to confirm your recovery email.")
    } catch {
      setEmailError("Could not send the verification link. Try again.")
    } finally {
      setPending(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const password = String(fields.get("newPassword") ?? "")
    const confirmed = String(fields.get("confirmPassword") ?? "")
    setSaved(false)
    setError("")
    const invalidPassword = password !== "" && !isNewAdminPassword(password)
    setPasswordError(invalidPassword)
    setConfirmationError("")
    if (invalidPassword) {
      const input = form.elements.namedItem("newPassword")
      if (input instanceof HTMLInputElement) input.focus()
      return
    }
    if (password !== confirmed) {
      setConfirmationError(confirmed ? "The new passwords do not match." : "Confirm your new password.")
      const input = form.elements.namedItem("confirmPassword")
      if (input instanceof HTMLInputElement) input.focus()
      return
    }
    setPending(true)
    try {
      const result = await saveAdminAccount(fields)
      if (result.error) {
        setError(result.error)
      } else {
        form.reset()
        setPasswordChecks([])
        setPasswordFieldVersion((value) => value + 1)
        setUsername(result.username)
        setSaved(true)
      }
    } catch {
      setError("Could not save account settings. Try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose() }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Account Settings</DialogTitle>
          <DialogDescription>Change your Super Admin username or password.</DialogDescription>
        </DialogHeader>
        {username ? <form ref={formRef} onSubmit={submit} className="space-y-4">
          <label className="grid gap-1 text-sm">Username
            <Input name="username" key={username} defaultValue={username} required minLength={3} maxLength={40} autoComplete="username" />
          </label>
          <PasswordField key={`current-${passwordFieldVersion}`} id="admin-current-password" label="Current password"
            name="currentPassword" autoComplete="current-password" required maxLength={maxAdminPasswordLength} />
          <div className="grid gap-1">
            <PasswordField key={`new-${passwordFieldVersion}`} id="admin-new-password" label="New password"
              name="newPassword" autoComplete="new-password" maxLength={maxAdminPasswordLength}
              onChange={(event) => {
                const value = event.target.value
                setPasswordChecks(value ? getAdminPasswordChecks(value) : [])
                setPasswordError(false); setConfirmationError(""); setError(""); setSaved(false)
              }}
              aria-invalid={passwordError}
              aria-describedby={passwordError ? "admin-password-error" : passwordChecks.length ? "admin-password-checks" : undefined} />
            <PasswordChecklist id="admin-password-checks" checks={passwordChecks} />
            {passwordError ? <span id="admin-password-error" className="text-sm text-destructive">{adminPasswordRequirements}</span> : null}
          </div>
          <div className="grid gap-1">
            <PasswordField key={`confirm-${passwordFieldVersion}`} id="admin-confirm-password" label="Confirm new password"
              name="confirmPassword" autoComplete="new-password" maxLength={maxAdminPasswordLength}
              onChange={() => { setConfirmationError(""); setError(""); setSaved(false) }}
              aria-invalid={Boolean(confirmationError)} aria-describedby={confirmationError ? "admin-password-confirmation-error" : undefined} />
            {confirmationError ? <span id="admin-password-confirmation-error" className="text-sm text-destructive">{confirmationError}</span> : null}
          </div>
          <p className="text-sm text-muted-foreground">Leave the new password fields blank to change only your username.</p>
          <fieldset className="space-y-2 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">Password recovery</legend>
            {recoveryEmail ? <p className="break-all text-xs text-muted-foreground">Verified email · {recoveryEmail}</p> : null}
            {pendingEmail ? <p className="break-all text-xs text-muted-foreground">Awaiting verification · {pendingEmail}</p> : null}
            <label className="grid gap-1 text-sm">Recovery email
              <Input name="recoveryEmail" type="email" value={emailDraft} maxLength={254} disabled={pending}
                onChange={(event) => { setEmailDraft(event.target.value); setEmailError(""); setEmailNotice("") }} />
            </label>
            <p className="text-xs text-muted-foreground">Enter your current password above to send a verification link.</p>
            {emailError ? <p role="alert" className="text-sm text-destructive">{emailError}</p> : null}
            {emailNotice ? <p role="status" className="text-sm">{emailNotice}</p> : null}
            <Button type="button" size="sm" variant="outline" onClick={() => void sendVerification()}
              disabled={pending || !emailDraft.trim() || emailDraft.trim().toLowerCase() === recoveryEmail}>
              Send verification link
            </Button>
          </fieldset>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {saved ? <p role="status" className="text-sm">Account settings saved.</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={requestClose}>Close</Button>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
          </div>
        </form> : error ? <p role="alert" className="text-sm text-destructive">{error}</p>
          : <p role="status" className="text-sm text-muted-foreground">
            {username === "" ? "Sign in through Super Admin Login to initialize your account settings." : "Loading account settings…"}
          </p>}
        <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
              <AlertDialogDescription>Your edits will be lost if you close Account Settings.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction onClick={onClose}>Discard changes</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}
