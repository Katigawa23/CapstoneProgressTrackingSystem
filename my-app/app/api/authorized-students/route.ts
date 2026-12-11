import { NextResponse } from "next/server"

import { readAuthenticatedUser } from "@/lib/server-auth"
import { listAssignedCoordinatorPrograms } from "@/lib/server-coordinator-assignments"
import { coordinatorProgramParam } from "@/lib/coordinator-program-context"
import { addAuthorizedStudents, findExistingStudentEmails, importNewAuthorizedStudents, listAuthorizedStudents, setAuthorizedStudentStatus } from "@/lib/server-authorized-students"
import { previewStudentImport, studentImportLimit, studentSchoolEmail, type StudentImportRow } from "@/lib/student-email-import"

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const deny = () => NextResponse.json({ error: "Access is limited to coordinators and their assigned programs." }, { status: 403 })

async function coordinator(request: Request) {
  const user = await readAuthenticatedUser()
  const programId = new URL(request.url).searchParams.get(coordinatorProgramParam)
  if (user?.role !== "faculty" || !programId || !uuid.test(programId)) return null
  return (await listAssignedCoordinatorPrograms(user.id)).some(({ id }) => id === programId) ? { user, programId } : null
}

export async function GET(request: Request) {
  const context = await coordinator(request)
  if (!context) return deny()
  return NextResponse.json({ students: await listAuthorizedStudents(context.user, context.programId) }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function POST(request: Request) {
  const context = await coordinator(request)
  if (!context) return deny()
  const body = await request.json().catch(() => null)
  if (body?.programId !== undefined && body.programId !== context.programId) return deny()
  if (body?.mode === "preview") {
    const rows: unknown = body.rows
    if (!Array.isArray(rows) || !rows.length || rows.length > studentImportLimit ||
      !rows.every((entry): entry is StudentImportRow => Number.isSafeInteger(entry?.row) && entry.row > 0 &&
        typeof entry.email === "string" && entry.email.length <= 4096)) {
      return NextResponse.json({ error: "Choose a file with up to 250 student rows." }, { status: 400 })
    }
    const emails = rows.map(({ email }) => email.trim().toLowerCase())
      .filter((email) => email.length <= 254 && studentSchoolEmail.test(email))
    try {
      const existing = await findExistingStudentEmails(context.user, context.programId, [...new Set(emails)])
      return NextResponse.json(previewStudentImport(rows, existing), { headers: { "Cache-Control": "private, no-store" } })
    } catch {
      return NextResponse.json({ error: "Could not check existing student accounts. Select the file again to retry." }, { status: 500 })
    }
  }
  if (typeof body?.yearLevel !== "string" || !body.yearLevel.trim() || body.yearLevel.length > 100 ||
    !Array.isArray(body.emails) || !body.emails.length || body.emails.length > studentImportLimit) {
    return NextResponse.json({ error: "Select a program and year level and enter up to 250 school emails." }, { status: 400 })
  }
  const emails = body.emails.map((email: unknown) => typeof email === "string" ? email.trim().toLowerCase() : "")
  if (emails.some((email: string) => email.length > 254 || !studentSchoolEmail.test(email))) {
    return NextResponse.json({ error: "Each entry must be an @alabang.sti.edu.ph Microsoft email address." }, { status: 400 })
  }
  if (new Set(emails).size !== emails.length) {
    return NextResponse.json({ error: "Each email can appear only once in the import." }, { status: 409 })
  }
  try {
    if (body.mode === "file") {
      const result = await importNewAuthorizedStudents(context.user, context.programId, body.yearLevel.trim(), emails)
      if (!result.allowed) return deny()
      if (!result.validYear) return NextResponse.json({ error: "Select a valid year level." }, { status: 400 })
      return NextResponse.json({ added: result.added }, { status: 201 })
    }
    if (!await addAuthorizedStudents(context.user, context.programId, body.yearLevel.trim(), emails)) return deny()
  } catch (error) {
    const code = (error as { code?: string }).code
    if (code === "23505") return NextResponse.json({ error: "At least one email is already registered. No students were added." }, { status: 409 })
    if (code === "22023") return NextResponse.json({ error: "Select a valid year level and check the email list." }, { status: 400 })
    return NextResponse.json({ error: "Could not add students. Try again." }, { status: 500 })
  }
  return NextResponse.json({ added: emails.length }, { status: 201 })
}

export async function PATCH(request: Request) {
  const context = await coordinator(request)
  if (!context) return deny()
  const body = await request.json().catch(() => null)
  if (body?.programId !== undefined && body.programId !== context.programId) return deny()
  const ids: unknown = body?.ids ?? (body?.id ? [body.id] : null)
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => typeof id === "string" && uuid.test(id)) ||
    new Set(ids.map((id) => id.toLowerCase())).size !== ids.length ||
    (body?.status !== "authorized" && body?.status !== "disabled" && body?.status !== "removed")) {
    return NextResponse.json({ error: "Select a student and a valid access status." }, { status: 400 })
  }
  try {
    const result = await setAuthorizedStudentStatus(context.user, context.programId, ids, body.status)
    if (result === "forbidden") return deny()
    if (result === "conflict") return NextResponse.json({ error: "One or more accounts changed. Refresh the list before trying again. No accounts were updated." }, { status: 409 })
    return NextResponse.json({ status: body.status, updated: ids.length })
  } catch {
    return NextResponse.json({ error: "Could not change student access. Check the current statuses before retrying." }, { status: 500 })
  }
}
