import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { STUDENT_ACCESS_COOKIE, readStudentAccessCookie } from "@backend/auth/session"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { getAuthorizedStudentAccess, hasAuthorizedStudentAccess } from "@/lib/server-authorized-students"
import { StudentAccessPanel } from "./student-access-panel"

export default async function StudentAccessRestrictedPage() {
  const current = await readAuthenticatedUser(true)
  if (current && current.role !== "student") redirect("/dashboard")
  const student = current ?? readStudentAccessCookie((await cookies()).get(STUDENT_ACCESS_COOKIE)?.value)
  if (!student) redirect("/")
  const status = await getAuthorizedStudentAccess(student, true)
  if (status === "authorized" && current && await hasAuthorizedStudentAccess(current)) redirect("/dashboard")
  return <StudentAccessPanel email={student.email} initialStatus={status === "disabled" ? status : "unavailable"} />
}
