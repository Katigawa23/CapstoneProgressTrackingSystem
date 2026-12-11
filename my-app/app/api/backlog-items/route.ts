import { parseTaskAssigneeIds, taskAssigneeIds } from "@/lib/task-assignees"
import { isAssignedCoordinator } from "@/lib/server-coordinator-assignments"
import { canAccessProject, canAccessTask } from "@/lib/server-project-access"
import { revalidateTag } from "next/cache"
import { NextResponse } from "next/server"

import { requireAuthenticatedUser } from "@/lib/server-auth"
import { rejectCompletedTaskMutation } from "@/lib/server-completed-task"
import {
  hasInvalidTaskTitleCharacters,
  TASK_TITLE_CHARACTERS_ERROR,
  TASK_SPRINT_NAME_MAX_LENGTH,
  validateDisplayName,
} from "@/lib/text-validation"
import {
  BacklogDateRangeError,
  BacklogItemNameConflictError,
  BacklogResearchStorageError,
  createBacklogItem,
  isBacklogItemAssignedToAdviser,
  listBacklogItems,
  updateBacklogItem,
} from "@backend/repositories/tasks-repository"
import { createNotification } from "@/lib/server-notification-repository"
import { saveTaskChapter } from "@/lib/server-task-chapter-repository"
import { getProjectWorkflow } from "@/lib/server-project-workflow"
import { listProjects } from "@/lib/server-project-repository"
import { supportsResearchTracking } from "@/lib/projects"
import { listTaskSurveySummaries } from "@/lib/server-task-survey"

const allowedStatuses = new Set([
  "todo",
  "inprogress",
  "inreview",
  "revision",
  "completed",
])
const allowedPriorities = new Set(["Low", "Medium", "High"])

function toActiveBacklogItemResponse(item: Awaited<ReturnType<typeof listBacklogItems>>[number]) {
  return {
    id: item.id,
    parentId: item.parentId,
    sequenceNumber: item.sequenceNumber,
    orderIndex: item.orderIndex,
    createdByUserId: item.createdByUserId,
    createdByName: item.createdByName ?? null,
    title: item.title,
    description: item.description,
    startDate: item.startDate,
    dueDate: item.dueDate,
    status: item.status,
    checked: item.checked,
    assigneeId: item.assigneeId,
    assigneeIds: taskAssigneeIds(item),
    priority: item.priority,
    createdAt: item.createdAt,
    commentCount: item.commentCount,
    hasSubmission: item.hasSubmission,
    surveyEnabled: item.surveyEnabled,
  }
}

function normalizeOptionalDate(value: unknown) {
  if (typeof value !== "string") {
    return null
  }

  const trimmedValue = value.trim()
  return trimmedValue.length > 0 ? trimmedValue : null
}

export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser()
    const { searchParams } = new URL(request.url)
    const projectId = searchParams.get("projectId")?.trim()
    const archived = searchParams.get("archived") === "true"
    const limitValue = Number.parseInt(searchParams.get("limit") ?? "", 10)
    const offsetValue = Number.parseInt(searchParams.get("offset") ?? "", 10)

    if (!projectId) {
      return NextResponse.json({ error: "projectId is required" }, { status: 400 })
    }

    if (!(await canAccessProject(projectId, user.id))) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 })
    }

    const items = await listBacklogItems(projectId, user.id, {
      archived,
      limit: Number.isNaN(limitValue) ? undefined : limitValue,
      offset: Number.isNaN(offsetValue) ? undefined : offsetValue,
    })
    const surveyLists = await listTaskSurveySummaries(
      items.filter((item) => item.surveyEnabled && !archived).map((item) => item.id),
      user
    ).catch((error) => {
      console.warn("Could not include survey summaries in the task list", error)
      return null
    })
    return NextResponse.json(
      { items: items.map((item) => ({
        ...toActiveBacklogItemResponse(item),
        surveys: surveyLists?.get(item.id),
      })) },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    )
  } catch (error) {
    console.error("Failed to load backlog items", error)
    return NextResponse.json(
      { error: "Failed to load backlog items" },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser()

    if (user.role === "admin") {
      return NextResponse.json(
        { error: "Administrators cannot create tasks." },
        { status: 403 }
      )
    }

    const body = (await request.json()) as {
      projectId?: string
      parentId?: string | null
      title?: string
      description?: string
      startDate?: string | null
      dueDate?: string | null
      status?: string
      assigneeIds?: unknown
      assigneeId?: string | null
      priority?: string
      chapterNumber?: number
      researchTarget?: unknown
      enableSurvey?: unknown
    }
    const assigneeIds = parseTaskAssigneeIds(body)
    if (!assigneeIds) return NextResponse.json({ error: "Select valid task assignees." }, { status: 400 })

    const title = typeof body.title === "string" ? body.title.trim() : ""
    if (typeof body.title === "string" && hasInvalidTaskTitleCharacters(body.title)) {
      return NextResponse.json({ error: TASK_TITLE_CHARACTERS_ERROR }, { status: 400 })
    }
    const projectId = body.projectId?.trim()
    const requestedParentId =
      typeof body.parentId === "string" && body.parentId.trim().length > 0
        ? body.parentId.trim()
        : null
    const status =
      typeof body.status === "string" && allowedStatuses.has(body.status)
        ? body.status
        : "todo"
    if (requestedParentId) {
      if (!(await canAccessTask(requestedParentId, user.id))) {
        return NextResponse.json({ error: "Task not found" }, { status: 404 })
      }
      if (user.role !== "faculty" || user.id === "tester-coordinator" ||
          await isAssignedCoordinator(user.id) ||
          !(await isBacklogItemAssignedToAdviser(requestedParentId, user.id, user.name))) {
        return NextResponse.json({ error: "Only the assigned adviser can create subtasks." }, { status: 403 })
      }
      const completionResponse = await rejectCompletedTaskMutation(requestedParentId)
      if (completionResponse) return completionResponse
    }
    const priority =
      typeof body.priority === "string" && allowedPriorities.has(body.priority)
        ? (body.priority as "Low" | "Medium" | "High")
        : "Medium"
    const chapterNumber = Number(body.chapterNumber)

    if (!title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 })
    }

    const titleValidationError = validateDisplayName(
      title,
      requestedParentId ? "Subtask name" : "Task name",
      { maxLength: TASK_SPRINT_NAME_MAX_LENGTH }
    )

    if (titleValidationError) {
      return NextResponse.json({ error: titleValidationError }, { status: 400 })
    }

    if (!projectId) {
      return NextResponse.json({ error: "projectId is required" }, { status: 400 })
    }

    const startDate = normalizeOptionalDate(body.startDate)
    const dueDate = normalizeOptionalDate(body.dueDate)

    if (!requestedParentId && !startDate) {
      return NextResponse.json({ error: "Start date is required" }, { status: 400 })
    }

    if (!requestedParentId && !dueDate) {
      return NextResponse.json({ error: "Due date is required" }, { status: 400 })
    }

    if (!requestedParentId && startDate && dueDate && dueDate < startDate) {
      return NextResponse.json(
        { error: "Due date cannot be before the start date" },
        { status: 400 }
      )
    }

    const project = (await listProjects(user.id)).find((candidate) => candidate.id === projectId)
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 })
    }

    const workflow = !requestedParentId || status !== "todo" ? await getProjectWorkflow(projectId) : null
    // Keep the task's existing survey eligibility record until the builder saves a target.
    const researchTarget = body.enableSurvey === true ? 1 : body.researchTarget
    if (researchTarget !== undefined &&
        (!supportsResearchTracking(project) || requestedParentId || status === "completed" ||
          typeof researchTarget !== "number" || !Number.isInteger(researchTarget) || researchTarget < 1 || researchTarget > 1000000)) {
      return NextResponse.json({ error: "Enter a whole-number research target for an eligible open task." }, { status: 400 })
    }
    const hasValidChapter = Number.isInteger(chapterNumber) && chapterNumber >= 1 && chapterNumber <= 5
    if (!requestedParentId && !hasValidChapter && (workflow?.requiresChapter || body.chapterNumber != null)) {
      return NextResponse.json({ error: "Choose a chapter from 1 to 5." }, { status: 400 })
    }
    if (status !== "todo" && workflow && workflow.revision > 0) {
      return NextResponse.json({ error: "New items in this workflow must start in To-do." }, { status: 400 })
    }

    const item = await createBacklogItem({
      projectId,
      parentId: requestedParentId,
      title,
      description: body.description?.trim() ?? "",
      startDate,
      dueDate,
      status,
      checked: false,
      assigneeId: assigneeIds[0] ?? null, assigneeIds,
      priority,
      createdByName: user.name,
      researchTarget: typeof researchTarget === "number" ? researchTarget : undefined,
    }, user.id)

    if (!item) {
      return NextResponse.json(
        { error: "Project not found" },
        { status: 404 }
      )
    }

    const nextItem =
      requestedParentId && item.parentId !== requestedParentId
        ? await updateBacklogItem(item.id, user.id, {
            parentId: requestedParentId,
          }, user.role)
        : item

    const createdItem = nextItem ?? item
    if (!requestedParentId && hasValidChapter) {
      await saveTaskChapter(createdItem.id, projectId, chapterNumber)
    }
    for (const assigneeId of taskAssigneeIds(createdItem)) {
      await createNotification({
        recipientUserId: assigneeId,
        actorUserId: user.id,
        projectId: createdItem.projectId,
        backlogItemId: createdItem.id,
        type: "task_assigned", notifyActor: true,
        title: "New task assigned",
        message: `${user.name} assigned “${createdItem.title}” to you.`,
        href: `/dashboard/board?taskId=${encodeURIComponent(createdItem.id)}`,
        dedupeKey: `task-assigned:${createdItem.id}:${assigneeId}`,
      })
    }

    revalidateTag("backlog-items", "max")
    revalidateTag("backlog-comments", "max")

    return NextResponse.json(
      { item: toActiveBacklogItemResponse({ ...createdItem, surveyEnabled: item.surveyEnabled }) },
      { status: 201 }
    )
  } catch (error) {
    if (typeof error === "object" && error && "constraint" in error && error.constraint === "task_assignees_project_members") {
      return NextResponse.json({ error: "Choose student members of this project." }, { status: 400 })
    }
    if (error instanceof BacklogDateRangeError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    if (error instanceof BacklogItemNameConflictError || error instanceof BacklogResearchStorageError) {
      return NextResponse.json({ error: error.message }, { status: 409 })
    }

    console.error("Failed to create backlog item", error)
    return NextResponse.json(
      { error: "Failed to create backlog item" },
      { status: 500 }
    )
  }
}
