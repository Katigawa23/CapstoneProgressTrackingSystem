import { NextResponse } from "next/server"
import { readAdminProjectFilters } from "@/lib/admin-project-filters"
import { listAdminProjectPrograms, listFilteredAdminProjectIds } from "@/lib/server-admin-project-filters"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { isSuperAdminViewer } from "@/lib/server-admin-viewer"

export async function GET(request: Request) {
  const user = await readAuthenticatedUser()
  if (!isSuperAdminViewer(user?.id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const params = new URL(request.url).searchParams
  const { programId, type } = readAdminProjectFilters(params, await listAdminProjectPrograms())
  return NextResponse.json(await listFilteredAdminProjectIds(programId, type), {
    headers: { "Cache-Control": "private, no-store" },
  })
}
