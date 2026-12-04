import { WorkspaceTab } from "@/components/projects/workspace-tabs"
import { Map } from "lucide-react"
import Link from "next/link"

import { capstonePhase, capstonePhaseLabels, isCapstoneProject } from "@/lib/capstone-calendar"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { listCapstoneSchedules } from "@/lib/server-capstone-phases"
import { loadRoadmapTasks } from "@/lib/server-roadmap-tasks"
import { isAssignedCoordinator } from "@/lib/server-coordinator-assignments"
import { getSelectedProjectData } from "../data"

import { RoadmapTaskData } from "./roadmap-task-data"

export default async function RoadmapPage({ searchParams }: {
  searchParams: Promise<{ projectId?: string; phase?: string }>
}) {
  const user = await readAuthenticatedUser()

  if (!user?.id) {
    return null
  }

  const params = await searchParams
  const { selectedProject } = await getSelectedProjectData(params.projectId, { includeItems: false })

  if (!selectedProject) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Select a project or group to view its roadmap.
      </div>
    )
  }

  const isCapstone = isCapstoneProject(selectedProject.projectType)
  const schedule = isCapstone
    ? (await listCapstoneSchedules([selectedProject.id])).get(selectedProject.id) ?? null
    : null
  const currentPhase = capstonePhase(schedule)
  const phase = params.phase === "capstone1" || params.phase === "capstone2"
    ? params.phase
    : currentPhase === "capstone2" ? "capstone2" : "capstone1"
  const isUpcoming = isCapstone && phase === "capstone2" && !schedule?.resumedAt
  const [items, coordinator] = await Promise.all([
    isUpcoming ? [] : loadRoadmapTasks(selectedProject.id, user.id),
    !isUpcoming && (user.id === "tester-coordinator" || (user.role === "faculty" && isAssignedCoordinator(user.id))),
  ])
  return (
    <WorkspaceTab path="/dashboard/roadmap" projectId={selectedProject?.id ?? null}>
      <div className="h-full overflow-y-auto pb-8 pr-1">
        <div className="mx-auto w-full max-w-[1440px] space-y-5">
          <header className="flex items-center gap-3 border-b border-border pb-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[color:rgba(var(--brand-primary-rgb),0.12)] text-[var(--brand-primary-fixed)] dark:text-cyan-300">
              <Map className="size-5" aria-hidden="true" />
            </span>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
              Roadmap
            </h1>
          </header>

          {isCapstone && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <nav aria-label="Capstone phase" className="inline-flex gap-1 rounded-xl border border-border bg-card p-1">
                {(["capstone1", "capstone2"] as const).map((option) => (
                  <Link
                    key={option}
                    href={{ pathname: "/dashboard/roadmap", query: { projectId: selectedProject.id, phase: option } }}
                    aria-current={phase === option ? "page" : undefined}
                    className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${phase === option ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                  >
                    {capstonePhaseLabels[option]}
                  </Link>
                ))}
              </nav>
              <span className="text-sm text-muted-foreground">Group status · {capstonePhaseLabels[currentPhase]}</span>
            </div>
          )}

          {isUpcoming ? (
            <p className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
              Capstone 2 progress will appear here once the coordinator starts that phase.
            </p>
          ) : (
            <RoadmapTaskData key={selectedProject.id} project={selectedProject} initialItems={items}
              schedule={schedule} phase={phase} boardPath={coordinator ? "/coordinator/board" : "/dashboard/board"} />
          )}
        </div>
      </div>
    </WorkspaceTab>
  )
}
