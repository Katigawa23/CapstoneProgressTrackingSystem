const manilaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
})

type CalendarValue = string | Date | null | undefined

function key(year: number, month: number, day: number) {
  return [String(year).padStart(4, "0"), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-")
}

export function taskCalendarDate(value: CalendarValue): string | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? key(value.getFullYear(), value.getMonth() + 1, value.getDate()) : null
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value ?? "")
  if (!match) return null
  if (value && value.length > 10 && !Number.isFinite(Date.parse(value))) return null
  const [, year, month, day] = match.map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day
    ? key(year, month, day) : null
}

export function taskDueDateBounds(startDate: CalendarValue, now = new Date()) {
  const start = taskCalendarDate(startDate) ?? manilaDate.format(now)
  const [year, month, day] = start.split("-").map(Number)
  const targetYear = month === 12 ? year + 1 : year
  const targetMonth = month === 12 ? 1 : month + 1
  const lastDay = new Date(0)
  lastDay.setUTCFullYear(targetYear, targetMonth, 0)
  return { start, end: key(targetYear, targetMonth, Math.min(day, lastDay.getUTCDate())) }
}

export function isTaskDueDateAllowed(startDate: CalendarValue, dueDate: CalendarValue) {
  const due = taskCalendarDate(dueDate)
  const { start, end } = taskDueDateBounds(startDate)
  return Boolean(due && due >= start && due <= end)
}

export function taskDueDateCalendar(startDate: CalendarValue, dueDate: CalendarValue) {
  const { start, end } = taskDueDateBounds(startDate)
  const selected = taskCalendarDate(dueDate)
  const localDate = (value: string) => new Date(value + "T00:00:00")
  return {
    startMonth: localDate(start),
    endMonth: localDate(end),
    defaultMonth: localDate(selected && selected >= start && selected <= end ? selected : start),
    disabled: [{ before: localDate(start) }, { after: localDate(end) }],
  }
}

