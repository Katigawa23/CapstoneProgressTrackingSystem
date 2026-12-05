"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Separator } from "@/components/ui/separator"
import Link from "next/link"
import { ArrowUpRight, ChevronDown, ClipboardList, Plus } from "lucide-react"

import type { SurveySummary } from "@/lib/task-survey"
type SurveyList = {
  progress: { target: number } | null
  surveys?: SurveySummary[]
  canAccessSurveys?: boolean
}
export type SurveyListCache = Map<string, { data: SurveyList; loadedAt: number }>
const surveyListFreshMs = 15_000
const actionClass = "h-9 w-9 rounded-[2px] p-0 hover:opacity-90"
const actionStyle = { backgroundColor: "var(--brand-primary-fixed)", color: "var(--brand-primary-fixed-foreground)" }

export function TaskResearchProgress({ taskId, canEdit, surveyEnabled, initialSurveys, cache, cacheKey }: {
  taskId: string
  canEdit: boolean
  surveyEnabled: boolean
  initialSurveys?: SurveySummary[]
  cache: SurveyListCache
  cacheKey: string
}) {
  const endpoint = `/api/backlog-items/${encodeURIComponent(taskId)}/research-progress`
  const surveyPath = `/dashboard/surveys/${encodeURIComponent(taskId)}`
  const [data, setData] = useState(() => cache.get(cacheKey)?.data)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [isExpanded, setIsExpanded] = useState(true)

  useEffect(() => {
    const cached = cache.get(cacheKey)
    if (attempt === 0 && cached && Date.now() - cached.loadedAt < surveyListFreshMs) return

    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" })
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          if (controller.signal.aborted) return
          cache.delete(cacheKey)
          setData({ progress: null, canAccessSurveys: false })
        }
        if (!response.ok) throw new Error("Could not load research progress.")
        const result: SurveyList = await response.json()
        if (controller.signal.aborted) return
        cache.set(cacheKey, { data: result, loadedAt: Date.now() })
        setData(result)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void load()
    return () => controller.abort()
  }, [endpoint, attempt, cache, cacheKey])

  const surveys = data?.surveys ?? initialSurveys ?? []
  const hasSurveyAccess = data ? Boolean(data.progress && data.canAccessSurveys) : initialSurveys !== undefined
  const hasSurveyList = data !== undefined || initialSurveys !== undefined
  if (hasSurveyList ? !hasSurveyAccess || (!surveys.length && !canEdit) : !surveyEnabled && !failed) return null

  return (
    <>
      <Separator className="mt-4 bg-slate-200 dark:bg-[var(--border)]" />
      <Collapsible open={isExpanded} onOpenChange={setIsExpanded} className="mt-4 space-y-3">
        <div className="flex w-full items-start justify-between gap-3">
          <CollapsibleTrigger asChild>
            <button type="button"
              className="inline-flex items-center gap-2 text-left text-slate-900 transition hover:text-slate-700 dark:text-slate-100 dark:hover:text-slate-200"
              aria-label={`${isExpanded ? "Collapse" : "Expand"} survey`}>
              <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 transition-transform ${isExpanded ? "rotate-0" : "-rotate-90"}`} />
              <span className="text-[15px] font-semibold">Survey</span>
              {hasSurveyList && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-[var(--border)] dark:text-slate-300">
                {surveys.length}
              </span>}
            </button>
          </CollapsibleTrigger>
          <div className="mt-0.5 flex items-center gap-2">
            {canEdit && hasSurveyAccess ? (
              <Button asChild size="sm" className={actionClass} style={actionStyle}>
                <Link href={surveyPath + "?new=1"} prefetch={false} aria-label="Create survey" title="Create survey">
                  <Plus aria-hidden className="h-4 w-4" />
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
        <CollapsibleContent className="space-y-3 pl-6">
          {failed ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <p role="status">{hasSurveyList ? "Couldn’t refresh surveys." : "Couldn’t load surveys."}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => {
                setFailed(false)
                setAttempt((value) => value + 1)
              }}>Retry</Button>
            </div>
          ) : !hasSurveyList ? <p role="status" className="text-sm text-muted-foreground">Loading surveys…</p> : null}
          {surveys.map((survey) => (
            <Link key={survey.token} href={surveyPath + "?survey=" + encodeURIComponent(survey.token)}
              className="flex min-w-0 items-center gap-2.5 rounded-[2px] border border-slate-200 bg-white px-2.5 py-1.5 text-sm shadow-sm transition-colors hover:bg-slate-50 dark:border-[var(--border)] dark:bg-[var(--card)] dark:hover:bg-[#2c2c2c]">
              <ClipboardList aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 break-words font-medium">{survey.title?.trim() || "Untitled survey"}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{survey.closed ? "Closed" : survey.published ? "Published" : "Draft"}</span>
              <ArrowUpRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </CollapsibleContent>
      </Collapsible>
    </>
  )
}
