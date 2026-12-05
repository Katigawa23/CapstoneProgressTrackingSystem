import { readAuthenticatedUser } from "@/lib/server-auth"
import { listAssignedCoordinatorProgramLabels } from "@/lib/server-coordinator-assignments"
import { CoordinatorDashboard } from "./coordinator-dashboard"

export default async function CoordinatorPage() {
  const user = await readAuthenticatedUser(true)
  const assignedPrograms = user ? await listAssignedCoordinatorProgramLabels(user.id) : []

  return <CoordinatorDashboard assignedPrograms={assignedPrograms} />
}
