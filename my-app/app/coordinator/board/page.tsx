import { WorkspaceTab } from "@/components/projects/workspace-tabs"
import { getSelectedProjectData } from "@/app/(dashboard)/dashboard/data"
import { DashboardBoardPageShell } from "@/app/(dashboard)/dashboard/board/page-shell"

export const revalidate = 60
export const dynamic = "force-dynamic"

export default async function CoordinatorBoardPage({ searchParams }: { searchParams: Promise<{ projectId?: string }> }) {
  const { projectId } = await searchParams
  const { projects, selectedProject, items } = await getSelectedProjectData(projectId)

  return (
    <WorkspaceTab path="/coordinator/board" projectId={selectedProject?.id ?? null}>
      <DashboardBoardPageShell
        initialProjects={projects}
        initialSelectedProjectId={selectedProject?.id ?? null}
        initialItems={items}
        breadcrumbSectionLabel="Coordinator"
        onProjectBoardSelectPath="/coordinator/board"
      />
    </WorkspaceTab>
  )
}
