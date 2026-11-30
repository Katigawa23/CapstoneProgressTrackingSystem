import { getPreferredStorageMode } from "@backend/config/storage-mode"
import { getDb } from "@/lib/server-db"
import { ensureProjectsSchema } from "@/lib/server-project-repository"
import {
  legacyTaskTransitions,
  defaultProjectBoardColumns,
  readProjectBoardColumns,
  readProjectTaskTransitions,
} from "@/lib/task-status-transitions"

export function canPersistProjectWorkflow() {
  return getPreferredStorageMode() === "database"
}

export async function getProjectWorkflow(projectId: string) {
  if (!canPersistProjectWorkflow()) {
    return { revision: 0, transitions: legacyTaskTransitions, boardColumns: defaultProjectBoardColumns, requiresChapter: true }
  }

  await ensureProjectsSchema()
  const { rows: [project] } = await getDb().query<{
    workflow_transitions: unknown
    workflow_board_columns: unknown
    workflow_requires_chapter: boolean
    workflow_revision: number
  }>("select workflow_transitions, workflow_board_columns, workflow_requires_chapter, workflow_revision from projects where id::text = $1", [projectId])

  const boardColumns = project?.workflow_board_columns == null
    ? defaultProjectBoardColumns : readProjectBoardColumns(project.workflow_board_columns)
  if (!boardColumns) throw new Error("Invalid stored project board columns")
  const transitions = project?.workflow_transitions == null
    ? legacyTaskTransitions : readProjectTaskTransitions(project.workflow_transitions, boardColumns)
  if (!transitions) throw new Error("Invalid stored project workflow")
  return { revision: project?.workflow_revision ?? 0, transitions, boardColumns, requiresChapter: project?.workflow_requires_chapter ?? true }
}
