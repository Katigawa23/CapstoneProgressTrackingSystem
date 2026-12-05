import { NextRequest, NextResponse } from "next/server"

import { getMicrosoftTenantId } from "@backend/auth/microsoft"
import {
  AUTH_USER_COOKIE,
  createUserCookieValue,
  getAuthCookieOptions,
} from "@backend/auth/session"
import { saveMicrosoftAccountLogin } from "@backend/repositories/users-repository"
import { createVerifiedAdminSession, verifyAdminCredentials } from "@/lib/server-admin-credentials"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const TEST_ADMIN_USER = {
  id: "tester-admin",
  name: "Admin Tester",
  email: "admin.tester@alabang.sti.edu.ph",
  role: "admin" as const,
}

function createCompletionUrl(request: NextRequest, sessionId: string) {
  const tenantId = getMicrosoftTenantId()
  const payload = Buffer.from(
    JSON.stringify({
      user: TEST_ADMIN_USER,
      tenantId,
      sessionId,
    }),
    "utf8"
  ).toString("base64url")

  const url = new URL("/auth/microsoft/complete", request.url)
  url.hash = `session=${payload}&redirect=%2Fdashboard`

  return url
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin")
  const fetchSite = request.headers.get("sec-fetch-site")
  if (!origin || (fetchSite ? fetchSite !== "same-origin" : origin !== new URL(request.url).origin)) {
    return NextResponse.json({ error: "Open the original login page to sign in." }, { status: 403 })
  }
  const failure = (error: string, status: number) => NextResponse.json({ error }, { status })
  const tenantId = getMicrosoftTenantId()
  let sessionId: string

  try {
    const form = await request.formData()
    const result = await verifyAdminCredentials(form.get("username"), form.get("password"))
    if (result === "invalid") return failure("Check your username and password and try again.", 401)
    if (result === "locked") return failure("Too many sign-in attempts. Try again in five minutes.", 429)
    if (result === "unconfigured") return failure("Super Admin login has not been set up.", 503)
    await saveMicrosoftAccountLogin(TEST_ADMIN_USER, tenantId)
    const activeSession = await createVerifiedAdminSession(result.passwordHash)
    if (!activeSession) return failure("Your credentials changed. Try signing in again.", 401)
    sessionId = activeSession
  } catch (error) {
    console.error(
      "Could not persist the admin tester login:",
      error instanceof Error ? error.message : error
    )
    return failure("Sign-in is temporarily unavailable. Try again.", 503)
  }

  const completion = createCompletionUrl(request, sessionId)
  const response = NextResponse.json({ redirect: completion.pathname + completion.hash }, {
    headers: { "Cache-Control": "no-store" },
  })
  response.cookies.set(
    AUTH_USER_COOKIE,
    createUserCookieValue({
      ...TEST_ADMIN_USER,
      tenantId,
      sessionId,
    }),
    getAuthCookieOptions(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
  )

  return response
}
