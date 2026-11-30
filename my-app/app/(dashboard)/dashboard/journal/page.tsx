import { WorkspaceTab } from "@/components/projects/workspace-tabs"
import { cookies } from "next/headers"

import { getUserScopedProjectCookieKey, PROJECT_COOKIE_KEY } from "@/lib/projects"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { canSendJournalFeedback } from "@/lib/server-project-access"
import { isCapstoneProject } from "@/lib/capstone-calendar"
import { listCapstoneSchedules } from "@/lib/server-capstone-phases"
import { getDashboardProjectsData } from "../data"

import { WeeklyJournalView } from "./weekly-journal-view"

export default async function JournalPage({ searchParams }: { searchParams: Promise<{ projectId?: string; week?: string }> }) {
  const params = await searchParams
  const user = await readAuthenticatedUser()

  if (!user?.id) return null

  const [projects, cookieStore] = await Promise.all([getDashboardProjectsData(), cookies()])
  const selectedProjectId = cookieStore.get(
    getUserScopedProjectCookieKey(PROJECT_COOKIE_KEY, user.id)
  )?.value
  const selectedProject =
    projects.find((project) => project.id === (params.projectId ?? selectedProjectId)) ?? projects[0] ?? null

  if (!selectedProject) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Select a project or group to view its weekly journal.
      </div>
    )
  }

  const isCapstone = isCapstoneProject(selectedProject.projectType)
  const schedule = isCapstone ? (await listCapstoneSchedules([selectedProject.id])).get(selectedProject.id) ?? null : null
  return (
    <WorkspaceTab path="/dashboard/journal" projectId={selectedProject?.id ?? null}>
      <WeeklyJournalView
        key={selectedProject.id}
        groupCreatedAt={selectedProject.createdAt}
        projectName={selectedProject.name}
        researchApproach={selectedProject.researchApproach}
        initialNow={new Date().toISOString()}
        canApprove={user.id === "tester-coordinator"}
        isPrivacyRestricted={user.id === "tester-admin"}
        projectId={selectedProject.id}
        initialWeek={Number(params.week) || undefined}
        canSendFeedback={await canSendJournalFeedback(selectedProject.id, user)}
        isCapstone={isCapstone}
        initialSchedule={schedule}
        members={selectedProject.members ?? []}
        advisers={selectedProject.advisers ?? []}
      />
    </WorkspaceTab>
  )
}
