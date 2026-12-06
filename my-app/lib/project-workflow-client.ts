"use client"

import { createContext, useEffect, useState } from "react"
import { loadClientData, readClientData } from "@/lib/client-data-cache"
import {
  readProjectBoardColumns,
  readProjectTaskTransitions,
  type ProjectBoardColumn,
  type TaskTransition,
} from "@/lib/task-status-transitions"

type ProjectWorkflow = { transitions: TaskTransition[]; boardColumns: ProjectBoardColumn[]; requiresChapter: boolean }
export const ProjectWorkflowContext = createContext<ProjectWorkflow | undefined>(undefined)
export const projectWorkflowUpdated = "tracksphere:project-workflow-updated"
const workflowResource = (id: string) => `project-workflow:${id}`

function requestWorkflow(id: string, force: boolean) {
  return loadClientData(workflowResource(id), () =>
    fetch(`/api/projects/${encodeURIComponent(id)}/workflow`, { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error("Could not load project workflow")
      const data = await response.json()
      const boardColumns = readProjectBoardColumns(data.workflow?.boardColumns)
      const transitions = boardColumns && readProjectTaskTransitions(data.workflow?.transitions, boardColumns)
      if (!transitions || !boardColumns) throw new Error("Invalid project workflow")
      return { transitions, boardColumns, requiresChapter: data.workflow.requiresChapter !== false }
    }), 60_000, force)
}

export function useProjectWorkflow(projectId: string | null) {
  const [loaded, setLoaded] = useState<{ projectId: string; workflow?: ProjectWorkflow; failed?: boolean }>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!projectId) return
    const id = projectId
    let disposed = false
    async function load(force = false) {
      try {
        const workflow = await requestWorkflow(id, force)
        if (!disposed) setLoaded({ projectId: id, workflow })
      } catch {
        if (!disposed) {
          setLoaded((current) => current?.projectId === id && current.workflow ? current : { projectId: id, failed: true })
        }
      }
    }
    const onFocus = () => { void load() }
    const onUpdate = () => { void load(true) }
    void load(attempt > 0)
    window.addEventListener("focus", onFocus)
    window.addEventListener(projectWorkflowUpdated, onUpdate)
    return () => {
      disposed = true
      window.removeEventListener("focus", onFocus)
      window.removeEventListener(projectWorkflowUpdated, onUpdate)
    }
  }, [projectId, attempt])

  const cached = projectId ? readClientData<ProjectWorkflow>(workflowResource(projectId)) : undefined
  const current = loaded?.projectId === projectId ? loaded : cached ? { workflow: cached, failed: false } : undefined
  return {
    workflow: current?.workflow,
    isLoading: Boolean(projectId && !current),
    failed: current?.failed === true,
    retry: () => {
      setLoaded(undefined)
      setAttempt((value) => value + 1)
    },
  }
}
