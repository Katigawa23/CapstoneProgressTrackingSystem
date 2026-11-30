import { getBacklogCompletionLock } from "@backend/repositories/tasks-repository"
import { isAssignedCoordinator } from "@/lib/server-coordinator-assignments"
import { getDb } from "@/lib/server-db"
import { listProjects } from "@/lib/server-project-repository"

export async function canAccessProject(projectId: string, userId: string) {
  const projects = await listProjects(userId)
  return projects.some((project) => project.id === projectId)
}

export async function canAccessTask(taskId: string, userId: string) {
  const task = await getBacklogCompletionLock(taskId)
  return task?.projectId ? canAccessProject(task.projectId, userId) : false
}

export async function canSendJournalFeedback(projectId: string, user: { id: string; name: string; role: string }) {
  if (user.role !== "faculty" || user.id === "tester-coordinator" || await isAssignedCoordinator(user.id)) return false

  const result = await getDb().query(`
    select 1 from projects p where p.id = $1 and (
      exists (select 1 from groups g where g.project_id = p.id and g.adviser_user_id = $2)
      or ($3 = any(p.project_adviser) and not exists (
        select 1 from groups g where g.project_id = p.id and g.adviser_user_id is not null
      ))
    )`, [projectId, user.id, user.name])
  return Boolean(result.rowCount)
}
