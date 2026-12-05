"use server"

import { redirect } from "next/navigation"
import { confirmRecoveryEmail, prepareAdminPasswordReset, resetAdminPassword } from "@/lib/server-admin-credentials"
import { adminPasswordRequirements, isNewAdminPassword } from "@/lib/admin-password-policy"
import { getAdminRecoveryMailConfiguration, sendAdminRecoveryEmail } from "@/lib/server-admin-recovery-email"

export async function requestAdminPasswordReset() {
  try {
    const config = getAdminRecoveryMailConfiguration()
    const reset = await prepareAdminPasswordReset()
    if (reset) await sendAdminRecoveryEmail(config, reset.email, reset.token, "reset")
  } catch {
    console.warn("Admin password reset request could not be completed.")
  }
  return { sent: true }
}

export async function verifyRecoveryEmailLink(form: FormData) {
  const token = form.get("token")
  const verified = typeof token === "string" && await confirmRecoveryEmail(token)
  redirect(verified ? "/admin-recovery?status=verified" : "/admin-recovery?status=invalid")
}

export async function submitAdminPasswordReset(_previous: { error?: string }, form: FormData) {
  const token = form.get("token")
  const password = form.get("password")
  if (!isNewAdminPassword(password)) return { error: adminPasswordRequirements }
  if (password !== form.get("confirmation")) return { error: "The new passwords do not match." }
  if (typeof token !== "string" || !await resetAdminPassword(token, password)) {
    return { error: "This reset link has expired or was already used. Request a new link from Admin Login." }
  }
  redirect("/admin-recovery?status=reset")
}
