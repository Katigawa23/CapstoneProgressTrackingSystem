import { getPublicTaskSurvey, hasSubmittedPublicSurvey } from "@/lib/server-task-survey"
import { isStiSurveyRespondent, isSurveyId } from "@/lib/task-survey"
import { PublicSurveyForm } from "./survey-form"
import { readSurveyRespondent } from "@/lib/server-survey-respondent"

export const dynamic = "force-dynamic"

export default async function PublicSurveyPage({ params, searchParams }: {
  params: Promise<{ token: string }>; searchParams: Promise<{ respondent?: string; authError?: string }>
}) {
  const { token } = await params
  const survey = isSurveyId(token) ? await getPublicTaskSurvey(token) : null
  const access = survey?.settings?.respondentAccess
  const { respondent: mode, authError } = await searchParams
  const external = access === "mixed" && mode === "email"
  const user = !external && (survey?.settings?.requireSignIn || survey?.settings?.collectEmail)
    ? await readSurveyRespondent(token) : null
  const stiUser = isStiSurveyRespondent(user) ? user : null
  const path = `/survey/${token}`
  const stiPath = `${path}?respondent=sti`
  const chooseAccess = access === "sti" ? !stiUser : access === "mixed" ? !external && (mode !== "sti" || !stiUser) : false
  const respondent = access ? stiUser : user
  const alreadySubmitted = survey?.settings?.limitOne && respondent
    ? await hasSubmittedPublicSurvey(token, respondent.id)
    : false

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-8 sm:py-12">
      <p className="text-sm font-semibold text-muted-foreground">Trachsphere</p>
      {authError ? <p role="alert" className="text-sm text-destructive">
        {authError === "domain" ? "Use an STI College Alabang Microsoft account." : "Sign-in could not be completed. Try again."}
      </p> : null}
      {survey?.settings && alreadySubmitted ? (
        <p role="status" className="whitespace-pre-wrap rounded-lg border bg-card p-5">{survey.settings.confirmation}</p>
      ) : survey && chooseAccess ? (
        <div className="space-y-4 rounded-xl border bg-card p-5">
          <h1 className="text-2xl font-semibold">{survey.title}</h1>
          <p className="text-sm text-muted-foreground">
            {access === "sti" ? "Sign in with your STI College Alabang Microsoft 365 account to respond." : "Use your STI account or continue with an email address."}
          </p>
          <div className="flex flex-wrap gap-2">
            <a className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
              href={stiUser ? stiPath : `/api/auth/microsoft?redirect=${encodeURIComponent(stiPath)}`}>Sign in with STI Account</a>
            {access === "mixed" && <a className="inline-flex items-center rounded-md border px-4 py-2 text-sm"
              href={`${path}?respondent=email`}>Continue with Email</a>}
          </div>
        </div>
      ) : survey?.settings?.requireSignIn && !user ? (
        <div className="space-y-3 rounded-xl border bg-card p-5">
          <h1 className="text-2xl font-semibold">{survey.title}</h1>
          <p className="text-sm">Sign in with your Trachsphere Microsoft account before answering this survey.</p>
          <a className="inline-flex rounded bg-primary px-4 py-2 text-sm text-primary-foreground" href={`/api/auth/microsoft?redirect=${encodeURIComponent(`/survey/${token}`)}`}>Sign in to answer</a>
        </div>
      ) : survey ? <PublicSurveyForm token={token} survey={survey} signedIn={Boolean(access ? stiUser : user)}
        verifiedEmail={access && !external ? stiUser?.email : undefined} respondentMode={external ? "email" : access ? "sti" : undefined} /> : (
        <h1 className="text-xl font-semibold">This survey is unavailable or closed.</h1>
      )}
    </main>
  )
}
