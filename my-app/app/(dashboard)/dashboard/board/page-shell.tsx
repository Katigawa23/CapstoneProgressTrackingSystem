"use client"

import dynamic from "next/dynamic"

import type { DashboardProject } from "@/lib/projects"
import type { BacklogApiItem } from "../types"

const DashboardBoardPageClient = dynamic(
  () => import("./page-client").then((module) => module.DashboardBoardPageClient),
  { ssr: false }
)

export function DashboardBoardPageShell({
  initialProjects,
  initialSelectedProjectId,
  initialItems,
  breadcrumbSectionLabel,
  onProjectBoardSelectPath,
}: {
  initialProjects: DashboardProject[]
  initialSelectedProjectId: string | null
  initialItems: BacklogApiItem[]
  breadcrumbSectionLabel?: string | null
  onProjectBoardSelectPath?: string
}) {
  return (
    <DashboardBoardPageClient
      initialProjects={initialProjects}
      initialSelectedProjectId={initialSelectedProjectId}
      initialItems={initialItems}
      breadcrumbSectionLabel={breadcrumbSectionLabel}
      onProjectBoardSelectPath={onProjectBoardSelectPath}
    />
  )
}
