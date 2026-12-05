import { listBacklogItemsWithStats } from "@backend/repositories/tasks-repository"
import { getPreferredStorageMode } from "@backend/config/storage-mode"
import { getDb } from "@/lib/server-db"
import { ensureWeeklyJournalSchema } from "@/lib/server-weekly-journal-repository"
import { getProjectWorkflow } from "@/lib/server-project-workflow"
import { normalizeRoadmapDate, type RoadmapTask } from "@/lib/roadmap-progress"

// The caller verifies the project belongs to the authenticated user's workspace.
export async function loadRoadmapTasks(projectId: string, userId: string): Promise<RoadmapTask[]> {
  const tasks: RoadmapTask[] = []
  let offset = 0
  while (true) {
    const page = await listBacklogItemsWithStats(projectId, userId, { limit: 500, offset })
    tasks.push(...page.filter((task) => !task.parentId).map((task) => ({
      ...task,
      dueDate: normalizeRoadmapDate(task.dueDate),
      startDate: normalizeRoadmapDate(task.startDate),
    })))
    if (page.length < 500) break
    offset += page.length
  }
  if (!tasks.length || getPreferredStorageMode() === "file") return tasks

  try {
    await ensureWeeklyJournalSchema()
    const { rows } = await getDb().query<{ id: string; assigneeName: string | null; completedAt: Date | null }>(`
      select b.id, u.name as "assigneeName", max(e.occurred_at) as "completedAt"
      from backlog b
      left join users u on u.microsoft_user_id=b.assignee_id
      left join task_activity_events e on e.project_id=b.project_id and e.backlog_item_id=b.id
        and e.event_type='status' and e.new_value='completed'
      where b.project_id=$1 and b.id=any($2::uuid[])
      group by b.id,u.name
    `, [projectId, tasks.map(({ id }) => id)])
    const details = new Map(rows.map(({ id, assigneeName, completedAt }) => [
      id, { assigneeName, completedAt: completedAt?.toISOString() ?? null },
    ]))
    const workflow = tasks.some(({ status }) => status.startsWith("custom-"))
      ? await getProjectWorkflow(projectId).catch(() => null)
      : null
    const labels = new Map(workflow?.boardColumns.map(({ id, label }) => [String(id), label]))
    return tasks.map((task) => ({ ...task, ...details.get(task.id), statusLabel: labels.get(task.status) }))
  } catch (error) {
    console.error("Could not load Roadmap task details", error)
    return tasks
  }
}

