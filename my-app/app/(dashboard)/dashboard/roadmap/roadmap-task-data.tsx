"use client"

import { Fragment, useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import type { CapstoneSchedule } from "@/lib/capstone-calendar"
import type { DashboardProject } from "@/lib/projects"
import { subscribeWorkspaceTasks } from "@/lib/workspace-task-data"
import type { RoadmapTask } from "@/lib/roadmap-progress"
import { CoordinatorRoadmapChart } from "./coordinator-roadmap-chart"
import { CoordinatorRoadmapOverview } from "./coordinator-roadmap-overview"

export function RoadmapTaskData({ project, initialItems, schedule, phase, boardPath }: {
  project: DashboardProject
  initialItems: RoadmapTask[]
  schedule: CapstoneSchedule | null
  phase: "capstone1" | "capstone2"
  boardPath: string
}) {
  const pathname = usePathname()
  const visited = useRef(false)
  const [items, setItems] = useState(initialItems)
  useEffect(() => setItems(initialItems), [initialItems])
  useEffect(() => {
    if (pathname !== "/dashboard/roadmap") return
    let cancelled = false
    let inFlight: AbortController | null = null
    let queued = false
    async function refresh() {
      if (cancelled || document.visibilityState !== "visible") return
      if (inFlight) { queued = true; return }
      const request = new AbortController()
      inFlight = request
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(project.id)}/roadmap`, { signal: request.signal, cache: "no-store" })
        if (!response.ok) throw new Error("Could not refresh Roadmap tasks")
        const { items: next } = await response.json() as { items: RoadmapTask[] }
        if (!cancelled) setItems(next)
      } catch (error) {
        if (!request.signal.aborted) console.error("Could not refresh roadmap tasks", error)
      } finally {
        inFlight = null
        if (queued) { queued = false; void refresh() }
      }
    }
    const unsubscribe = subscribeWorkspaceTasks(project.id, refresh)
    if (visited.current) void refresh()
    visited.current = true
    const interval = window.setInterval(refresh, 15000)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      cancelled = true
      unsubscribe()
      inFlight?.abort()
      window.clearInterval(interval)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [pathname, project.id])

  const visible = schedule ? items.filter((item) => {
    const capstone2 = Date.parse(item.createdAt ?? "") >= Date.parse(schedule.endedAt)
    return phase === "capstone2" ? capstone2 : !capstone2
  }) : items

  return <Fragment key={phase}>
    <CoordinatorRoadmapChart project={project} boardPath={boardPath}
      phaseStart={phase === "capstone2" ? schedule?.resumedAt ?? undefined : undefined} items={visible} />
    <CoordinatorRoadmapOverview project={project} items={visible} boardPath={boardPath} />
  </Fragment>
}
