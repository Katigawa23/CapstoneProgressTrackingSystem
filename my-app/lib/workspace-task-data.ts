"use client"

import type { BacklogApiItem } from "@/app/(dashboard)/dashboard/types"
import { readClientAuthSession } from "@/lib/auth-client"
import { getSelectedDashboardProjectId } from "@/lib/projects"
import { invalidateClientData, loadClientData } from "@/lib/client-data-cache"

export const WORKSPACE_TASKS_CHANGED = "tracksphere:workspace-tasks-changed"
const workspaceResource = (projectId: string) => `workspace-tasks:${projectId}`

function currentScope(projectId: string | null) {
  const session = readClientAuthSession()
  return session && projectId ? JSON.stringify([session.user.id, session.sessionId, projectId]) : null
}

export function fetchWorkspaceItems(projectId: string) {
  return loadClientData(workspaceResource(projectId), () =>
    fetch(`/api/backlog-items?projectId=${encodeURIComponent(projectId)}&limit=500`, { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error("Failed to load backlog items")
      return ((await response.json()) as { items: BacklogApiItem[] }).items
    }), 1500)
}

export async function fetchWorkspaceTaskMutation(input: string, init: RequestInit) {
  const projectId = getSelectedDashboardProjectId()
  const scope = currentScope(projectId)
  const source = window.location.pathname
  const response = await fetch(input, init)
  if (response.ok && projectId && scope && scope === currentScope(projectId)) {
    invalidateClientData(workspaceResource(projectId))
    window.dispatchEvent(new CustomEvent(WORKSPACE_TASKS_CHANGED, { detail: { projectId, source } }))
  }
  return response
}

export function subscribeWorkspaceTasks(projectId: string | null, listener: () => void, excludePaths: string[] = []) {
  if (!projectId) return () => {}
  const handle = (event: Event) => {
    const { detail } = event as CustomEvent<{ projectId: string; source: string }>
    if (detail?.projectId === projectId && !excludePaths.includes(detail.source)) listener()
  }
  window.addEventListener(WORKSPACE_TASKS_CHANGED, handle)
  return () => window.removeEventListener(WORKSPACE_TASKS_CHANGED, handle)
}
