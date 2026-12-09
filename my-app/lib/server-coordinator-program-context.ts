import { cookies } from "next/headers"
import { coordinatorProgramCookie } from "@/lib/coordinator-program-context"
import { listAssignedCoordinatorPrograms } from "@/lib/server-coordinator-assignments"

export async function resolveCoordinatorProgram(userId: string, requested: string | string[] | undefined) {
  const programs = await listAssignedCoordinatorPrograms(userId)
  const preferred = (await cookies()).get(coordinatorProgramCookie(userId))?.value
  const selected = requested !== undefined
    ? programs.find(({ id }) => id === requested)
    : programs.find(({ id }) => id === preferred) ?? programs[0]
  return { programs, selected }
}
