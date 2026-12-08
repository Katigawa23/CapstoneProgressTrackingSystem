"use server"

import { isSuperAdminViewer } from "@backend/auth/access-control"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { getAdminAccount, getVerifiedPasswordHash, prepareRecoveryEmail, updateAdminCredentials } from "@/lib/server-admin-credentials"
import { accountFieldMessages, normalizeAdminUsername, normalizeRecoveryEmail, validateAdminAccount, type AccountFieldErrors } from "@/lib/admin-account-validation"
import { getAdminRecoveryMailConfiguration, sendAdminRecoveryEmail } from "@/lib/server-admin-recovery-email"

type ActionResult = { fieldErrors?: AccountFieldErrors; error?: string }
type AccountResult = ActionResult & { username?: string }
type RecoveryResult = ActionResult & { email?: string }

export async function loadAdminAccount() {
  const user = await readAuthenticatedUser()
  if (!isSuperAdminViewer(user?.id)) throw new Error("Super Admin access is required.")
  return getAdminAccount()
}

export async function checkAdminCurrentPassword(password: string) {
  const user = await readAuthenticatedUser()
  if (!isSuperAdminViewer(user?.id)) return false
  return Boolean(typeof password === "string" && await getVerifiedPasswordHash(password))
}

export async function saveAdminRecoveryEmail(form: FormData): Promise<RecoveryResult> {
  const user = await readAuthenticatedUser()
  if (!isSuperAdminViewer(user?.id)) return { error: "Super Admin access is required." }
  const fieldErrors = validateAdminAccount(form, "recovery")
  const email = normalizeRecoveryEmail(form.get("recoveryEmail"))
  try {
    const hash = fieldErrors.currentPassword ? null : await getVerifiedPasswordHash(String(form.get("currentPassword")))
    if (!hash) fieldErrors.currentPassword = accountFieldMessages.currentPassword
    if (fieldErrors.recoveryEmail || !email || !hash) return { fieldErrors }
    const config = getAdminRecoveryMailConfiguration()
    const result = await prepareRecoveryEmail(email, hash)
    if (!result.token) return { error: result.error }
    await sendAdminRecoveryEmail(config, email, result.token, "verify")
    return { email }
  } catch {
    return { fieldErrors, error: "Could not send the verification link. Try again in a minute." }
  }
}

export async function saveAdminAccount(form: FormData): Promise<AccountResult> {
  const user = await readAuthenticatedUser()
  if (!isSuperAdminViewer(user?.id)) return { error: "Super Admin access is required." }
  const fieldErrors = validateAdminAccount(form, "save")
  const current = String(form.get("currentPassword"))
  try {
    const hash = fieldErrors.currentPassword ? null : await getVerifiedPasswordHash(current)
    if (!hash) fieldErrors.currentPassword = accountFieldMessages.currentPassword
    if (!hash || Object.keys(fieldErrors).length) return { fieldErrors }
    const username = normalizeAdminUsername(form.get("username"))
    if (!await updateAdminCredentials(username, String(form.get("newPassword")) || current, hash)) {
      return { error: "Account settings changed. Check your current password and try again." }
    }
    return { username }
  } catch {
    return { fieldErrors, error: "Could not save account settings. Try again." }
  }
}
