import type { BacklogApiItem } from "@/app/(dashboard)/dashboard/types"

export const roadmapStatuses = [
  { id: "todo", label: "To Do", color: "bg-slate-400", text: "text-slate-600 dark:text-slate-300" },
  { id: "inprogress", label: "In Progress", color: "bg-blue-500", text: "text-blue-700 dark:text-blue-300" },
  { id: "revision", label: "Revision", color: "bg-orange-500", text: "text-orange-700 dark:text-orange-300" },
  { id: "completed", label: "Completed", color: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-300" },
] as const

export type RoadmapStatus = typeof roadmapStatuses[number]["id"]
export type RoadmapTask = BacklogApiItem & { assigneeName?: string | null; completedAt?: string | null; statusLabel?: string | null }

const monthFormat = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", timeZone: "Asia/Manila" })
const calendarMonth = /^\d{4}-(?:0[1-9]|1[0-2])(?=-|$)/

export function normalizeRoadmapDate(value: unknown): string | null {
  if (typeof value === "string") return value
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) return null
  // PostgreSQL DATE values are parsed as local calendar dates.
  return [
    String(value.getFullYear()).padStart(4, "0"),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-")
}

function monthKey(value: unknown) {
  return normalizeRoadmapDate(value)?.match(calendarMonth)?.[0] ?? null
}

function timestampMonth(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return null
  const parts = monthFormat.formatToParts(date)
  return parts.find(({ type }) => type === "year")?.value + "-" +
    parts.find(({ type }) => type === "month")?.value
}

export function progressStatus(status: string): RoadmapStatus {
  if (status === "completed" || status === "revision" || status === "todo") return status
  // Review and configurable intermediate columns count as work in progress.
  return "inprogress"
}

export function buildRoadmapMonths(tasks: RoadmapTask[], start: string) {
  const first = timestampMonth(start) ?? timestampMonth(new Date().toISOString())!
  const [year, month] = first.split("-").map(Number)
  const buckets = new Map<string, RoadmapTask[]>()
  for (let i = 0; i < 5; i++) {
    const date = new Date(Date.UTC(year, month - 1 + i, 1))
    buckets.set(date.toISOString().slice(0, 7), [])
  }
  for (const task of tasks) {
    if (task.parentId || task.archived || task.deleted) continue
    const key = monthKey(task.dueDate) ?? monthKey(task.startDate) ??
      (task.createdAt ? timestampMonth(task.createdAt) : null)
    if (!key) continue
    const bucket = buckets.get(key) ?? []
    bucket.push(task)
    buckets.set(key, bucket)
  }

  return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, items]) => {
    const byStatus = roadmapStatuses.map(({ id }) => items.filter((task) => progressStatus(task.status) === id))
    const precise = byStatus.map((tasks) => items.length ? (tasks.length * 1000) / items.length : 0)
    const rounded = precise.map(Math.floor)
    const remaining = items.length ? 1000 - rounded.reduce((total, value) => total + value, 0) : 0
    const remainders = precise.map((value, index) => ({ index, fraction: value - rounded[index] }))
      .sort((a, b) => b.fraction - a.fraction)
    for (const { index } of remainders.slice(0, remaining)) rounded[index]++
    return {
      key, total: items.length,
      statuses: roadmapStatuses.map((status, index) => ({
        ...status, tasks: byStatus[index], percent: rounded[index] / 10,
      })),
    }
  })
}

