"use client"

import { useEffect, useState } from "react"
import type { CapstoneSchedule } from "@/lib/capstone-calendar"
import type { DashboardProject } from "@/lib/projects"
import { fetchWorkspaceItems, subscribeWorkspaceTasks } from "@/lib/workspace-task-data"
import type { BacklogApiItem } from "../types"
import { CoordinatorRoadmapChart } from "./coordinator-roadmap-chart"
import { CoordinatorRoadmapOverview } from "./coordinator-roadmap-overview"

export function RoadmapTaskData({ project, initialItems, schedule, phase }: {
  project: DashboardProject
  initialItems: BacklogApiItem[]
  schedule: CapstoneSchedule | null
  phase: "capstone1" | "capstone2"
}) {
  const [items, setItems] = useState(initialItems)
  useEffect(() => setItems(initialItems), [initialItems])
  useEffect(() => {
    let cancelled = false
    let latest = 0
    const unsubscribe = subscribeWorkspaceTasks(project.id, async () => {
      const request = ++latest
      try {
        const next = await fetchWorkspaceItems(project.id)
        if (!cancelled && request === latest) setItems(next)
      } catch (error) {
        if (!cancelled) console.error("Could not refresh roadmap tasks", error)
      }
    })
    return () => { cancelled = true; unsubscribe() }
  }, [project.id])

  const visible = schedule ? items.filter((item) => {
    const capstone2 = Date.parse(item.createdAt ?? "") >= Date.parse(schedule.endedAt)
    return phase === "capstone2" ? capstone2 : !capstone2
  }) : items

  return <>
    <CoordinatorRoadmapChart groupCreatedAt={project.createdAt}
      phaseStart={phase === "capstone2" ? schedule?.resumedAt ?? undefined : undefined} items={visible} />
    <CoordinatorRoadmapOverview project={project} items={visible} />
  </>
}
