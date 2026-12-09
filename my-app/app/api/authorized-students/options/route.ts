import { NextResponse } from "next/server"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { listAssignedCoordinatorPrograms } from "@/lib/server-coordinator-assignments"
import { listGroupStudentOptions } from "@/lib/server-student-program-access"

export async function GET(request: Request) {
  const user = await readAuthenticatedUser()
  const { searchParams } = new URL(request.url)
  const programId = searchParams.get("programId")
  if (user?.role !== "faculty" || !programId ||
    !(await listAssignedCoordinatorPrograms(user.id)).some(({ id }) => id === programId)) {
    return NextResponse.json({ error: "Select one of your assigned programs." }, { status: 403 })
  }

  const users = await listGroupStudentOptions(user.id, user.tenantId, programId, (searchParams.get("q") ?? "").trim().slice(0, 254))
  return NextResponse.json({ users }, { headers: { "Cache-Control": "private, no-store" } })
}
