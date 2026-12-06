export const minAdminPasswordLength = 8
export const maxAdminPasswordLength = 128
const passwordCharacterRules = [
  { label: "An uppercase letter", pattern: "[A-Z]" },
  { label: "A number", pattern: "[0-9]" },
  { label: "A special character", pattern: String.raw`[\p{P}\p{S}]` },
]
export const adminPasswordPattern = passwordCharacterRules.map(({ pattern }) => `(?=.*${pattern})`).join("") +
  `.{${minAdminPasswordLength},${maxAdminPasswordLength}}`
export const adminPasswordRequirements = "Minimum 8 characters. Include an uppercase letter, a number, and a symbol."

const passwordRegex = new RegExp(String.raw`^(?:${adminPasswordPattern})(?![\s\S])`, "u")

export function getAdminPasswordChecks(value: string) {
  return [
    { label: `At least ${minAdminPasswordLength} characters`, met: Array.from(value).length >= minAdminPasswordLength },
    ...passwordCharacterRules.map(({ label, pattern }) => ({ label, met: new RegExp(pattern, "u").test(value) })),
  ]
}

export function isNewAdminPassword(value: unknown): value is string {
  return typeof value === "string" && value.length <= maxAdminPasswordLength && passwordRegex.test(value)
}
