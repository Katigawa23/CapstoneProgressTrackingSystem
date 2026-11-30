"use client"

import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { usePathname } from "next/navigation"
import { getSelectedDashboardProjectId, PROJECT_CHANGE_EVENT, setDashboardProject } from "@/lib/projects"

const workspacePaths = new Set([
  "/dashboard/board", "/coordinator/board", "/dashboard/roadmap", "/dashboard/backlog",
  "/dashboard/journal", "/dashboard/milestones", "/dashboard/archive", "/dashboard/members", "/dashboard/advisers",
])
export const isWorkspaceTab = (path: string) => workspacePaths.has(path)

type Workspace = {
  register: (path: string, projectId: string | null | undefined, content: ReactNode) => void
  navigate: (path: string) => boolean
}

export const WorkspaceTabActive = createContext(true)
export const WorkspaceTabsContext = createContext<Workspace | null>(null)

export function WorkspaceTabsProvider({ projectId, children }: { projectId: string | null; children: ReactNode }) {
  const [scope, setScope] = useState(projectId)
  const [cache, setCache] = useState<{ projectId: string | null; views: Record<string, ReactNode> }>({ projectId, views: {} })
  const locations = useRef<{ scope: string | null; paths: Record<string, string> }>({ scope, paths: {} })
  useLayoutEffect(() => {
    const changeProject = (event: Event) => setScope((event as CustomEvent<string | null>).detail ?? null)
    window.addEventListener(PROJECT_CHANGE_EVENT, changeProject)
    return () => window.removeEventListener(PROJECT_CHANGE_EVENT, changeProject)
  }, [])
  const views = cache.projectId === scope ? cache.views : {}
  const register = useCallback((path: string, source: string | null | undefined, content: ReactNode) => {
    const selected = getSelectedDashboardProjectId() ?? scope
    const explicitProject = new URLSearchParams(window.location.search).get("projectId")
    if (source !== undefined && source !== selected && source !== explicitProject) return
    if (source && source !== selected) setDashboardProject(source)
    const nextScope = source ?? selected
    if (nextScope !== scope) setScope(nextScope)
    setCache((current) => {
      const nextViews = current.projectId === nextScope ? current.views : {}
      return nextViews[path] === content ? current : { projectId: nextScope, views: { ...nextViews, [path]: content } }
    })
  }, [scope])
  const navigate = (path: string) => {
    if (!workspacePaths.has(path)) return false
    if (locations.current.scope !== scope) locations.current = { scope, paths: {} }
    if (window.location.pathname !== path) {
      const outgoing = new URL(window.location.href)
      outgoing.searchParams.delete("taskId")
      locations.current.paths[outgoing.pathname] = outgoing.pathname + outgoing.search
      if (Object.hasOwn(views, path)) window.history.pushState(null, "", locations.current.paths[path] ?? path)
    }
    return Object.hasOwn(views, path)
  }
  return <WorkspaceTabsContext.Provider value={{ register, navigate }}>
    <WorkspaceOutletContext.Provider value={{ scope, views }}>{children}</WorkspaceOutletContext.Provider>
  </WorkspaceTabsContext.Provider>
}

const WorkspaceOutletContext = createContext<{ scope: string | null; views: Record<string, ReactNode> }>({ scope: null, views: {} })

export function WorkspaceTab({ path, projectId, children }: { path: string; projectId?: string | null; children: ReactNode }) {
  const register = useContext(WorkspaceTabsContext)?.register
  const pathname = usePathname()
  const delivered = useRef<{ content: ReactNode; register: typeof register }>(undefined)
  useLayoutEffect(() => {
    if (pathname !== path || (delivered.current?.content === children && delivered.current?.register === register)) return
    delivered.current = { content: children, register }
    register?.(path, projectId, children)
  }, [children, path, pathname, projectId, register])
  return register ? null : children
}

export function WorkspaceTabOutlet({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const { scope, views } = useContext(WorkspaceOutletContext)
  const hasView = Object.hasOwn(views, pathname)
  return <>
    <div className={hasView ? "hidden" : "contents"}>{children}</div>
    {Object.entries(views).map(([path, content]) => (
      <WorkspaceTabActive.Provider key={`${scope ?? ""}:${path}`} value={pathname === path}>
        <div data-workspace-tab={path} hidden={pathname !== path} className={pathname === path ? "flex h-full min-h-0 min-w-0 flex-col overflow-y-auto" : "hidden"}>
          {content}
        </div>
      </WorkspaceTabActive.Provider>
    ))}
  </>
}
