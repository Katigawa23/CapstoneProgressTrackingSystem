import { isNewAdminPassword, maxAdminPasswordLength } from "@/lib/admin-password-policy"

export const accountFieldMessages = {
  username: "Please enter a valid username.",
  currentPassword: "Current password is incorrect.",
  newPassword: "Password does not meet the required security requirements.",
  confirmPassword: "Passwords do not match.",
  recoveryEmail: "Please enter a valid email address.",
}

export type AccountField = keyof typeof accountFieldMessages
export type AccountFieldErrors = Partial<Record<AccountField, string>>

export function normalizeAdminUsername(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : ""
}

export function isAdminUsername(value: string) {
  return /^[a-z0-9][a-z0-9._-]{2,39}$/.test(value)
}

export function normalizeRecoveryEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : ""
  return email.length <= 254 && /^[^\s@<>,;:"()\\]+@[^\s@<>,;:"()\\]+\.[^\s@<>,;:"()\\]+$/.test(email) ? email : null
}

export function validateAdminAccount(form: FormData, action: "save" | "recovery") {
  const errors: AccountFieldErrors = {}
  const current = form.get("currentPassword")
  if (typeof current !== "string" || !current || current.length > maxAdminPasswordLength) {
    errors.currentPassword = accountFieldMessages.currentPassword
  }

  if (action === "recovery") {
    const emails = form.getAll("recoveryEmail")
    const email = emails[0]
    const hasMultipleEmails = emails.length > 1 || (typeof email === "string" &&
      (email.trim().split(/[,;]+/).filter((entry) => entry.trim()).length > 1 ||
        email.trim().split(/\s+/).filter((entry) => entry.includes("@")).length > 1))
    if (hasMultipleEmails) {
      errors.recoveryEmail = "Only one recovery email address is allowed."
    } else if (!normalizeRecoveryEmail(email)) {
      errors.recoveryEmail = accountFieldMessages.recoveryEmail
    }
  } else {
    const password = form.get("newPassword")
    if (!isAdminUsername(normalizeAdminUsername(form.get("username")))) errors.username = accountFieldMessages.username
    if (password !== "" && !isNewAdminPassword(password)) errors.newPassword = accountFieldMessages.newPassword
    if (password !== form.get("confirmPassword")) errors.confirmPassword = accountFieldMessages.confirmPassword
  }
  return errors
}
