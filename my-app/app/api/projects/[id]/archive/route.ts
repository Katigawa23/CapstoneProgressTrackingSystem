import { revalidateTag } from "next/cache"
import { NextResponse } from "next/server"

import { requireAuthenticatedUser } from "@/lib/server-auth"
import { archiveProject } from "@backend/repositories/projects-repository"
import { listCoordinatorArchivePrograms } from "@/lib/server-coordinator-assignments"
import { ensureNotificationSchema } from "@/lib/server-notification-repository"

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuthenticatedUser()
    const programs = await listCoordinatorArchivePrograms(user)
    if (!programs.length) {
      return NextResponse.json({ error: "Coordinator access is required." }, { status: 403 })
    }

    const { id } = await context.params
    const body = request.headers.get("content-type")?.includes("application/json")
      ? await request.json().catch(() => null) : {}
    if (!body || (body.action !== undefined && body.action !== "fail")) {
      return NextResponse.json({ error: "Invalid archive action." }, { status: 400 })
    }
    const remarks = typeof body.remarks === "string" ? body.remarks.trim() : ""
    if (body.action === "fail" && (!remarks || remarks.length > 1000)) {
      return NextResponse.json({ error: "Enter failure remarks of up to 1,000 characters." }, { status: 400 })
    }
    if (body.action === "fail") await ensureNotificationSchema()
    const project = await archiveProject(id, user.id, programs, body.action === "fail" ? remarks : null)
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 })

    revalidateTag("projects", "max")
    return NextResponse.json({ project })
  } catch (error) {
    console.error("Failed to archive project", error)
    return NextResponse.json({ error: "Failed to archive project" }, { status: 500 })
  }
}
