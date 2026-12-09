import { readAuthenticatedUser } from "@/lib/server-auth"
import { coordinatorProgramHref } from "@/lib/coordinator-program-context"
import { resolveCoordinatorProgram } from "@/lib/server-coordinator-program-context"
import { redirect } from "next/navigation"
import { CoordinatorDashboard } from "./coordinator-dashboard"

export default async function CoordinatorPage({ searchParams }: {
  searchParams: Promise<{ programId?: string | string[] }>
}) {
  const user = await readAuthenticatedUser(true)
  if (!user) redirect("/")
  const { programId } = await searchParams
  const { programs, selected } = await resolveCoordinatorProgram(user.id, programId)
  if (programId !== undefined && !selected) redirect("/coordinator")
  if (programId === undefined && selected) redirect(coordinatorProgramHref("/coordinator", selected.id))
  return <CoordinatorDashboard assignedPrograms={programs} userId={user.id} />
}
