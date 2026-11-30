import { NextResponse } from "next/server"

import { readAuthenticatedUser } from "@/lib/server-auth"
import { listProjects } from "@/lib/server-project-repository"
import { getProjectWorkflow } from "@/lib/server-project-workflow"

type RouteContext = { params: Promise<{ id: string }> }

const noStore = { headers: { "Cache-Control": "no-store" } }

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await readAuthenticatedUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const project = (await listProjects(user.id)).find((candidate) => candidate.id === id)
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 })

  return NextResponse.json({
    workflow: await getProjectWorkflow(project.id),
  }, noStore)
}
