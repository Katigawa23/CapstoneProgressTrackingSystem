import { taskAssigneeIds } from "@/lib/task-assignees"
import Link from "next/link"
import { useRef, useState } from "react"
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CircleCheck,
  Clock3,
  FileCheck2,
  MessageSquareText,
  Users,
} from "lucide-react"

import { AvatarNameTooltip } from "@/components/ui/avatar"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import type { DashboardProject } from "@/lib/projects"
import { progressStatus, roadmapStatuses, type RoadmapTask } from "@/lib/roadmap-progress"

const cardClass =
  "min-w-0 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-sm sm:p-5"

function formatDate(value?: string | null) {
  if (!value) return "No date"
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? "No date"
    : date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}

function getInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase()
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-5 text-sm text-muted-foreground">{children}</p>
}

export function CoordinatorRoadmapOverview({ project, items, boardPath }: {
  project: DashboardProject
  items: RoadmapTask[]
  boardPath: string
}) {
  const [selectedStatusId, setSelectedStatusId] = useState<string | null>(null)
  const statusTrigger = useRef<HTMLButtonElement>(null)
  const now = new Date()
  const rootItems = items.filter((item) => !item.parentId)
  const statusCards = roadmapStatuses.map((style) => ({
    ...style,
    tasks: rootItems.filter((item) => progressStatus(item.status) === style.id)
      .sort((a, b) => new Date(b.completedAt ?? b.createdAt ?? 0).getTime() -
        new Date(a.completedAt ?? a.createdAt ?? 0).getTime()),
  }))
  const largestStatusCount = Math.max(1, ...statusCards.map((status) => status.tasks.length))
  const selectedStatus = statusCards.find(({ id }) => id === selectedStatusId)

  const upcomingDeadlines = rootItems
    .filter((item) => item.dueDate && item.status !== "completed" && new Date(item.dueDate) >= now)
    .sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime())
    .slice(0, 4)
  const completedMilestones = rootItems
    .filter((item) => item.status === "completed")
    .sort((a, b) => new Date(b.dueDate ?? b.createdAt ?? 0).getTime() - new Date(a.dueDate ?? a.createdAt ?? 0).getTime())
    .slice(0, 4)
  const delayedTasks = rootItems
    .filter((item) => item.dueDate && item.status !== "completed" && new Date(item.dueDate) < now)
    .sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime())
    .slice(0, 4)
  const recentActivities = [...rootItems]
    .filter((item) => item.createdAt)
    .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime())
    .slice(0, 4)
  const members = project.members.map((name, index) => {
    const userId = project.memberUserIds[index]
    const assigned = userId ? rootItems.filter((item) => taskAssigneeIds(item).includes(userId)) : []
    const completed = assigned.filter((item) => item.status === "completed").length
    return {
      name,
      initials: getInitials(name),
      assigned: assigned.length,
      completed,
      percent: assigned.length ? Math.round((completed / assigned.length) * 100) : 0,
    }
  })
  const feedbackItems = rootItems
    .filter((item) => item.status === "revision" || item.status === "completed")
    .sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime())
    .slice(0, 4)

  return (
    <div className="space-y-5">
      <section className={cardClass}>
        <SectionHeading icon={FileCheck2} title="Tasks per status" description="Current distribution of all group tasks." />
        <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <TooltipProvider delayDuration={250}>
          {statusCards.map((status) => (
            <Tooltip key={status.id}>
              <TooltipTrigger asChild>
              <button type="button" aria-haspopup="dialog" className="min-w-0 rounded-xl border border-border bg-muted/30 p-3 text-left hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring"
                onClick={(event) => {
                  statusTrigger.current = event.currentTarget
                  setSelectedStatusId(status.id)
                }}>
              <span className="flex flex-col gap-1">
                <span className={`flex items-center gap-2 text-xs font-semibold sm:text-sm ${status.text}`}><span className={`size-2 shrink-0 rounded-full ${status.color}`} aria-hidden="true" />{status.label}</span>
                <span className="text-2xl font-semibold tabular-nums text-foreground">{status.tasks.length}</span>
              </span>
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-[var(--surface-hover)]">
                <span className={`block h-full rounded-full ${status.color}`} style={{ width: `${(status.tasks.length / largestStatusCount) * 100}%` }} />
              </span>
              </button>
              </TooltipTrigger>
              <TooltipContent sideOffset={6} className="max-w-64 text-left">
                {status.tasks.length ? (
                  <>
                    <ul className="list-disc space-y-1 pl-4">
                      {status.tasks.slice(0, 4).map((task) => <li key={task.id} className="break-words">{task.title}</li>)}
                    </ul>
                    {status.tasks.length > 4 ? <p className="mt-1">+{status.tasks.length - 4} more · Click to view all</p> : null}
                  </>
                ) : "No tasks in this status."}
              </TooltipContent>
            </Tooltip>
          ))}
          </TooltipProvider>
        </div>
        <Dialog open={Boolean(selectedStatus)} onOpenChange={(open) => { if (!open) setSelectedStatusId(null) }}>
          <DialogContent className="flex max-h-[70dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
            onCloseAutoFocus={(event) => {
              if (!statusTrigger.current?.isConnected) return
              event.preventDefault()
              statusTrigger.current.focus({ preventScroll: true })
            }}>
            <header className="space-y-1 border-b px-4 py-3 pr-12">
              <DialogTitle>{selectedStatus?.label ?? "Tasks"}</DialogTitle>
              <DialogDescription>{selectedStatus?.tasks.length ?? 0} tasks in this status</DialogDescription>
            </header>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-1">
              {selectedStatus?.tasks.length ? selectedStatus.tasks.map((task) => (
                <Link key={task.id} href={{ pathname: boardPath, query: { projectId: project.id, taskId: task.id } }}
                  className="block break-words border-b px-1 py-2.5 text-sm last:border-0 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => setSelectedStatusId(null)}>
                  {task.title}
                </Link>
              )) : <p className="py-3 text-sm text-muted-foreground">No tasks in this status.</p>}
            </div>
          </DialogContent>
        </Dialog>
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className={cardClass}>
          <SectionHeading icon={CalendarClock} title="Upcoming deadlines" description="Next task deadlines from this group." />
          <div className="mt-3">
            {!upcomingDeadlines.length ? <EmptyState>No upcoming deadlines.</EmptyState> : upcomingDeadlines.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 last:border-0">
                <div><p className="font-medium">{item.title}</p><p className="mt-1 text-xs text-muted-foreground">{item.priority ?? "Medium"} priority</p></div>
                <p className="shrink-0 text-sm font-semibold text-blue-700 dark:text-blue-300">{formatDate(item.dueDate)}</p>
              </div>
            ))}
          </div>
        </section>

        <section className={cardClass}>
          <SectionHeading icon={CircleCheck} title="Completed tasks" description="Completed tasks in this group." />
          <div className="mt-3 space-y-2.5">
            {!completedMilestones.length ? <EmptyState>No completed tasks yet.</EmptyState> : completedMilestones.map((item) => (
              <div key={item.id} className="flex gap-3 rounded-lg border border-border bg-muted/25 px-3 py-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><div className="min-w-0 wrap-break-word"><p className="font-medium">{item.title}</p><p className="mt-1 text-xs text-muted-foreground">Target date {formatDate(item.dueDate ?? item.createdAt)}</p></div></div>
            ))}
          </div>
        </section>

        <section className={cardClass}>
          <SectionHeading icon={AlertTriangle} title="Overdue tasks" description="Incomplete tasks past their deadline." tone="danger" />
          <div className="mt-3">
            {!delayedTasks.length ? <EmptyState>No overdue tasks.</EmptyState> : delayedTasks.map((item) => {
              const daysLate = Math.max(1, Math.ceil((now.getTime() - new Date(item.dueDate!).getTime()) / 86_400_000))
              return (
                <div key={item.id} className="border-b border-slate-100 py-2 last:border-0 dark:border-[var(--border)]">
                  <div className="flex flex-wrap items-start justify-between gap-2"><p className="font-medium">{item.title}</p><span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">{daysLate} {daysLate === 1 ? "day" : "days"} late</span></div>
                  <p className="mt-2 text-xs text-muted-foreground">Due {formatDate(item.dueDate)}</p>
                </div>
              )
            })}
          </div>
        </section>

        <section className={cardClass}>
          <SectionHeading icon={Clock3} title="Recent activity" description="Latest tasks created in this group." />
          <div className="mt-3 space-y-2.5">
            {!recentActivities.length ? <EmptyState>No recent activity.</EmptyState> : recentActivities.map((item) => (
              <div key={item.id} className="border-l-2 border-blue-500 pl-4"><p className="font-medium">{item.title}</p><p className="mt-1 text-xs capitalize text-muted-foreground">{item.status} · {formatDate(item.createdAt)}</p></div>
            ))}
          </div>
        </section>
      </div>

      <section className={cardClass}>
        <SectionHeading icon={Users} title="Group members’ progress" description="Assigned and completed tasks for every student." />
        {!members.length ? <EmptyState>No student members assigned.</EmptyState> : (
          <div className="mt-3 grid gap-2 lg:grid-cols-3">
            {members.map((member) => (
              <div key={member.name} className="rounded-md border border-slate-200 p-2.5 dark:border-[var(--border)]">
                <div className="flex items-center gap-3"><AvatarNameTooltip name={member.name}><div tabIndex={0} className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">{member.initials}</div></AvatarNameTooltip><div><p className="font-semibold">{member.name}</p><p className="text-xs text-muted-foreground">{member.completed} of {member.assigned} tasks completed</p></div></div>
                <div className="mt-2 flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-[var(--surface-hover)]"><div className="h-full rounded-full bg-blue-600" style={{ width: `${member.percent}%` }} /></div><span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{member.percent}%</span></div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={cardClass}>
        <SectionHeading icon={MessageSquareText} title="Adviser feedback timeline" description="Tasks currently for revision or already approved." />
        <div className="mt-3">
          {!feedbackItems.length ? <EmptyState>No revision or approval records yet.</EmptyState> : feedbackItems.map((item, index) => {
            const approved = item.status === "completed"
            return (
              <div key={item.id} className="relative flex gap-2.5 pb-3 last:pb-0">
                {index < feedbackItems.length - 1 ? <div className="absolute left-[9px] top-5 h-full w-px bg-slate-200 dark:bg-[var(--border)]" /> : null}
                <div className={`relative mt-1 h-5 w-5 shrink-0 rounded-full border-4 border-white dark:border-[var(--card)] ${approved ? "bg-emerald-500" : "bg-amber-500"}`} />
                <div className="flex flex-1 flex-col gap-1 sm:flex-row sm:justify-between"><div><p className="font-medium">{item.title} {approved ? "approved" : "needs revision"}</p><p className="mt-1 text-sm text-muted-foreground">{item.description || (approved ? "Task marked as completed." : "Task returned for revision.")}</p></div><p className="shrink-0 text-xs text-muted-foreground">{formatDate(item.createdAt)}</p></div>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}

function SectionHeading({ icon: Icon, title, description, tone = "default" }: {
  icon: typeof CalendarClock
  title: string
  description: string
  tone?: "default" | "danger"
}) {
  return (
    <div className="flex items-center gap-3">
      <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${tone === "danger" ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-[color:rgba(var(--brand-primary-rgb),0.12)] text-[var(--brand-primary-fixed)] dark:text-cyan-300"}`}>
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div>
        <h2 className="font-display text-base font-semibold">{title}</h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
    </div>
  )
}
