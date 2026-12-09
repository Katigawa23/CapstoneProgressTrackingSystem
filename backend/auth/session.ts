import { createHmac, timingSafeEqual } from "crypto"

export const AUTH_STATE_COOKIE = "tracksphere_oauth_state"
export const AUTH_USER_COOKIE = "tracksphere_auth_user"
export const STUDENT_ACCESS_COOKIE = "tracksphere_student_access"
export const STUDENT_ACCESS_COOKIE_MS = 60 * 60 * 1000
export const SURVEY_RESPONDENT_COOKIE = "tracksphere_survey_respondent"
export const SURVEY_RESPONDENT_SESSION_MS = 24 * 60 * 60 * 1000

type SurveyRespondent = { id: string; email: string }
type RestrictedStudent = SurveyRespondent & { name: string; tenantId: string }

type AuthCookieUser = {
  id: string
  name: string
  email: string
  role: "student" | "faculty" | "admin"
  tenantId: string
  sessionId: string
  expiresAt: number
}

function normalizeAuthCookieRole(role: unknown): AuthCookieUser["role"] | null {
  if (role === "student" || role === "faculty" || role === "admin") {
    return role
  }

  if (role === "adviser") {
    return "faculty"
  }

  return null
}

function getSessionSecret() {
  return (
    process.env.AUTH_SECRET?.trim() ||
    process.env.auth_secret?.trim() ||
    process.env.NEXTAUTH_SECRET?.trim() ||
    process.env.MICROSOFT_CLIENT_SECRET?.trim() ||
    process.env.client_secret?.trim() ||
    process.env.microsoft_client_secret?.trim() ||
    ""
  )
}

function signValue(value: string) {
  const secret = getSessionSecret()

  if (!secret) {
    return null
  }

  return createHmac("sha256", secret).update(value).digest("base64url")
}

function encodeSignedPayload(payload: object) {
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")
  const signature = signValue(encodedPayload)

  if (!signature) {
    return encodedPayload
  }

  return `${encodedPayload}.${signature}`
}

function decodeSignedPayload<T>(value: string | undefined) {
  if (!value) {
    return null
  }

  const [encodedPayload, signature] = value.split(".")

  if (!encodedPayload) {
    return null
  }

  if (signature) {
    const expectedSignature = signValue(encodedPayload)

    if (!expectedSignature) {
      return null
    }

    const signatureBuffer = Buffer.from(signature)
    const expectedBuffer = Buffer.from(expectedSignature)

    if (
      signatureBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(signatureBuffer, expectedBuffer)
    ) {
      return null
    }
  }

  try {
    return JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as T
  } catch {
    return null
  }
}

export function createStateCookieValue(state: string) {
  return encodeSignedPayload({
    state,
    expiresAt: Date.now() + 10 * 60 * 1000,
  })
}

export function createSurveyRespondentCookie(token: string, user: SurveyRespondent) {
  if (!getSessionSecret()) throw new Error("Survey sign-in requires a signing secret")
  return encodeSignedPayload({
    token,
    id: user.id,
    email: user.email,
    expiresAt: Date.now() + SURVEY_RESPONDENT_SESSION_MS,
  })
}

export function readSurveyRespondentCookie(value: string | undefined, token: string): SurveyRespondent | null {
  if (!value || !/^[\w-]+\.[\w-]+$/.test(value)) return null
  const payload = decodeSignedPayload<SurveyRespondent & { token: string; expiresAt: number }>(value)
  if (!payload || payload.token !== token || !Number.isFinite(payload.expiresAt) || payload.expiresAt <= Date.now() ||
      typeof payload.id !== "string" || !payload.id || typeof payload.email !== "string") return null
  return { id: payload.id, email: payload.email }
}

export function createUserCookieValue(user: {
  id: string
  name: string
  email: string
  role: "student" | "faculty" | "admin"
  tenantId: string
  sessionId: string
}) {
  return encodeSignedPayload({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    tenantId: user.tenantId,
    sessionId: user.sessionId,
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
  })
}

export function readStateCookieValue(value: string | undefined) {
  if (!value || !/^[\w-]+\.[\w-]+$/.test(value)) return null
  const payload = decodeSignedPayload<{ state: string; expiresAt: number }>(value)

  if (!payload || payload.expiresAt < Date.now()) {
    return null
  }

  return payload.state
}

export function readUserCookieValue(value: string | undefined) {
  if (!value || !/^[\w-]+\.[\w-]+$/.test(value)) return null
  const payload = decodeSignedPayload<AuthCookieUser>(value)
  const normalizedRole = normalizeAuthCookieRole(payload?.role)

  if (
    !payload ||
    typeof payload.id !== "string" ||
    typeof payload.name !== "string" ||
    typeof payload.email !== "string" ||
    !normalizedRole ||
    typeof payload.tenantId !== "string" ||
    typeof payload.sessionId !== "string" ||
    typeof payload.expiresAt !== "number" ||
    payload.expiresAt < Date.now()
  ) {
    return null
  }

  return {
    ...payload,
    role: normalizedRole,
  }
}

export function createStudentAccessCookie(student: RestrictedStudent) {
  if (!getSessionSecret()) throw new Error("Student access checks require a signing secret")
  return encodeSignedPayload({
    id: student.id, email: student.email, name: student.name, tenantId: student.tenantId,
    purpose: "student-access", expiresAt: Date.now() + STUDENT_ACCESS_COOKIE_MS,
  })
}

export function readStudentAccessCookie(value: string | undefined): RestrictedStudent | null {
  if (!value || !/^[\w-]+\.[\w-]+$/.test(value)) return null
  const student = decodeSignedPayload<RestrictedStudent & { purpose: string; expiresAt: number }>(value)
  if (!student || student.purpose !== "student-access" || !Number.isFinite(student.expiresAt) ||
    student.expiresAt <= Date.now() || typeof student.id !== "string" || !student.id ||
    typeof student.email !== "string" || typeof student.name !== "string" || typeof student.tenantId !== "string") return null
  return { id: student.id, email: student.email, name: student.name, tenantId: student.tenantId }
}

export function getAuthCookieOptions(expires?: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    ...(expires ? { expires } : {}),
  }
}
