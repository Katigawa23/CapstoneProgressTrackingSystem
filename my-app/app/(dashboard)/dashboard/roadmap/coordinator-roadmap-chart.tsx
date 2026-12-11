"use client"

import { taskAssigneeIds } from "@/lib/task-assignees"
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
  const [activeSegment, setActiveSegment] = useState<{ key: string; status: RoadmapStatus | null } | null>(null)
  const [selection, setSelection] = useState<{ key: string; status: RoadmapStatus } | null>(null)
  const selectedBar = useRef<HTMLButtonElement>(null)
  const hovered = months.find((month) => month.key === activeSegment?.key)
  const status = hovered?.statuses.find(({ id }) => id === activeSegment?.status)
  const selectedMonth = months.find((month) => month.key === selection?.key)
  const selectedStatus = selectedMonth?.statuses.find(({ id }) => id === selection?.status)
  const tickStep = Math.max(1, Math.ceil(Math.max(0, ...months.map(({ total }) => total)) / 4))
  const maxTasks = tickStep * 4
  const monthDate = (key: string) => new Date(key + "-01T00:00:00Z")
  const assigneeName = (task: RoadmapTask) =>
    task.assigneeName || taskAssigneeIds(task).map((id) => memberNames.get(id) ?? "Assigned member").join(", ") || "Unassigned"

  return (
    <section className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5" aria-labelledby="roadmap-progress-heading">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="roadmap-progress-heading" className="font-display text-base font-semibold">Group task progress</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Task counts by due month. Hover to see task names or select a segment for the full list.</p>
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
          <div className="relative h-[13rem] pl-9 pt-2 sm:h-[15rem]" style={{ minWidth: Math.max(260, months.length * 48 + 36) }}>
            <div className="pointer-events-none absolute inset-x-0 top-2 bottom-8 flex flex-col justify-between" aria-hidden="true">
              {[4, 3, 2, 1, 0].map((tick) => <div key={tick} className="relative flex h-px items-center gap-1">
                <span className="w-8 text-right text-[10px] tabular-nums text-muted-foreground">{tick * tickStep}</span>
                <span className="flex-1 border-t border-dashed border-border" />
              </div>)}
            </div>
            <div className="relative grid h-full gap-1 sm:gap-3" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
              {months.map((month) => (
                <div key={month.key} className="flex min-w-0 flex-col items-center"
                  onPointerLeave={() => setActiveSegment((current) => current?.key === month.key ? null : current)}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setActiveSegment((current) => current?.key === month.key ? null : current)
                  }}>
                  <div className="flex min-h-0 w-4/5 max-w-20 flex-1 flex-col-reverse overflow-hidden rounded-t-md">
                    {month.total ? month.statuses.filter(({ tasks }) => tasks.length > 0).map((status) => (
                      <button key={status.id} type="button"
                        className={`shrink-0 cursor-pointer hover:brightness-110 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foreground ${status.color}`}
                        style={{ height: `${(status.tasks.length / maxTasks) * 100}%` }}
                        aria-label={`${monthTitle.format(monthDate(month.key))}, ${status.label}, ${status.tasks.length} of ${month.total} tasks (${status.percent} percent)`}
                        onPointerEnter={() => setActiveSegment({ key: month.key, status: status.id })}
                        onPointerLeave={() => setActiveSegment(null)}
                        onFocus={() => setActiveSegment({ key: month.key, status: status.id })}
                        onClick={(event) => {
                          selectedBar.current = event.currentTarget
                          setActiveSegment(null)
                          setSelection({ key: month.key, status: status.id })
                        }} />
                    )) : <span tabIndex={0} aria-label={`${monthTitle.format(monthDate(month.key))}: no tasks`}
                      onPointerEnter={() => setActiveSegment({ key: month.key, status: null })}
                      onFocus={() => setActiveSegment({ key: month.key, status: null })}
                      className="flex h-5 items-center justify-center text-xs text-muted-foreground">—</span>}
                  </div>
                  <span className="flex h-8 items-center whitespace-nowrap text-center text-[10px] text-muted-foreground sm:text-xs">{monthLabel.format(monthDate(month.key))}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        {hovered && !selection && (
          <div role="tooltip" className="pointer-events-none absolute left-1/2 top-1 z-10 w-[min(23rem,100%)] -translate-x-1/2 rounded-xl border bg-popover text-xs text-popover-foreground shadow-lg">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 border-b px-3.5 py-2.5">
              <p className="text-sm font-semibold">{monthTitle.format(monthDate(hovered.key))}</p>
              <p className="text-muted-foreground">{hovered.total ? `${hovered.total} total tasks` : "No tasks this month"}</p>
            </div>
            {status && <div className="px-3.5 py-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex min-w-0 items-center gap-1.5 font-semibold">
                    <span className={`size-2 shrink-0 rounded-full ${status.color}`} aria-hidden="true" />{status.label}
                  </p>
                  <p className="shrink-0 tabular-nums text-muted-foreground">
                    {status.tasks.length} {status.tasks.length === 1 ? "task" : "tasks"} · {status.percent}%
                  </p>
                </div>
                {status.tasks.length > 0 && <ul className="mt-1 space-y-1 pl-3.5">
                  {status.tasks.slice(0, 2).map((task) => {
                    const completed = task.status === "completed" ? formatDate(task.completedAt) : null
                    const due = formatDate(task.dueDate)
                    return <li key={task.id} className="min-w-0">
                      <p className="truncate font-medium">{task.title}</p>
                      <div className="flex min-w-0 justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="truncate">{assigneeName(task)}</span>
                        <span className="shrink-0">{completed ? `Completed ${completed}` : due ? `Due ${due}` : "No due date"}</span>
                      </div>
                    </li>
                  })}
                </ul>}
                {status.tasks.length > 2 && <p className="mt-1 pl-3.5 text-muted-foreground">+{status.tasks.length - 2} more in this segment</p>}
            </div>}
          </div>
        )}
      </div>
      <ul aria-label="Task status legend" className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {roadmapStatuses.map((status) => <li key={status.id} className="flex items-center gap-1.5">
          <span className={`size-2.5 rounded-full ${status.color}`} />{status.label}
        </li>)}
      </ul>

      <Dialog open={Boolean(selection)} onOpenChange={(open) => { if (!open) setSelection(null) }}>
        <DialogContent className="flex max-h-[min(70dvh,34rem)] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
          onCloseAutoFocus={(event) => {
            if (!selectedBar.current?.isConnected) return
            event.preventDefault()
            selectedBar.current.focus({ preventScroll: true })
          }}>
          <header className="shrink-0 space-y-1 border-b px-4 py-3 pr-12">
            <DialogTitle>{selectedStatus?.label ?? "Tasks"}</DialogTitle>
            <DialogDescription>{selection && monthTitle.format(monthDate(selection.key))} · {selectedStatus?.tasks.length ?? 0} tasks</DialogDescription>
          </header>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-1">
            {selectedStatus?.tasks.length ? selectedStatus.tasks.map((task) => {
              const assignee = assigneeName(task)
              const status = task.statusLabel ?? (task.status === "inreview" ? "In Review"
                : task.status.startsWith("custom-") ? "Custom workflow status" : selectedStatus.label)
              return <Link key={task.id} href={{ pathname: boardPath, query: { projectId: project.id, taskId: task.id } }}
                onClick={() => setSelection(null)}
                className="block min-w-0 border-b px-1 py-2.5 last:border-b-0 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring">
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{task.title}</span>
                  <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
                  <span className="text-muted-foreground [overflow-wrap:anywhere]">{assignee}</span>
                  <span className={selectedStatus.text}>{status}</span>
                </div>
                <dl className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  <div><dt className="inline">Due </dt><dd className="inline">{formatDate(task.dueDate) ?? "not set"}</dd></div>
                  {task.status === "completed" && <div><dt className="inline">Completed </dt><dd className="inline">{formatDate(task.completedAt) ?? "date not recorded"}</dd></div>}
                </dl>
              </Link>
            }) : <p className="text-sm text-muted-foreground">No tasks currently match this month and status.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
