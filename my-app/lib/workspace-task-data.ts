"use client"

import type { BacklogApiItem } from "@/app/(dashboard)/dashboard/types"
import { readClientAuthSession } from "@/lib/auth-client"
import { getSelectedDashboardProjectId } from "@/lib/projects"

export const WORKSPACE_TASKS_CHANGED = "tracksphere:workspace-tasks-changed"
const requests = new Map<string, Promise<BacklogApiItem[]>>()
const revisions = new Map<string, number>()

function currentScope(projectId: string | null) {
  const session = readClientAuthSession()
  return session && projectId ? JSON.stringify([session.user.id, session.sessionId, projectId]) : null
}

export function fetchWorkspaceItems(projectId: string) {
  const scope = currentScope(projectId)
  const key = scope && JSON.stringify([scope, revisions.get(scope) ?? 0])
  const existing = key && requests.get(key)
  if (existing) return existing
  const request = fetch(`/api/backlog-items?projectId=${encodeURIComponent(projectId)}&limit=500`, { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error("Failed to load backlog items")
      return ((await response.json()) as { items: BacklogApiItem[] }).items
    }).finally(() => { if (key) requests.delete(key) })
  if (key) requests.set(key, request)
  return request
}

export async function fetchWorkspaceTaskMutation(input: string, init: RequestInit) {
  const projectId = getSelectedDashboardProjectId()
  const scope = currentScope(projectId)
  const source = window.location.pathname
  const response = await fetch(input, init)
  if (response.ok && scope && scope === currentScope(getSelectedDashboardProjectId())) {
    revisions.set(scope, (revisions.get(scope) ?? 0) + 1)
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
