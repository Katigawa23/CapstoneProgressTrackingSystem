"use server"

import { isSuperAdminViewer } from "@backend/auth/access-control"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { getAdminAccount, isAdminUsername, normalizeAdminUsername, prepareRecoveryEmail, updateAdminCredentials } from "@/lib/server-admin-credentials"
import { adminPasswordRequirements, isNewAdminPassword } from "@/lib/admin-password-policy"
import { getAdminRecoveryMailConfiguration, normalizeRecoveryEmail, sendAdminRecoveryEmail } from "@/lib/server-admin-recovery-email"

export async function loadAdminAccount() {
  const user = await readAuthenticatedUser()
  if (!isSuperAdminViewer(user?.id)) throw new Error("Super Admin access is required.")
  return getAdminAccount()
}

export async function saveAdminRecoveryEmail(form: FormData) {
  const user = await readAuthenticatedUser()
  if (!isSuperAdminViewer(user?.id)) return { error: "Super Admin access is required." }
  const email = normalizeRecoveryEmail(form.get("recoveryEmail"))
  const current = form.get("currentPassword")
  if (!email) return { error: "Enter a valid recovery email address." }
  if (typeof current !== "string" || !current) return { error: "Enter your current password to change your recovery email." }
  try {
    const config = getAdminRecoveryMailConfiguration()
    const result = await prepareRecoveryEmail(email, current)
    if (!result.token) return { error: result.error }
    await sendAdminRecoveryEmail(config, email, result.token, "verify")
    return { email }
  } catch {
    return { error: "Could not send the verification link. Try again in a minute." }
  }
}

export async function saveAdminAccount(form: FormData) {
  const user = await readAuthenticatedUser()
  if (!isSuperAdminViewer(user?.id)) return { error: "Super Admin access is required." }
  const username = normalizeAdminUsername(form.get("username"))
  const current = form.get("currentPassword")
  const password = form.get("newPassword")
  if (!isAdminUsername(username)) return { error: "Use 3 to 40 characters for your username. Start with a letter or number and use only letters, numbers, dots, underscores, or hyphens." }
  if (password !== "" && !isNewAdminPassword(password)) return { error: adminPasswordRequirements }
  if (password !== form.get("confirmPassword")) return { error: "The new passwords do not match." }
  if (typeof current !== "string" || !await updateAdminCredentials(username, current, password)) {
    return { error: "Your current password could not be verified. Check it and try again." }
  }
  return { username }
}
