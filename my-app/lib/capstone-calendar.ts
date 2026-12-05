export type CapstonePhase = "capstone1" | "break" | "capstone2"
export type CapstoneSchedule = { endedAt: string; resumedAt: string | null }
export type CapstoneAction = "end-capstone-1" | "start-capstone-2"

const MANILA_OFFSET = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
export const JOURNAL_WEEK_MS = 7 * DAY_MS

export const capstonePhaseLabels: Record<CapstonePhase, string> = {
  capstone1: "Capstone 1",
  break: "On break",
  capstone2: "Capstone 2",
}

export function isCapstoneProject(projectType: string) {
  return /\bcapstone\b/i.test(projectType)
}

export function getCoordinatorGroupType(program: string): "Capstone" | "Thesis" | "" {
  const label = program.trim().toLowerCase().replace(/[^a-z]/g, "")
  if (!label) return ""
  return ["bsit", "bsinformationtechnology", "bachelorofscienceininformationtechnology"].includes(label)
    ? "Capstone"
    : "Thesis"
}

export function capstonePhase(schedule: CapstoneSchedule | null): CapstonePhase {
  return schedule ? schedule.resumedAt ? "capstone2" : "break" : "capstone1"
}

function manilaDayStart(timestamp: number) {
  return Math.floor((timestamp + MANILA_OFFSET) / DAY_MS) * DAY_MS - MANILA_OFFSET
}

export function journalCalendar(createdAt: string, schedule: CapstoneSchedule | null, now: number) {
  const created = new Date(createdAt).getTime()
  const firstStart = manilaDayStart(Number.isFinite(created) ? created : now)
  const endedAt = schedule ? new Date(schedule.endedAt).getTime() : null
  const resumedAt = schedule?.resumedAt ? new Date(schedule.resumedAt).getTime() : null
  const secondStart = resumedAt === null ? null : manilaDayStart(resumedAt)
  const indexAt = (timestamp: number, start: number) => Math.floor(Math.max(0, timestamp - start) / JOURNAL_WEEK_MS)
  const firstCount = indexAt(endedAt === null ? now : endedAt - 1, firstStart) + 1
  const count = firstCount + (secondStart === null ? 0 : indexAt(now, secondStart) + 1)

  return {
    count,
    nextWeekAt: endedAt !== null && secondStart === null ? null
      : secondStart === null ? firstStart + count * JOURNAL_WEEK_MS
      : secondStart + (count - firstCount) * JOURNAL_WEEK_MS,
    weekAt(timestamp: number): number | null {
      if (!Number.isFinite(timestamp)) return null
      if (endedAt === null || timestamp < endedAt) return indexAt(timestamp, firstStart) + 1
      if (resumedAt === null || secondStart === null || timestamp < resumedAt) return null
      return firstCount + indexAt(timestamp, secondStart) + 1
    },
    window(week: number) {
      const second = secondStart !== null && week > firstCount
      const start = second ? secondStart + (week - firstCount - 1) * JOURNAL_WEEK_MS : firstStart + (week - 1) * JOURNAL_WEEK_MS
      return {
        start,
        end: !second && endedAt !== null ? Math.min(endedAt, start + JOURNAL_WEEK_MS) : start + JOURNAL_WEEK_MS,
        phase: second ? "Capstone 2" : "Capstone 1",
      }
    },
  }
}
