"use client"

import { accountFieldMessages, validateAdminAccount, type AccountField, type AccountFieldErrors } from "@/lib/admin-account-validation"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { PasswordChecklist, PasswordField } from "@/components/admin-password-fields"
import { checkAdminCurrentPassword, loadAdminAccount, saveAdminAccount, saveAdminRecoveryEmail } from "@/app/(dashboard)/dashboard/admin-account/actions"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { getAdminPasswordChecks, maxAdminPasswordLength } from "@/lib/admin-password-policy"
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
  const [fieldErrors, setFieldErrors] = useState<AccountFieldErrors>({})
  const [attemptedSave, setAttemptedSave] = useState(false)
  const [attemptedRecovery, setAttemptedRecovery] = useState(false)
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [passwordFieldVersion, setPasswordFieldVersion] = useState(0)
  const [recoveryEmail, setRecoveryEmail] = useState<string | null>(null)
  const [pendingEmail, setPendingEmail] = useState<string | null>(null)
  const [emailDraft, setEmailDraft] = useState("")
  const [emailNotice, setEmailNotice] = useState("")
  const [emailError, setEmailError] = useState("")
  const lastCheckedPassword = useRef("")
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

  useEffect(() => {
    if (pending || (!attemptedSave && !attemptedRecovery) || !currentPassword || currentPassword === lastCheckedPassword.current) return
    let active = true
    const timer = window.setTimeout(() => {
      void checkAdminCurrentPassword(currentPassword).then((valid) => {
        if (!active) return
        lastCheckedPassword.current = currentPassword
        setFieldErrors((errors) => ({
          ...errors, currentPassword: valid ? undefined : accountFieldMessages.currentPassword,
        }))
      }).catch(() => {
        // The submit action reports verification service failures.
      })
    }, 700)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [attemptedSave, attemptedRecovery, currentPassword, pending])

  function handleChange(event: FormEvent<HTMLFormElement>) {
    const input = event.target
    if (!(input instanceof HTMLInputElement)) return
    const data = new FormData(event.currentTarget)
    if (input.name === "newPassword") setNewPassword(input.value)
    if (input.name === "currentPassword") {
      lastCheckedPassword.current = ""
      setCurrentPassword(input.value)
    }
    setSaved(false)
    setFieldErrors((errors) => {
      const next = { ...errors }
      if (attemptedSave) {
        const validation = validateAdminAccount(data, "save")
        next.username = validation.username
        next.newPassword = validation.newPassword
        next.confirmPassword = validation.confirmPassword
      }
      if (attemptedRecovery) next.recoveryEmail = validateAdminAccount(data, "recovery").recoveryEmail
      if ((attemptedSave || attemptedRecovery) && input.name === "currentPassword" && !input.value) {
        next.currentPassword = accountFieldMessages.currentPassword
      }
      return next
    })
  }

  function showErrors(form: HTMLFormElement, errors: AccountFieldErrors, action: "save" | "recovery") {
    const fields: AccountField[] = action === "save"
      ? ["username", "currentPassword", "newPassword", "confirmPassword"]
      : ["currentPassword", "recoveryEmail"]
    setFieldErrors((previous) => {
      const next = { ...previous }
      for (const field of fields) next[field] = errors[field]
      return next
    })
    const first = fields.find((field) => errors[field])
    if (first) window.requestAnimationFrame(() => {
      const input = form.elements.namedItem(first)
      if (input instanceof HTMLInputElement) {
        input.focus({ preventScroll: true })
        input.scrollIntoView({ block: "nearest" })
      }
    })
  }

  function fieldAttributes(field: AccountField) {
    return {
      "aria-invalid": Boolean(fieldErrors[field]),
      "aria-describedby": fieldErrors[field] ? `admin-error-${field}` : undefined,
    }
  }

  function fieldError(field: AccountField) {
    return fieldErrors[field]
      ? <span id={`admin-error-${field}`} className="text-sm text-destructive">{fieldErrors[field]}</span>
      : null
  }

  async function sendVerification() {
    const form = formRef.current
    if (pending || !form) return
    const fields = new FormData(form)
    setAttemptedRecovery(true)
    setPending(true)
    setEmailError("")
    setEmailNotice("")
    try {
      const result = await saveAdminRecoveryEmail(fields)
      if (!result.error) lastCheckedPassword.current = String(fields.get("currentPassword"))
      showErrors(form, result.fieldErrors ?? validateAdminAccount(fields, "recovery"), "recovery")
      if (!result.email) {
        if (result.error) setEmailError(result.error)
        return
      }
      setPendingEmail(result.email)
      setEmailDraft(result.email)
      setEmailNotice("Verification link sent. Open it to confirm your recovery email.")
    } catch {
      showErrors(form, validateAdminAccount(fields, "recovery"), "recovery")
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
    setAttemptedSave(true)
    setSaved(false)
    setError("")
    setPending(true)
    try {
      const result = await saveAdminAccount(fields)
      if (!result.error) lastCheckedPassword.current = String(fields.get("currentPassword"))
      showErrors(form, result.fieldErrors ?? validateAdminAccount(fields, "save"), "save")
      if (result.error) setError(result.error)
      if (result.username) {
        form.reset()
        lastCheckedPassword.current = ""
        setCurrentPassword("")
        setNewPassword("")
        setAttemptedSave(false)
        setPasswordFieldVersion((value) => value + 1)
        setUsername(result.username)
        setSaved(true)
      }
    } catch {
      showErrors(form, validateAdminAccount(fields, "save"), "save")
      setError("Could not save account settings. Try again.")
    } finally {
      setPending(false)
    }
  }

  const passwordChecks = newPassword || fieldErrors.newPassword ? getAdminPasswordChecks(newPassword) : []
  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose() }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Account Settings</DialogTitle>
          <DialogDescription>Change your Super Admin username or password.</DialogDescription>
        </DialogHeader>
        {username ? <form ref={formRef} onSubmit={submit} onChange={handleChange} noValidate className="space-y-4">
          <label className="grid gap-1 text-sm">Username
            <Input name="username" key={username} defaultValue={username} required minLength={3} maxLength={40} autoComplete="username" readOnly={pending} {...fieldAttributes("username")} />
            {fieldError("username")}
          </label>
          <div className="grid gap-1">
            <PasswordField key={`current-${passwordFieldVersion}`} id="admin-current-password" label="Current password"
            name="currentPassword" autoComplete="current-password" required maxLength={maxAdminPasswordLength}
            readOnly={pending} {...fieldAttributes("currentPassword")} />
            {fieldError("currentPassword")}
          </div>
          <div className="grid gap-1">
            <PasswordField key={`new-${passwordFieldVersion}`} id="admin-new-password" label="New password"
              name="newPassword" autoComplete="new-password" maxLength={maxAdminPasswordLength}
              readOnly={pending} {...fieldAttributes("newPassword")}
              aria-describedby={[fieldAttributes("newPassword")["aria-describedby"], passwordChecks.length ? "admin-password-checks" : undefined].filter(Boolean).join(" ") || undefined} />
            {fieldError("newPassword")}
            <PasswordChecklist id="admin-password-checks" checks={passwordChecks} showUnmetErrors />
          </div>
          <div className="grid gap-1">
            <PasswordField key={`confirm-${passwordFieldVersion}`} id="admin-confirm-password" label="Confirm new password"
              name="confirmPassword" autoComplete="new-password" maxLength={maxAdminPasswordLength}
              readOnly={pending} {...fieldAttributes("confirmPassword")} />
            {fieldError("confirmPassword")}
          </div>
          <p className="text-sm text-muted-foreground">Leave the new password fields blank to change only your username.</p>
          <fieldset className="space-y-2 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">Password recovery</legend>
            {recoveryEmail ? (
              <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="min-w-0 break-all">{recoveryEmail}</span>
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-400">
                  Verified
                </span>
              </p>
            ) : null}
            {pendingEmail ? <p className="break-all text-xs text-muted-foreground">Awaiting verification · {pendingEmail}</p> : null}
            <label className="grid gap-1 text-sm">Recovery email
              <Input name="recoveryEmail" type="email" value={emailDraft} readOnly={pending} {...fieldAttributes("recoveryEmail")}
                onChange={(event) => { setEmailDraft(event.target.value); setEmailError(""); setEmailNotice("") }} />
              {fieldError("recoveryEmail")}
            </label>
            <p className="text-xs text-muted-foreground">Enter your current password above to send a verification link.</p>
            {emailError ? <p role="alert" className="text-sm text-destructive">{emailError}</p> : null}
            {emailNotice ? <p role="status" className="text-sm">{emailNotice}</p> : null}
            <Button type="button" size="sm" variant="outline" onClick={() => void sendVerification()}
              disabled={pending || emailDraft.trim().toLowerCase() === recoveryEmail}>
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
