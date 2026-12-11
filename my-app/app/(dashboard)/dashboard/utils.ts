import { taskAssigneeIds } from "@/lib/task-assignees"
import type { BacklogApiItem, ColumnId, TodoItem } from "./types"
import { isCustomTaskStatus } from "@/lib/task-status-transitions"
import { getAssigneeOption } from "./backlog/types"
import { formatTrustedDate } from "@/lib/trusted-time"

const legacyDefaultDescription =
  "Write a 1000-word article discussing the latest advancements and trends."

const taskPriorityRank: Record<TodoItem["priority"], number> = {
  High: 0,
  Medium: 1,
  Low: 2,
}

export function compareTasksByPriority(
  left: { priority?: TodoItem["priority"]; orderIndex: number },
  right: { priority?: TodoItem["priority"]; orderIndex: number }
) {
  const priorityDifference =
    taskPriorityRank[left.priority ?? "Medium"] -
    taskPriorityRank[right.priority ?? "Medium"]

  return priorityDifference || left.orderIndex - right.orderIndex
}

export function formatDeadline(dateString: string) {
  return formatTrustedDate(dateString)
}

export function normalizeTaskDescription(description: string) {
  return description.trim() === legacyDefaultDescription ? "" : description
}

export function getInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()
}

export function isDashboardColumn(status: string): status is ColumnId {
  return (
    status === "todo" ||
    status === "inprogress" ||
    status === "revision" ||
    status === "completed" ||
    isCustomTaskStatus(status)
  )
}

export function buildTaskDisplayId(projectCode: string, sequenceNumber: number) {
  return `${projectCode}-${sequenceNumber}`
}

export function buildSubtaskDisplayId(parentDisplayId: string, subtaskSequenceNumber: number) {
  return `${parentDisplayId}/ST-${subtaskSequenceNumber}`
}

export function dedupeItemsById<T extends { id: string }>(items: T[]) {
  const itemsById = new Map<string, T>()

  for (const item of items) {
    itemsById.set(item.id, item)
  }

  return Array.from(itemsById.values())
}

export function upsertItemsById<T extends { id: string }>(
  currentItems: T[],
  incomingItems: T[]
) {
  return dedupeItemsById([...currentItems, ...incomingItems])
}

export function mapBacklogItemsToTodos(
  items: BacklogApiItem[],
  projectCode: string
): TodoItem[] {
  const uniqueItems = dedupeItemsById(items)
  const getNormalizedParentId = (parentId?: string | null) => {
    if (typeof parentId !== "string") {
      return null
    }

    const trimmedParentId = parentId.trim()
    return trimmedParentId.length > 0 ? trimmedParentId : null
  }

  const childItemsByParentId = new Map<
    string,
    Array<BacklogApiItem & { parentId: string }>
  >()
  const rootDisplayIdById = new Map<string, string>()
  const childDisplayIndexById = new Map<string, number>()

  for (const item of uniqueItems) {
    const normalizedParentId = getNormalizedParentId(item.parentId)

    if (!normalizedParentId) {
      rootDisplayIdById.set(
        item.id,
        buildTaskDisplayId(projectCode, item.sequenceNumber)
      )
      continue
    }

    const normalizedItem = {
      ...item,
      parentId: normalizedParentId,
    } as BacklogApiItem & { parentId: string }
    const currentChildren = childItemsByParentId.get(normalizedParentId) ?? []

    currentChildren.push(normalizedItem)
    childItemsByParentId.set(normalizedParentId, currentChildren)
  }

  for (const childItems of childItemsByParentId.values()) {
    childItems.sort((left, right) => left.sequenceNumber - right.sequenceNumber)

    childItems.forEach((childItem, index) => {
      childDisplayIndexById.set(childItem.id, index + 1)
    })
  }

  return uniqueItems
    .filter((item): item is BacklogApiItem & { status: ColumnId } =>
      isDashboardColumn(item.status)
    )
    .map((item) => {
      const normalizedParentId = getNormalizedParentId(item.parentId)
      const childItems = childItemsByParentId.get(item.id) ?? []
      const completedSubtasks = childItems.filter((child) => child.checked).length
      const displayId = normalizedParentId
        ? (() => {
            const parentDisplayId =
              rootDisplayIdById.get(normalizedParentId) ??
              buildTaskDisplayId(projectCode, item.sequenceNumber)

            return buildSubtaskDisplayId(
              parentDisplayId,
              childDisplayIndexById.get(item.id) ?? 1
            )
          })()
        : rootDisplayIdById.get(item.id) ??
          buildTaskDisplayId(projectCode, item.sequenceNumber)

      return {
        id: item.id,
        displayId,
        orderIndex: item.orderIndex,
        parentId: normalizedParentId,
        createdByUserId: item.createdByUserId ?? null,
        createdByName: item.createdByName ?? null,
        archivedByUserId: item.archivedByUserId ?? null,
        deletedByUserId: item.deletedByUserId ?? null,
        title: item.title,
        description: normalizeTaskDescription(item.description),
        assigneeIds: taskAssigneeIds(item),
        assignee: taskAssigneeIds(item).map((id) => getAssigneeOption(id)?.name).filter(Boolean).join(", "),
        assigneeId: item.assigneeId ?? null,
        startDate: item.startDate ?? "",
        deadline: item.dueDate ?? "",
        status: item.status,
        checked: item.checked,
        archived: item.archived ?? false,
        archivedAt: item.archivedAt ?? null,
        deleted: item.deleted ?? false,
        deletedAt: item.deletedAt ?? null,
        comments: item.commentCount ?? 0,
        hasSubmission: item.hasSubmission,
        surveyEnabled: item.surveyEnabled,
        surveys: item.surveys,
        links: 0,
        checklist: `${completedSubtasks}/${childItems.length}`,
        priority: item.priority ?? "Medium",
      }
    })
}
