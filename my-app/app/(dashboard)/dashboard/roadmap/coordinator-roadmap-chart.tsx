"use client"

import Link from "next/link"
import { useMemo, useRef, useState } from "react"
import { ArrowUpRight } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { buildRoadmapMonths, roadmapStatuses, type RoadmapStatus, type RoadmapTask } from "@/lib/roadmap-progress"
import type { DashboardProject } from "@/lib/projects"

const monthTitle = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" })
const monthLabel = new Intl.DateTimeFormat("en-PH", { month: "short", year: "2-digit", timeZone: "UTC" })
const dateLabel = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" })

function formatDate(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? dateLabel.format(date) : null
}

export function CoordinatorRoadmapChart({ project, phaseStart, items, boardPath }: {
  project: DashboardProject
  phaseStart?: string
  items: RoadmapTask[]
  boardPath: string
}) {
  const months = useMemo(() => buildRoadmapMonths(items, phaseStart ?? project.createdAt), [items, phaseStart, project.createdAt])
  const memberNames = useMemo(() => new Map(project.memberUserIds.flatMap((id, i) =>
    project.members[i] ? [[id, project.members[i]] as const] : [],
  )), [project.memberUserIds, project.members])
  const [activeMonth, setActiveMonth] = useState<string | null>(null)
  const [selection, setSelection] = useState<{ key: string; status: RoadmapStatus } | null>(null)
  const selectedBar = useRef<HTMLButtonElement>(null)
  const hovered = months.find((month) => month.key === activeMonth)
  const selectedMonth = months.find((month) => month.key === selection?.key)
  const selectedStatus = selectedMonth?.statuses.find(({ id }) => id === selection?.status)
  const monthDate = (key: string) => new Date(key + "-01T00:00:00Z")

  return (
    <section className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5" aria-labelledby="roadmap-progress-heading">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="roadmap-progress-heading" className="font-display text-base font-semibold">Group task progress</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Task status by due month. Select a segment to view its tasks.</p>
        </div>
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2">
          <p className="text-xs text-muted-foreground">{phaseStart ? "Capstone 2 started" : "Group created"}</p>
          <p className="text-xs font-medium">{formatDate(phaseStart ?? project.createdAt) ?? "Date unavailable"}</p>
        </div>
      </div>
      {months.every(({ total }) => total === 0) && (
        <p className="mb-3 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">No tasks recorded for this project phase yet.</p>
      )}

      <div className="relative">
        <div className="overflow-x-auto pb-2">
          <div className="relative h-[13rem] pl-9 sm:h-[15rem]" style={{ minWidth: Math.max(260, months.length * 48 + 36) }}>
            <div className="pointer-events-none absolute inset-0 bottom-8 flex flex-col justify-between" aria-hidden="true">
              {[100, 75, 50, 25, 0].map((tick) => <div key={tick} className="relative flex h-px items-center gap-1">
                <span className="w-8 text-right text-[10px] tabular-nums text-muted-foreground">{tick}%</span>
                <span className="flex-1 border-t border-dashed border-border" />
              </div>)}
            </div>
            <div className="relative grid h-full gap-1 sm:gap-3" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
              {months.map((month) => (
                <div key={month.key} className="flex min-w-0 flex-col items-center"
                  onPointerEnter={() => setActiveMonth(month.key)} onPointerLeave={() => setActiveMonth((current) => current === month.key ? null : current)}
                  onFocus={() => setActiveMonth(month.key)} onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setActiveMonth((current) => current === month.key ? null : current)
                  }}>
                  <div className="flex min-h-0 w-4/5 max-w-20 flex-1 flex-col-reverse overflow-hidden rounded-t-md">
                    {month.total ? month.statuses.filter(({ tasks }) => tasks.length > 0).map((status) => (
                      <button key={status.id} type="button"
                        className={`shrink-0 cursor-pointer hover:brightness-110 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foreground ${status.color}`}
                        style={{ height: `${status.height}%` }}
                        aria-label={`${monthTitle.format(monthDate(month.key))}, ${status.label}, ${status.tasks.length} of ${month.total} tasks (${status.percent} percent)`}
                        onClick={(event) => {
                          selectedBar.current = event.currentTarget
                          setActiveMonth(null)
                          setSelection({ key: month.key, status: status.id })
                        }} />
                    )) : <span tabIndex={0} aria-label={`${monthTitle.format(monthDate(month.key))}: no tasks`}
                      className="flex h-full items-center justify-center rounded-t-md border border-dashed border-border/70 text-xs text-muted-foreground">—</span>}
                  </div>
                  <span className="flex h-8 items-center whitespace-nowrap text-center text-[10px] text-muted-foreground sm:text-xs">{monthLabel.format(monthDate(month.key))}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        {hovered && !selection && (
          <div role="tooltip" className="pointer-events-none absolute left-1/2 top-1 z-10 w-[min(15rem,100%)] -translate-x-1/2 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md">
            <p className="font-semibold">{monthTitle.format(monthDate(hovered.key))}</p>
            <p className="mt-0.5 text-muted-foreground">{hovered.total ? `${hovered.total} total tasks` : "No tasks this month"}</p>
            <dl className="mt-2 space-y-1">
              {hovered.statuses.map((status) => <div key={status.id} className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5"><span className={`size-2 rounded-full ${status.color}`} />{status.label}</dt>
                <dd className="tabular-nums">{status.percent}% ({status.tasks.length})</dd>
              </div>)}
            </dl>
          </div>
        )}
      </div>
      <ul aria-label="Task status legend" className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {roadmapStatuses.map((status) => <li key={status.id} className="flex items-center gap-1.5">
          <span className={`size-2.5 rounded-full ${status.color}`} />{status.label}
        </li>)}
      </ul>

      <Dialog open={Boolean(selection)} onOpenChange={(open) => { if (!open) setSelection(null) }}>
        <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
          onCloseAutoFocus={(event) => {
            if (!selectedBar.current?.isConnected) return
            event.preventDefault()
            selectedBar.current.focus({ preventScroll: true })
          }}>
          <header className="shrink-0 space-y-1 border-b px-4 py-4 pr-12 sm:px-5 sm:pr-12">
            <DialogTitle>{selectedStatus?.label ?? "Tasks"}</DialogTitle>
            <DialogDescription>{selection && monthTitle.format(monthDate(selection.key))} · {selectedStatus?.tasks.length ?? 0} tasks</DialogDescription>
          </header>
          <div className="min-h-0 space-y-2 overflow-y-auto overscroll-contain p-4 sm:p-5">
            {selectedStatus?.tasks.length ? selectedStatus.tasks.map((task) => {
              const assignee = task.assigneeName || (task.assigneeId ? memberNames.get(task.assigneeId) ?? "Assigned member" : "Unassigned")
              const status = task.statusLabel ?? (task.status === "inreview" ? "In Review"
                : task.status.startsWith("custom-") ? "Custom workflow status" : selectedStatus.label)
              return <Link key={task.id} href={{ pathname: boardPath, query: { projectId: project.id, taskId: task.id } }}
                onClick={() => setSelection(null)}
                className="block min-w-0 rounded-lg border p-3 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring">
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{task.title}</span>
                  <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div><dt className="text-muted-foreground">Assignee</dt><dd className="[overflow-wrap:anywhere]">{assignee}</dd></div>
                  <div><dt className="text-muted-foreground">Status</dt><dd className={selectedStatus.text}>{status}</dd></div>
                  <div><dt className="text-muted-foreground">Due date</dt><dd>{formatDate(task.dueDate) ?? "No due date"}</dd></div>
                  {task.status === "completed" && <div><dt className="text-muted-foreground">Completion date</dt><dd>{formatDate(task.completedAt) ?? "Not recorded"}</dd></div>}
                </dl>
              </Link>
            }) : <p className="text-sm text-muted-foreground">No tasks currently match this month and status.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
