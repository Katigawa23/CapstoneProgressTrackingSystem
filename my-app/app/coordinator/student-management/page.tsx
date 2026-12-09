import { notFound, redirect } from "next/navigation"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { coordinatorProgramHref } from "@/lib/coordinator-program-context"
import { resolveCoordinatorProgram } from "@/lib/server-coordinator-program-context"
import { listProjectConfigurationOptions } from "@/lib/server-project-configuration"
import { listAuthorizedStudents } from "@/lib/server-authorized-students"
import { StudentManagement } from "./student-management"

export default async function StudentManagementPage({ searchParams }: {
  searchParams: Promise<{ programId?: string | string[] }>
}) {
  const user = await readAuthenticatedUser()
  if (user?.role !== "faculty") redirect("/dashboard")
  const { programId } = await searchParams
  const { selected } = await resolveCoordinatorProgram(user.id, programId)
  if (programId !== undefined && !selected) notFound()
  if (programId === undefined && selected) redirect(coordinatorProgramHref("/coordinator/student-management", selected.id))
  const config = await listProjectConfigurationOptions()
  const yearLevels = config.filter(({ category }) => category === "year_level").map(({ label }) => label)
  return <StudentManagement key={`${user.id}:${selected?.id ?? ""}`} userId={user.id} program={selected ?? null} yearLevels={yearLevels}
    initialStudents={selected ? await listAuthorizedStudents(user, selected.id) : []} />
}
