"use client"

import { createContext, useEffect, useState } from "react"
import { readClientAuthSession } from "@/lib/auth-client"
import {
  readProjectBoardColumns,
  readProjectTaskTransitions,
  type ProjectBoardColumn,
  type TaskTransition,
} from "@/lib/task-status-transitions"

type ProjectWorkflow = { transitions: TaskTransition[]; boardColumns: ProjectBoardColumn[]; requiresChapter: boolean }
export const ProjectWorkflowContext = createContext<ProjectWorkflow | undefined>(undefined)
export const projectWorkflowUpdated = "tracksphere:project-workflow-updated"
const workflows = new Map<string, { workflow: ProjectWorkflow; savedAt: number }>()
const pending = new Map<string, Promise<ProjectWorkflow>>()

function requestWorkflow(id: string, key: string | null) {
  const request = key && pending.get(key)
  if (request) return request
  const next = fetch(`/api/projects/${encodeURIComponent(id)}/workflow`, { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error("Could not load project workflow")
      const data = await response.json()
      const boardColumns = readProjectBoardColumns(data.workflow?.boardColumns)
      const transitions = boardColumns && readProjectTaskTransitions(data.workflow?.transitions, boardColumns)
      if (!transitions || !boardColumns) throw new Error("Invalid project workflow")
      const workflow = { transitions, boardColumns, requiresChapter: data.workflow.requiresChapter !== false }
      if (key) workflows.set(key, { workflow, savedAt: Date.now() })
      return workflow
    }).finally(() => { if (key) pending.delete(key) })
  if (key) pending.set(key, next)
  return next
}

export function useProjectWorkflow(projectId: string | null) {
  const [loaded, setLoaded] = useState<{ projectId: string; workflow?: ProjectWorkflow; failed?: boolean }>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!projectId) return
    const id = projectId
    const session = readClientAuthSession()
    const key = session ? JSON.stringify([session.user.id, session.sessionId, id]) : null
    let disposed = false
    async function load(force = false) {
      const cached = key ? workflows.get(key) : undefined
      if (cached) {
        setLoaded({ projectId: id, workflow: cached.workflow })
        if (!force && Date.now() - cached.savedAt < 60_000) return
      }
      try {
        const workflow = await requestWorkflow(id, key)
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

  const current = loaded?.projectId === projectId ? loaded : undefined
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
