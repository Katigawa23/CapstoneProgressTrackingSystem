import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { AUTH_USER_COOKIE, STUDENT_ACCESS_COOKIE, createUserCookieValue, getAuthCookieOptions, readStudentAccessCookie } from "@backend/auth/session"
import { saveMicrosoftAccountLogin, getStoredUserRole } from "@backend/repositories/users-repository"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { createActiveSession } from "@/lib/server-active-session"
import { activateAuthorizedStudent, getAuthorizedStudentAccess } from "@/lib/server-authorized-students"

export async function POST() {
  const current = await readAuthenticatedUser(true)
  const cookieStore = await cookies()
  const identity = current?.role === "student" ? current
    : current ? null : readStudentAccessCookie(cookieStore.get(STUDENT_ACCESS_COOKIE)?.value)
  if (!identity) return NextResponse.json({ error: "Sign in with Microsoft again." }, { status: 401 })

  const status = await getAuthorizedStudentAccess(identity, true)
  if (status !== "authorized") return NextResponse.json({ status })
  const user = { id: identity.id, name: identity.name, email: identity.email, role: "student" as const }
  if (!current) {
    const role = await getStoredUserRole(user.id)
    if (role && role !== "student") return NextResponse.json({ error: "Sign in with Microsoft again." }, { status: 401 })
    await saveMicrosoftAccountLogin(user, identity.tenantId)
  }
  if (!await activateAuthorizedStudent(user)) {
    const latest = await getAuthorizedStudentAccess(identity)
    if (latest === "authorized") return NextResponse.json({ error: "Your access changed during the check. Try again." }, { status: 409 })
    return NextResponse.json({ status: latest })
  }

  const sessionId = current?.sessionId ?? await createActiveSession(user.id)
  const response = NextResponse.json({ status: "authorized", user, tenantId: identity.tenantId, sessionId })
  response.cookies.set(AUTH_USER_COOKIE, createUserCookieValue({ ...user, tenantId: identity.tenantId, sessionId }),
    getAuthCookieOptions(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)))
  response.cookies.set(STUDENT_ACCESS_COOKIE, "", { ...getAuthCookieOptions(), maxAge: 0 })
  return response
}
