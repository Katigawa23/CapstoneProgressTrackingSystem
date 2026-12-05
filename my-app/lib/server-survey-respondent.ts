import { cookies } from "next/headers"
import { readSurveyRespondentCookie, SURVEY_RESPONDENT_COOKIE } from "@backend/auth/session"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { isStiSurveyRespondent, isSurveyId } from "@/lib/task-survey"

export function getSurveySignInToken(redirect: string | undefined) {
  const match = redirect?.match(/^\/survey\/([\da-f-]+)(?:\?respondent=sti)?$/i)
  return isSurveyId(match?.[1]) ? match[1] : null
}

export async function readSurveyRespondent(token: string) {
  const cookieStore = await cookies()
  const respondent = readSurveyRespondentCookie(cookieStore.get(SURVEY_RESPONDENT_COOKIE)?.value, token)
  return isStiSurveyRespondent(respondent) ? respondent : readAuthenticatedUser(true)
}
