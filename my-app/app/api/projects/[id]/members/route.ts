import { canAccessProject } from "@/lib/server-project-access"
import { isAssignedCoordinator } from "@/lib/server-coordinator-assignments"
import { canAssignStudentsToProgram } from "@/lib/server-student-program-access"
import { getDb } from "@/lib/server-db"
import { revalidateTag } from "next/cache"
import { NextResponse } from "next/server"

import { requireAuthenticatedUser } from "@/lib/server-auth"
import { rejectSuperAdminMutation } from "@/lib/server-admin-viewer"
import { canCreateProject, isUserRole } from "@/lib/rbac"
import { getMicrosoftProfilePhoto, getMicrosoftProfilePhotos } from "@backend/repositories/users-repository"
import {
  addProjectStudentMember,
  listProjectMembers,
  removeProjectStudentMember,
  StudentAlreadyAssignedError,
  updateProjectMemberAccess,
  updateOwnProjectRole,
} from "@backend/repositories/projects-repository"

function revalidateProjectData() {
  try {
    revalidateTag("projects", "max")
    revalidateTag("backlog-items", "max")
  } catch (error) {
    console.error("Failed to revalidate project member data", error)
  }
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser()
    const { id } = await params
    const projectId = id.trim()

    if (!projectId) {
      return NextResponse.json({ error: "Project id is required" }, { status: 400 })
    }

    if (!(await canAccessProject(projectId, user.id))) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 })
    }

    const members = await listProjectMembers(projectId, user.id, user.role)
    const photos = await getMicrosoftProfilePhotos(members.map((member) => member.userId))

    return NextResponse.json(
      { members: members.map((member) => ({ ...member, profilePhoto: photos.get(member.userId) ?? null })) },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    )
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    const isAuthError = errorMessage === "Unauthorized"

    return NextResponse.json(
      { error: "Failed to load project members" },
      { status: isAuthError ? 401 : 500 }
    )
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser()
    const readOnlyResponse = rejectSuperAdminMutation(user.id)
    if (readOnlyResponse) return readOnlyResponse
    if (user.role === "student") {
      const { id } = await params
      const body = await request.json().catch(() => null)
      if (body?.userId !== user.id || Object.hasOwn(body, "canCreateSprint")) {
        return NextResponse.json({ error: "You can edit only your own project role." }, { status: 403 })
      }
      if (typeof body.projectRole !== "string" || body.projectRole.trim().length > 40) {
        return NextResponse.json({ error: "Enter a project role of up to 40 characters." }, { status: 400 })
      }
      const projectRole = body.projectRole.trim()
      if (!await updateOwnProjectRole(id, user.id, projectRole)) {
        return NextResponse.json({ error: "You cannot edit a role in this project." }, { status: 403 })
      }
      return NextResponse.json({ projectRole })
    }
    if (!isUserRole(user.role) || !canCreateProject(user.role, user.id)) {
      return NextResponse.json(
        { error: "Only the coordinator can manage group members." },
        { status: 403 }
      )
    }
    const { id } = await params
    const projectId = id.trim()
    const body = (await request.json()) as {
      userId?: string
      projectRole?: string
      canCreateSprint?: boolean
    }
    const targetUserId = body.userId?.trim()
    const projectRole =
      typeof body.projectRole === "string" ? body.projectRole.trim() : ""

    if (!projectId || !targetUserId) {
      return NextResponse.json(
        { error: "Project id and member id are required" },
        { status: 400 }
      )
    }

    if (!(await canAccessProject(projectId, user.id))) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 })
    }

    const member = await updateProjectMemberAccess(
      projectId,
      targetUserId,
      {
        projectRole,
        canCreateSprint: body.canCreateSprint === true,
      },
      user.id,
      user.role
    )

    if (!member) {
      return NextResponse.json(
        { error: "You do not have permission to update this member" },
        { status: 403 }
      )
    }

    revalidateProjectData()

    const profilePhoto = await getMicrosoftProfilePhoto(member.userId)
    return NextResponse.json({ member: { ...member, profilePhoto } })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    const isAuthError = errorMessage === "Unauthorized"

    return NextResponse.json(
      { error: "Failed to update project member" },
      { status: isAuthError ? 401 : 500 }
    )
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser()
    const readOnlyResponse = rejectSuperAdminMutation(user.id)
    if (readOnlyResponse) return readOnlyResponse
    if (!isUserRole(user.role) || (!canCreateProject(user.role, user.id) && !(user.role === "faculty" && await isAssignedCoordinator(user.id)))) {
      return NextResponse.json(
        { error: "Only the coordinator can manage group members." },
        { status: 403 }
      )
    }
    const { id } = await params
    const projectId = id.trim()
    const body = (await request.json()) as { userId?: string; transferApproved?: boolean }
    const targetUserId = body.userId?.trim()

    if (!projectId || !targetUserId) {
      return NextResponse.json(
        { error: "Project id and member id are required" },
        { status: 400 }
      )
    }

    if (!(await canAccessProject(projectId, user.id))) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 })
    }

    const project = await getDb().query<{ program: string }>("select program from projects where id=$1", [projectId])
    if (!project.rows[0] || !await canAssignStudentsToProgram(user.id, user.tenantId, project.rows[0].program, [targetUserId])) {
      return NextResponse.json({ error: "Only verified students in your assigned program can be added to this group." }, { status: 403 })
    }

    const member = await addProjectStudentMember(
      projectId,
      targetUserId,
      user.id,
      user.role,
      body.transferApproved === true
    )

    if (!member) {
      return NextResponse.json(
        { error: "You do not have permission to add this member" },
        { status: 403 }
      )
    }

    revalidateProjectData()

    const profilePhoto = await getMicrosoftProfilePhoto(member.userId)
    return NextResponse.json({ member: { ...member, profilePhoto } }, { status: 201 })
  } catch (error) {
    if (error instanceof StudentAlreadyAssignedError) {
      return NextResponse.json({ error: error.message, code: "STUDENT_ALREADY_ASSIGNED" }, { status: 409 })
    }
    const errorMessage = error instanceof Error ? error.message : String(error)
    const isAuthError = errorMessage === "Unauthorized"

    return NextResponse.json(
      { error: "Failed to add project member" },
      { status: isAuthError ? 401 : 500 }
    )
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser()
    const readOnlyResponse = rejectSuperAdminMutation(user.id)
    if (readOnlyResponse) return readOnlyResponse
    if (!isUserRole(user.role) || !canCreateProject(user.role, user.id)) {
      return NextResponse.json(
        { error: "Only the coordinator can manage group members." },
        { status: 403 }
      )
    }
    const { id } = await params
    const projectId = id.trim()
    const { searchParams } = new URL(request.url)
    const targetUserId = searchParams.get("userId")?.trim()

    if (!projectId || !targetUserId) {
      return NextResponse.json(
        { error: "Project id and member id are required" },
        { status: 400 }
      )
    }

    if (!(await canAccessProject(projectId, user.id))) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 })
    }

    const removed = await removeProjectStudentMember(
      projectId,
      targetUserId,
      user.id,
      user.role
    )

    if (!removed) {
      return NextResponse.json(
        { error: "You do not have permission to remove this member" },
        { status: 403 }
      )
    }

    revalidateProjectData()

    return NextResponse.json({ ok: true })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    const isAuthError = errorMessage === "Unauthorized"

    return NextResponse.json(
      { error: "Failed to remove project member" },
      { status: isAuthError ? 401 : 500 }
    )
  }
}
