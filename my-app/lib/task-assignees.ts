export function taskAssigneeIds(task: { assigneeIds?: string[]; assigneeId?: string | null }): string[] {
  return task.assigneeIds ?? (task.assigneeId ? [task.assigneeId] : [])
}

export function parseTaskAssigneeIds(body: { assigneeIds?: unknown; assigneeId?: unknown }) {
  const input = "assigneeIds" in body ? body.assigneeIds : body.assigneeId == null ? [] : [body.assigneeId]
  if (!Array.isArray(input) || !input.every((id) => typeof id === "string" && id.trim())) return null
  return [...new Set(input.map((id: string) => id.trim()))]
}
