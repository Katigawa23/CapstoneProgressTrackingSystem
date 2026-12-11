import { createNotification } from "@/lib/server-notification-repository"
import { parseTaskAssigneeIds, taskAssigneeIds } from "@/lib/task-assignees"
import { isAssignedCoordinator } from "@/lib/server-coordinator-assignments"
import { getProjectWorkflow } from "@/lib/server-project-workflow"
import { canAccessTask } from "@/lib/server-project-access"
import { revalidateTag } from "next/cache"
import { NextResponse } from "next/server"

import { requireAuthenticatedUser } from "@/lib/server-auth"
import { rejectCompletedTaskMutation } from "@/lib/server-completed-task"
import { rejectSuperAdminMutation } from "@/lib/server-admin-viewer"
import {
  stripEmoji,
  TASK_SPRINT_NAME_MAX_LENGTH,
  validateDisplayName,
} from "@/lib/text-validation"
import {
  BacklogDateRangeError,
  BacklogItemNameConflictError,
  createBacklogItem,
  isBacklogItemAssignedToAdviser,
  updateBacklogItem,
} from "@backend/repositories/tasks-repository"

const allowedStatuses = new Set([
  "todo",
  "inprogress",
  "inreview",
  "revision",
  "completed",
])

function normalizeOptionalDate(value: unknown) {
  if (typeof value !== "string") {
    return null
  }

  const trimmedValue = value.trim()
  return trimmedValue.length > 0 ? trimmedValue : null
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser()
    const readOnlyResponse = rejectSuperAdminMutation(user.id)
    if (readOnlyResponse) return readOnlyResponse
    const { id: parentId } = await params
    if (!(await canAccessTask(parentId, user.id))) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 })
    }
    if (user.role !== "faculty" || user.id === "tester-coordinator" ||
        await isAssignedCoordinator(user.id) ||
        !(await isBacklogItemAssignedToAdviser(parentId, user.id, user.name))) {
      return NextResponse.json({ error: "Only the assigned adviser can create subtasks." }, { status: 403 })
    }
    const completionResponse = await rejectCompletedTaskMutation(parentId)
    if (completionResponse) return completionResponse
    const body = (await request.json()) as {
      projectId?: string
      title?: string
      description?: string
      startDate?: string | null
      dueDate?: string | null
      status?: string
      assigneeIds?: unknown
      assigneeId?: string | null
    }
    const assigneeIds = parseTaskAssigneeIds(body)
    if (!assigneeIds) return NextResponse.json({ error: "Select valid task assignees." }, { status: 400 })

    const rawTitle = body.title?.trim()
    const title = rawTitle ? stripEmoji(rawTitle).trim() : rawTitle
    const projectId = body.projectId?.trim()
    const normalizedParentId = parentId.trim()
    const status =
      typeof body.status === "string" && allowedStatuses.has(body.status)
        ? body.status
        : "todo"

    if (!title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 })
    }

    const titleValidationError = validateDisplayName(title, "Subtask name", {
      maxLength: TASK_SPRINT_NAME_MAX_LENGTH,
    })

    if (titleValidationError) {
      return NextResponse.json({ error: titleValidationError }, { status: 400 })
    }

    if (!projectId) {
      return NextResponse.json({ error: "projectId is required" }, { status: 400 })
    }

    if (status !== "todo" && (await getProjectWorkflow(projectId)).revision > 0) {
      return NextResponse.json({ error: "New items in this workflow must start in To-do." }, { status: 400 })
    }

    const createdItem = await createBacklogItem(
      {
        projectId,
        parentId: normalizedParentId,
        title,
        description: body.description?.trim() ?? "",
        startDate: normalizeOptionalDate(body.startDate),
        dueDate: normalizeOptionalDate(body.dueDate),
        status,
        checked: false,
        assigneeId: assigneeIds[0] ?? null, assigneeIds,
        createdByName: user.name,
      },
      user.id
    )

    if (!createdItem) {
      return NextResponse.json(
        { error: "Parent task or project not found" },
        { status: 404 }
      )
    }

    const persistedItem =
      createdItem.parentId === normalizedParentId
        ? createdItem
        : await updateBacklogItem(createdItem.id, user.id, {
            parentId: normalizedParentId,
          }, user.role)

    if (!persistedItem || persistedItem.parentId !== normalizedParentId) {
      return NextResponse.json(
        { error: "Failed to persist subtask parent relationship" },
        { status: 500 }
      )
    }

    await Promise.all(taskAssigneeIds(persistedItem).map((recipientUserId) => createNotification({
      recipientUserId, actorUserId: user.id, projectId, backlogItemId: persistedItem.id,
      type: "task_assigned", notifyActor: true, title: "New subtask assigned", message: persistedItem.title,
      href: `/dashboard/board?taskId=${encodeURIComponent(persistedItem.id)}`,
      dedupeKey: `task-assigned:${persistedItem.id}:${recipientUserId}`,
    })))
    revalidateTag("backlog-items", "max")
    revalidateTag("backlog-comments", "max")

    return NextResponse.json({ item: persistedItem }, { status: 201 })
  } catch (error) {
    if (typeof error === "object" && error && "constraint" in error && error.constraint === "task_assignees_project_members") {
      return NextResponse.json({ error: "Choose student members of this project." }, { status: 400 })
    }
    if (error instanceof BacklogDateRangeError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    if (error instanceof BacklogItemNameConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 })
    }

    console.error("Failed to create subtask", error)
    return NextResponse.json(
      { error: "Failed to create subtask" },
      { status: 500 }
    )
  }
}
