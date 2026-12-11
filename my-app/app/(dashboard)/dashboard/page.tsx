import { getDashboardHomeData } from "./data"
import { DashboardPageClient } from "./page-client"
import { redirect } from "next/navigation"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { isAssignedCoordinator } from "@/lib/server-coordinator-assignments"
import { isSuperAdminViewer } from "@/lib/server-admin-viewer"
import { listAdminProjectPrograms, listFilteredAdminProjectIds } from "@/lib/server-admin-project-filters"
import { readAdminProjectFilters } from "@/lib/admin-project-filters"
import { listProjects } from "@/lib/server-project-repository"

export const revalidate = 60
export const dynamic = "force-dynamic"

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await readAuthenticatedUser()
  if (user?.id && (user.id === "tester-coordinator" || await isAssignedCoordinator(user.id))) {
    redirect("/coordinator")
  }
  const admin = user && isSuperAdminViewer(user.id) ? user : null
  const [{ projects, activities }, programs, query] = await Promise.all([
    admin ? listProjects(admin.id).then((projects) => ({ projects, activities: [] })) : getDashboardHomeData(),
    admin ? listAdminProjectPrograms() : null,
    searchParams,
  ])
  const params = new URLSearchParams()
  for (const key of ["program", "type"]) {
    if (typeof query[key] === "string") params.set(key, query[key])
  }
  const filters = programs ? readAdminProjectFilters(params, programs) : null
  const adminFilters = programs && filters ? {
    programs, ...filters, ids: await listFilteredAdminProjectIds(filters.programId, filters.type),
  } : undefined

  return (
    <DashboardPageClient
      initialProjects={projects}
      initialActivities={activities}
      adminFilters={adminFilters}
    />
  )
}
