export const studentImportLimit = 250
export const studentFileMaxMb = 50
export const studentFileBytes = studentFileMaxMb * 1024 * 1024
export const studentSchoolEmail = /^(?=[^@]{1,64}@)[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@alabang\.sti\.edu\.ph$/

export type StudentImportRow = { row: number; email: string }
export type StudentImportPreview = {
  total: number
  emails: string[]
  issues: (StudentImportRow & { kind: "existing" | "duplicate" | "invalid"; message: string })[]
}

export function previewStudentImport(rows: StudentImportRow[], existing: Set<string>): StudentImportPreview {
  const emails: string[] = []
  const issues: StudentImportPreview["issues"] = []
  const seen = new Set<string>()
  for (const entry of rows) {
    const email = entry.email.trim().toLowerCase()
    const issue = !email || email.length > 254 || !studentSchoolEmail.test(email)
      ? { kind: "invalid" as const, message: "Enter a valid @alabang.sti.edu.ph Microsoft email address." }
      : seen.has(email)
        ? { kind: "duplicate" as const, message: "This email appears earlier in the file." }
        : existing.has(email)
          ? { kind: "existing" as const, message: "This email already exists in Student Management." }
          : null
    seen.add(email)
    if (issue) issues.push({ ...entry, ...issue })
    else emails.push(email)
  }
  return { total: rows.length, emails, issues }
}
