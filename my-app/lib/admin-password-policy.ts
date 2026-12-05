export const minAdminPasswordLength = 8
export const maxAdminPasswordLength = 128
export const adminPasswordPattern = String.raw`(?=.*[A-Z])(?=.*[0-9])(?=.*[\p{P}\p{S}]).{${minAdminPasswordLength},${maxAdminPasswordLength}}`
export const adminPasswordRequirements = "Minimum 8 characters. Include an uppercase letter, a number, and a symbol."

const passwordRegex = new RegExp(String.raw`^(?:${adminPasswordPattern})(?![\s\S])`, "u")

export function isNewAdminPassword(value: unknown): value is string {
  return typeof value === "string" && value.length <= maxAdminPasswordLength && passwordRegex.test(value)
}
