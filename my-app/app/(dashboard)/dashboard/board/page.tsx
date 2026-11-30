import { WorkspaceTab } from "@/components/projects/workspace-tabs"
import { getSelectedProjectData } from "../data"
import { DashboardBoardPageShell } from "./page-shell"

export const revalidate = 60
export const dynamic = "force-dynamic"

export default async function DashboardBoardPage({ searchParams }: {
  searchParams: Promise<{ projectId?: string }>
}) {
  const { projectId } = await searchParams
  const { projects, selectedProject, items } = await getSelectedProjectData(typeof projectId === "string" ? projectId : undefined)

  return (
    <WorkspaceTab path="/dashboard/board" projectId={selectedProject?.id ?? null}>
      <DashboardBoardPageShell
        initialProjects={projects}
        initialSelectedProjectId={selectedProject?.id ?? null}
        initialItems={items}
      />
    </WorkspaceTab>
  )
}
