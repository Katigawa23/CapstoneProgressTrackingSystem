import { NextResponse } from "next/server"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { canAccessProject } from "@/lib/server-project-access"
import { loadRoadmapTasks } from "@/lib/server-roadmap-tasks"

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await readAuthenticatedUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  if (!await canAccessProject(id, user.id)) return NextResponse.json({ error: "Project not found" }, { status: 404 })
  const items = await loadRoadmapTasks(id, user.id)
  return NextResponse.json({ items }, { headers: { "Cache-Control": "private, no-store" } })
}

