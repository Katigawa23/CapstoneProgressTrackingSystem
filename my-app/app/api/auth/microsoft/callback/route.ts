import { NextRequest, NextResponse } from "next/server"

import {
  getMicrosoftTenantId,
  type MicrosoftUser,
  normalizeMicrosoftRole,
  fetchMicrosoftProfilePhoto,
  redeemMicrosoftCode,
} from "@backend/auth/microsoft"

import {
  AUTH_STATE_COOKIE,
  AUTH_USER_COOKIE,
  createSurveyRespondentCookie,
  SURVEY_RESPONDENT_COOKIE,
  SURVEY_RESPONDENT_SESSION_MS,
  createUserCookieValue,
  getAuthCookieOptions,
  readStateCookieValue,
} from "@backend/auth/session"

import { saveMicrosoftAccountLogin, getStoredUserRole, saveMicrosoftProfilePhoto } from "@backend/repositories/users-repository"
import { createActiveSession } from "@/lib/server-active-session"
import { getSurveySignInToken } from "@/lib/server-survey-respondent"
import { isStiSurveyRespondent } from "@/lib/task-survey"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

function createCompletionUrl(
  request: NextRequest,
  user: MicrosoftUser,
  sessionId: string
) {
  const payload = Buffer.from(
    JSON.stringify({
      user,
      tenantId: getMicrosoftTenantId(),
      sessionId,
    }),
    "utf8"
  ).toString("base64url")

  const redirectCookie =
    request.cookies.get("redirect_after_login")?.value || "/dashboard"

  const url = new URL("/auth/microsoft/complete", request.url)

  url.hash = `session=${payload}&redirect=${encodeURIComponent(
    redirectCookie
  )}`

  return url
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url)

  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
  const surveyRedirect = request.cookies.get("redirect_after_login")?.value
  const surveyToken = getSurveySignInToken(surveyRedirect)

  try {
    const expectedState = readStateCookieValue(
      request.cookies.get(AUTH_STATE_COOKIE)?.value
    )

    if (!code || !state || !expectedState || state !== expectedState) {
      return NextResponse.redirect(
        new URL("/?authError=state", request.url)
      )
    }

    // âœ… exchange code â†’ user
    const { user, accessToken } = await redeemMicrosoftCode(request, code)

    if (surveyToken && surveyRedirect) {
      if (!isStiSurveyRespondent(user)) throw new Error("Only @alabang.sti.edu.ph Microsoft accounts can sign in")
      const response = NextResponse.redirect(new URL(surveyRedirect, request.url))
      response.cookies.set(SURVEY_RESPONDENT_COOKIE, createSurveyRespondentCookie(surveyToken, user),
        getAuthCookieOptions(new Date(Date.now() + SURVEY_RESPONDENT_SESSION_MS)))
      response.cookies.set(AUTH_STATE_COOKIE, "", { ...getAuthCookieOptions(), maxAge: 0 })
      response.cookies.set("redirect_after_login", "", { ...getAuthCookieOptions(), maxAge: 0 })
      return response
    }

    // âœ… Check database for stored role (for testing: if admin edited role in DB, use it)
    const storedRole = await getStoredUserRole(user.id)
    if (storedRole) {
      user.role = normalizeMicrosoftRole(storedRole)
    }

    // âœ… SAVE TO DATABASE
    await saveMicrosoftAccountLogin(user, getMicrosoftTenantId())
    if (accessToken && process.env.DATABASE_URL?.trim()) {
      try {
        const photo = await fetchMicrosoftProfilePhoto(accessToken)
        if (photo !== undefined) await saveMicrosoftProfilePhoto(user.id, photo)
      } catch {
        console.warn("Microsoft profile photo sync could not complete.")
      }
    }
    const sessionId = await createActiveSession(user.id)

    // âœ… redirect to completion page
    const response = NextResponse.redirect(
      createCompletionUrl(request, user, sessionId)
    )

    response.cookies.set(AUTH_STATE_COOKIE, "", {
      ...getAuthCookieOptions(new Date(0)),
      maxAge: 0,
    })

    response.cookies.set("redirect_after_login", "", {
      path: "/",
      maxAge: 0,
    })
    response.cookies.set(
      AUTH_USER_COOKIE,
      createUserCookieValue({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tenantId: getMicrosoftTenantId(),
        sessionId,
      }),
      getAuthCookieOptions(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
    )

    return response
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    console.error("Failed to complete Microsoft login:", {
      error: errorMessage,
      stack: error instanceof Error ? error.stack : undefined,
    })

    const authError = errorMessage.includes("Only @alabang.sti.edu.ph Microsoft accounts can sign in")
      ? "domain"
      : "callback"

    const errorUrl = new URL(surveyToken ? `/survey/${surveyToken}` : "/", request.url)
    errorUrl.searchParams.set("authError", authError)
    const response = NextResponse.redirect(errorUrl)

    response.cookies.set(AUTH_STATE_COOKIE, "", {
      ...getAuthCookieOptions(new Date(0)),
      maxAge: 0,
    })

    response.cookies.set("redirect_after_login", "", {
      path: "/",
      maxAge: 0,
    })
    if (!surveyToken) response.cookies.set(AUTH_USER_COOKIE, "", {
      ...getAuthCookieOptions(new Date(0)),
      maxAge: 0,
    })

    return response
  }
}
