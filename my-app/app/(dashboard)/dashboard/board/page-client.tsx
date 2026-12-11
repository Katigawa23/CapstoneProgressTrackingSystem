"use client"

import { taskAssigneeIds } from "@/lib/task-assignees"
import { DelayedLoading } from "@/components/ui/delayed-loading"

import { fetchWorkspaceItems, fetchWorkspaceTaskMutation, subscribeWorkspaceTasks } from "@/lib/workspace-task-data"
import { WorkspaceTabActive } from "@/components/projects/workspace-tabs"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { hasCompletedTaskParent, isTaskCompletionLocked } from "@/lib/task-completion"

import { canTransitionTaskStatus } from "@/lib/task-status-transitions"
import { ProjectWorkflowContext, useProjectWorkflow } from "@/lib/project-workflow-client"
import { Button } from "@/components/ui/button"
import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"

import {
  cacheDashboardProjects,
  findDashboardProject,
  getDashboardProjectCode,
  getSelectedDashboardProjectId,
  setDashboardProject,
  supportsResearchTracking,
  PROJECT_CHANGE_EVENT,
  type DashboardProject,
} from "@/lib/projects"
import { markDashboardBoardSeenInSession } from "@/lib/dashboard-first-open"
import { readClientAuthSession, subscribeToAuthChange, type AuthenticatedUser } from "@/lib/auth-client"
import {
  broadcastDashboardActivitySync,
  subscribeToDashboardActivitySync,
} from "@/lib/dashboard-activity-sync"
import { writeDashboardBoardState } from "@/lib/dashboard-board-state"
import {
  TASK_SPRINT_NAME_MAX_LENGTH,
  validateDisplayName,
} from "@/lib/text-validation"
import { DashboardBoard } from "../components/dashboard-board"
import {
  DashboardHeader,
  type DashboardBoardFilter,
} from "../components/dashboard-header"
import { BoardLoadingState } from "./board-loading-state"
import { CreateWorkItemDialog } from "../backlog/components/create-work-item-dialog"
import {
  buildAssigneeOptionId,
  createAssigneeOptionsFromProject,
  getAssigneeOption,
  setAssigneeOptions,
} from "../backlog/types"
import type { BacklogApiItem, TodoItem } from "../types"
import {
  buildSubtaskDisplayId,
  isDashboardColumn,
  mapBacklogItemsToTodos,
  upsertItemsById,
} from "../utils"
import { getLocalDateString } from "@/lib/trusted-time"
import { useTaskReadOnly } from "@/lib/role-context"

type DashboardBoardPageClientProps = {
  initialProjects: DashboardProject[]
  initialSelectedProjectId: string | null
  initialItems: BacklogApiItem[]
  breadcrumbSectionLabel?: string | null
  onProjectBoardSelectPath?: string
}

const BOARD_REALTIME_REFRESH_INTERVAL_MS = 5000
const BOARD_LOCAL_MUTATION_GUARD_MS = 8000
const BOARD_MOVE_SETTLE_MS = 1500

function normalizePersonName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase()
}

function areTodoListsEqual(left: TodoItem[], right: TodoItem[]) {
  if (left.length !== right.length) {
    return false
  }

  return left.every((leftTodo, index) => {
    const rightTodo = right[index]

    return (
      rightTodo &&
      leftTodo.id === rightTodo.id &&
      leftTodo.displayId === rightTodo.displayId &&
      leftTodo.orderIndex === rightTodo.orderIndex &&
      leftTodo.parentId === rightTodo.parentId &&
      leftTodo.title === rightTodo.title &&
      leftTodo.description === rightTodo.description &&
      leftTodo.assignee === rightTodo.assignee &&
      taskAssigneeIds(leftTodo).join(",") === taskAssigneeIds(rightTodo).join(",") &&
      leftTodo.startDate === rightTodo.startDate &&
      leftTodo.deadline === rightTodo.deadline &&
      leftTodo.status === rightTodo.status &&
      leftTodo.surveyEnabled === rightTodo.surveyEnabled &&
      JSON.stringify(leftTodo.surveys) === JSON.stringify(rightTodo.surveys) &&
      leftTodo.checked === rightTodo.checked &&
      leftTodo.checklist === rightTodo.checklist &&
      leftTodo.createdByName === rightTodo.createdByName &&
      leftTodo.priority === rightTodo.priority &&
      leftTodo.comments === rightTodo.comments
    )
  })
}

export function DashboardBoardPageClient({
  initialProjects,
  initialSelectedProjectId,
  initialItems,
  breadcrumbSectionLabel = null,
  onProjectBoardSelectPath = "/dashboard/board",
}: DashboardBoardPageClientProps) {
  const router = useRouter()
  const taskReadOnly = useTaskReadOnly()
  const tabActive = React.useContext(WorkspaceTabActive)
  const searchParams = useSearchParams()
  const openTaskId = searchParams.get("taskId")
  const requestedProjectId = searchParams.get("projectId")
  const appliedEmailProjectRef = React.useRef<string | null>(null)
  const [selectedProjectId, setSelectedProjectId] = React.useState<string | null>(
    initialSelectedProjectId
  )
  const getCurrentProjectCode = React.useCallback((projectId?: string | null) => {
    const selectedProjectId = projectId ?? getSelectedDashboardProjectId()
    return getDashboardProjectCode(findDashboardProject(selectedProjectId))
  }, [])
  const [todos, setTodos] = React.useState<TodoItem[]>(() =>
    initialSelectedProjectId
      ? mapBacklogItemsToTodos(initialItems, getCurrentProjectCode(initialSelectedProjectId))
      : []
  )
  const [createOpen, setCreateOpen] = React.useState(false)
  const [createTitle, setCreateTitle] = React.useState("")
  const [createTaskError, setCreateTaskError] = React.useState<string | null>(null)
  const [createStartDate, setCreateStartDate] = React.useState<Date | undefined>()
  const [createDueDate, setCreateDueDate] = React.useState<Date | undefined>()
  const [createDescription, setCreateDescription] = React.useState("")
  const [createAssigneeIds, setCreateAssigneeIds] = React.useState<string[]>([])
  const [createPriority, setCreatePriority] =
    React.useState<"Low" | "Medium" | "High">("Medium")
  const [createChapterNumber, setCreateChapterNumber] = React.useState<number | null>(null)
  const [isCreatingTask, setIsCreatingTask] = React.useState(false)
  const [hasLoadedBoardData, setHasLoadedBoardData] = React.useState(
    () => Boolean(initialSelectedProjectId)
  )
  const [currentUser, setCurrentUser] = React.useState<AuthenticatedUser | null>(null)
  const [isSavingTaskStatus, setIsSavingTaskStatus] = React.useState(false)
  const [statusChangeError, setStatusChangeError] = React.useState<string | null>(null)
  const canChangeTaskState = Boolean(currentUser) && !taskReadOnly
  const { workflow, isLoading: isWorkflowLoading, failed: workflowFailed, retry: retryWorkflow } = useProjectWorkflow(selectedProjectId)
  const projectTransitions = workflow?.transitions
  const [searchValue, setSearchValue] = React.useState("")
  const [filterValue, setFilterValue] =
    React.useState<DashboardBoardFilter>("none")
  const [isCreatingSubtask, setIsCreatingSubtask] = React.useState(false)
  const [createSubtaskError, setCreateSubtaskError] = React.useState<string | null>(null)
  const isMovingTodoRef = React.useRef(false)
  const statusSaveInFlightRef = React.useRef(false)
  const boardMutationRevisionRef = React.useRef(0)
  const localMutationGuardUntilRef = React.useRef(0)
  const localMutationReleaseTimerRef = React.useRef<number | null>(null)
  const isCoordinatorBoard = breadcrumbSectionLabel === "Coordinator"
  const selectedProject = React.useMemo(
    () =>
      initialProjects.find((project) => project.id === selectedProjectId) ??
      findDashboardProject(selectedProjectId) ??
      null,
    [initialProjects, selectedProjectId]
  )
  const canEditTaskAssignee = React.useMemo(() => {
    if (canChangeTaskState && selectedProject && currentUser?.role === "student") return true
    if (!canChangeTaskState || currentUser?.role !== "faculty" || !selectedProject) {
      return false
    }

    const currentUserName = normalizePersonName(currentUser.name)

    return (
      currentUserName.length > 0 &&
      selectedProject.advisers.some(
        (adviserName) => normalizePersonName(adviserName) === currentUserName
      )
    )
  }, [canChangeTaskState, currentUser, selectedProject])
  const isSuperAdminViewer = currentUser?.id === "tester-admin"
  const canManageProjectResources =
    !taskReadOnly &&
    (currentUser?.role === "faculty" || currentUser?.role === "admin")
  const currentUserAssigneeIds = React.useMemo(() => {
    const ids = new Set<string>()

    if (currentUser?.id?.trim()) {
      ids.add(currentUser.id.trim())
    }

    if (currentUser?.name?.trim()) {
      ids.add(buildAssigneeOptionId(currentUser.name))
    }

    return ids
  }, [currentUser])
  const creatorNamesById = React.useMemo(() => {
    const namesById: Record<string, string> = {}
    const memberUserIds = selectedProject?.memberUserIds ?? []
    const memberNames = selectedProject?.members ?? []

    memberUserIds.forEach((userId, index) => {
      const normalizedUserId = userId.trim()
      const normalizedName = memberNames[index]?.trim() ?? ""

      if (normalizedUserId && normalizedName) {
        namesById[normalizedUserId] = normalizedName
      }
    })

    if (currentUser?.id?.trim() && currentUser.name?.trim()) {
      namesById[currentUser.id.trim()] = currentUser.name.trim()
    }

    return namesById
  }, [currentUser, selectedProject])

  const buildChecklist = React.useCallback((items: TodoItem[], parentId: string) => {
    const subtasks = items.filter((item) => item.parentId === parentId)
    const completedCount = subtasks.filter((item) => item.checked).length

    return `${completedCount}/${subtasks.length}`
  }, [])
  const guardBoardSyncDuringLocalMutation = React.useCallback(() => {
    boardMutationRevisionRef.current += 1
    if (localMutationReleaseTimerRef.current) {
      window.clearTimeout(localMutationReleaseTimerRef.current)
      localMutationReleaseTimerRef.current = null
    }

    localMutationGuardUntilRef.current = Date.now() + BOARD_LOCAL_MUTATION_GUARD_MS
  }, [])
  const releaseBoardSyncGuardAfterSettle = React.useCallback(() => {
    if (localMutationReleaseTimerRef.current) {
      window.clearTimeout(localMutationReleaseTimerRef.current)
    }

    localMutationReleaseTimerRef.current = window.setTimeout(() => {
      localMutationGuardUntilRef.current = 0
      localMutationReleaseTimerRef.current = null
    }, BOARD_MOVE_SETTLE_MS)
  }, [])

  const fetchTodosForProject = React.useCallback(
    async (projectId: string) => {
      return mapBacklogItemsToTodos(
        await fetchWorkspaceItems(projectId),
        getCurrentProjectCode(projectId)
      )
    },
    [getCurrentProjectCode]
  )

  React.useEffect(() => {
    const syncCurrentUser = () => {
      setCurrentUser(readClientAuthSession()?.user ?? null)
    }

    syncCurrentUser()
    const unsubscribe = subscribeToAuthChange(syncCurrentUser)

    return () => {
      unsubscribe()
    }
  }, [])

  React.useEffect(() => {
    return () => {
      if (localMutationReleaseTimerRef.current) {
        window.clearTimeout(localMutationReleaseTimerRef.current)
      }
    }
  }, [])

  React.useEffect(() => {
    cacheDashboardProjects(initialProjects)
    setAssigneeOptions(
      createAssigneeOptionsFromProject(selectedProject, currentUser)
    )

    if (!initialSelectedProjectId || hasLoadedBoardData) {
      return
    }

    setTodos(mapBacklogItemsToTodos(initialItems, getCurrentProjectCode(initialSelectedProjectId)))
    setHasLoadedBoardData(true)
  }, [
    currentUser,
    getCurrentProjectCode,
    initialItems,
    initialProjects,
    initialSelectedProjectId,
    selectedProject,
    hasLoadedBoardData,
  ])

  React.useEffect(() => {
    if (hasLoadedBoardData) {
      markDashboardBoardSeenInSession(selectedProjectId)
    }
  }, [hasLoadedBoardData, selectedProjectId])

  React.useEffect(() => {
    if (!hasLoadedBoardData) {
      return
    }

    const statusCounts = todos.reduce(
      (counts, todo) => {
        if (todo.status in counts) counts[todo.status as keyof typeof counts] += 1
        return counts
      },
      {
        todo: 0,
        inprogress: 0,
        revision: 0,
        completed: 0,
      }
    )

    writeDashboardBoardState({
      todoCount: statusCounts.todo,
      inprogressCount: statusCounts.inprogress,
      revisionCount: statusCounts.revision,
      completedCount: statusCounts.completed,
    })
  }, [hasLoadedBoardData, todos])

  React.useEffect(() => {
    return subscribeToDashboardActivitySync((payload) => {
      if (
        typeof payload.status !== "string" &&
        typeof payload.checked !== "boolean" &&
        typeof payload.orderIndex !== "number" &&
        !("assigneeId" in payload) && !("assigneeIds" in payload)
      ) {
        return
      }

      setTodos((currentTodos) => {
        const currentTodo = currentTodos.find((todo) => todo.id === payload.itemId)

        if (!currentTodo) {
          return currentTodos
        }

        const nextTodos = currentTodos.map((todo) =>
          todo.id === payload.itemId
            ? {
                ...todo,
                ...("assigneeId" in payload || "assigneeIds" in payload
                  ? {
                      assigneeId: taskAssigneeIds(payload)[0] ?? null, assigneeIds: taskAssigneeIds(payload),
                      assignee: taskAssigneeIds(payload).map((id) => getAssigneeOption(id)?.name).filter(Boolean).join(", "),
                    }
                  : {}),
                ...(typeof payload.status === "string"
                  ? { status: payload.status }
                  : {}),
                ...(typeof payload.checked === "boolean"
                  ? { checked: payload.checked }
                  : {}),
                ...(typeof payload.orderIndex === "number"
                  ? { orderIndex: payload.orderIndex }
                  : {}),
              }
            : todo
        )

        if (!currentTodo.parentId) {
          return nextTodos
        }

        return nextTodos.map((todo) =>
          todo.id === currentTodo.parentId
            ? { ...todo, checklist: buildChecklist(nextTodos, currentTodo.parentId) }
            : todo
        )
      })
    })
  }, [buildChecklist])

  const handleStatusChange = React.useCallback(
    async (todoId: string, nextStatus: TodoItem["status"]) => {
      if (!canChangeTaskState || statusSaveInFlightRef.current || isMovingTodoRef.current) return
      const currentTodo = todos.find((todo) => todo.id === todoId)
      const activeProjectId = selectedProjectId
      const nextChecked = nextStatus === "completed"

      if (!currentTodo || currentTodo.status === nextStatus) {
        return
      }
      if (hasCompletedTaskParent(currentTodo, todos)) return
      if (!canTransitionTaskStatus(currentTodo.status, nextStatus, currentUser?.role ?? "admin", projectTransitions)) {
        setStatusChangeError("This status move is unavailable in the project workflow.")
        return
      }

      statusSaveInFlightRef.current = true
      setIsSavingTaskStatus(true)
      setStatusChangeError(null)
      guardBoardSyncDuringLocalMutation()

      setTodos((currentTodos) => {
        const nextTodos = currentTodos.map((todo) =>
          todo.id === todoId
            ? { ...todo, status: nextStatus, checked: nextChecked }
            : todo
        )

        if (!currentTodo.parentId) {
          return nextTodos
        }

        return nextTodos.map((todo) =>
          todo.id === currentTodo.parentId
            ? { ...todo, checklist: buildChecklist(nextTodos, currentTodo.parentId) }
            : todo
        )
      })
      try {
        const response = await fetchWorkspaceTaskMutation(`/api/backlog-items/${todoId}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ status: nextStatus, checked: nextChecked, expectedStatus: currentTodo.status }),
        })

        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as { error?: string } | null
          if (response.status === 409 && activeProjectId) {
            const latestTodos = await fetchTodosForProject(activeProjectId).catch(() => null)
            if (latestTodos && getSelectedDashboardProjectId() === activeProjectId) {
              setTodos(latestTodos)
              setStatusChangeError(data?.error || "This task changed. The board has been refreshed.")
              return
            }
          }
          throw new Error(data?.error || "Failed to update task status. Please try again.")
        }

        const { item } = (await response.json()) as { item: BacklogApiItem }
        const savedStatus = isDashboardColumn(item.status) ? item.status : nextStatus
        const savedChecked = typeof item.checked === "boolean" ? item.checked : savedStatus === "completed"
        setTodos((currentTodos) => {
          const nextTodos = currentTodos.map((todo) =>
            todo.id === todoId ? { ...todo, status: savedStatus, checked: savedChecked } : todo
          )
          return currentTodo.parentId
            ? nextTodos.map((todo) => todo.id === currentTodo.parentId
              ? { ...todo, checklist: buildChecklist(nextTodos, currentTodo.parentId) }
              : todo)
            : nextTodos
        })
        broadcastDashboardActivitySync({ itemId: todoId, status: savedStatus, checked: savedChecked })
      } catch (error) {
        setStatusChangeError(error instanceof Error ? error.message : "Failed to update task status. Please try again.")
        setTodos((currentTodos) => {
          const revertedTodos = currentTodos.map((todo) =>
            todo.id === todoId
              ? {
                  ...todo,
                  status: currentTodo.status,
                  checked: currentTodo.checked,
                }
              : todo
          )

          if (!currentTodo.parentId) {
            return revertedTodos
          }

          return revertedTodos.map((todo) =>
            todo.id === currentTodo.parentId
              ? { ...todo, checklist: buildChecklist(revertedTodos, currentTodo.parentId) }
              : todo
          )
        })
      } finally {
        statusSaveInFlightRef.current = false
        setIsSavingTaskStatus(false)
        releaseBoardSyncGuardAfterSettle()
      }
    },
    [buildChecklist, canChangeTaskState, currentUser?.role, fetchTodosForProject, guardBoardSyncDuringLocalMutation, projectTransitions, releaseBoardSyncGuardAfterSettle, selectedProjectId, todos]
  )

  const handleMoveTodo = React.useCallback(
    async (
      todoId: string,
      targetTodoId: string | null,
      nextStatus: TodoItem["status"]
    ) => {
      if (!canChangeTaskState || isCoordinatorBoard || statusSaveInFlightRef.current) {
        return
      }

      const previousTodos = todos
      const currentTodo = previousTodos.find((todo) => todo.id === todoId)

      if (!currentTodo || currentTodo.status !== nextStatus || isTaskCompletionLocked(currentTodo, todos) || isMovingTodoRef.current) {
        return
      }

      isMovingTodoRef.current = true

      const sourceStatus = currentTodo.status
      const rootTodos = previousTodos.filter((todo) => !todo.parentId)
      const unchangedRootTodos = rootTodos.filter(
        (todo) =>
          todo.id !== todoId &&
          todo.status !== sourceStatus &&
          todo.status !== nextStatus
      )
      const sourceColumnTodos = rootTodos.filter(
        (todo) => todo.id !== todoId && todo.status === sourceStatus
      )
      const destinationColumnTodos =
        sourceStatus === nextStatus
          ? sourceColumnTodos
          : rootTodos.filter(
              (todo) => todo.id !== todoId && todo.status === nextStatus
            )
      const destinationIndex =
        targetTodoId === null
          ? destinationColumnTodos.length
          : Math.max(
              destinationColumnTodos.findIndex((todo) => todo.id === targetTodoId),
              0
            )
      const movedTodo = currentTodo
      const reorderedDestinationTodos = [...destinationColumnTodos]

      reorderedDestinationTodos.splice(destinationIndex, 0, movedTodo)

      const normalizedDestinationTodos = reorderedDestinationTodos.map((todo, index) => ({
        ...todo,
        orderIndex: rootTodos.find((previous) => previous.id === todo.id)?.status === "completed"
          ? todo.orderIndex
          : index + 1,
      }))
      const normalizedSourceTodos =
        sourceStatus === nextStatus
          ? []
          : sourceColumnTodos.map((todo, index) => ({
              ...todo,
              orderIndex: index + 1,
            }))
      const changedRootTodos = [
        ...normalizedSourceTodos,
        ...normalizedDestinationTodos,
      ]
      const rootTodoById = new Map(rootTodos.map((todo) => [todo.id, todo]))
      const todosToPersist = changedRootTodos.filter((todo) => {
        const previousTodo = rootTodoById.get(todo.id)

        return (
          !previousTodo ||
          previousTodo.status !== todo.status ||
          Boolean(previousTodo.checked) !== Boolean(todo.checked) ||
          previousTodo.orderIndex !== todo.orderIndex
        )
      })
      const nonRootTodos = previousTodos.filter((todo) => Boolean(todo.parentId))
      const nextTodos = [
        ...unchangedRootTodos,
        ...changedRootTodos,
        ...nonRootTodos,
      ]

      guardBoardSyncDuringLocalMutation()
      setTodos(nextTodos)
      const normalizedMovedTodo =
        changedRootTodos.find((todo) => todo.id === movedTodo.id) ?? movedTodo
      broadcastDashboardActivitySync({
        itemId: normalizedMovedTodo.id,
        status: normalizedMovedTodo.status,
        checked: normalizedMovedTodo.checked ?? false,
        orderIndex: normalizedMovedTodo.orderIndex,
      })

      try {
        for (const todo of todosToPersist) {
          if (previousTodos.find((previous) => previous.id === todo.id)?.status === "completed") continue
          const response = await fetchWorkspaceTaskMutation(`/api/backlog-items/${todo.id}`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              parentId: todo.parentId ?? null,
              expectedStatus: todo.status,
              orderIndex: todo.orderIndex,
            }),
          })

          if (!response.ok) {
            const data = (await response.json().catch(() => null)) as { error?: string } | null
            throw new Error(data?.error || "Failed to reorder backlog item")
          }
        }
      } catch (error) {
        console.error(error)
        broadcastDashboardActivitySync({
          itemId: currentTodo.id,
          status: currentTodo.status,
          checked: currentTodo.checked ?? false,
          orderIndex: currentTodo.orderIndex,
        })
        setTodos(previousTodos)
      } finally {
        isMovingTodoRef.current = false
        releaseBoardSyncGuardAfterSettle()
      }
    },
    [
      guardBoardSyncDuringLocalMutation,
      canChangeTaskState,
      isCoordinatorBoard,
      releaseBoardSyncGuardAfterSettle,
      todos,
    ]
  )

  const handleTodoUpdate = React.useCallback(
    (todoId: string, updates: Partial<TodoItem>) => {
      const currentTodo = todos.find((todo) => todo.id === todoId)

      if (!currentTodo) {
        return
      }

      setTodos((currentTodos) =>
        currentTodos.map((todo) =>
          todo.id === todoId ? { ...todo, ...updates } : todo
        )
      )

      if (typeof updates.description === "string") {
        void fetchWorkspaceTaskMutation(`/api/backlog-items/${todoId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ description: updates.description }),
        }).then(async (response) => {
          if (!response.ok) {
            const data = await response.json().catch(() => null) as { error?: string } | null
            throw new Error(data?.error ?? "Failed to save description")
          }
        }).catch((error) => {
          console.error(error)
          setTodos((currentTodos) =>
            currentTodos.map((todo) =>
              todo.id === todoId
                ? { ...todo, description: currentTodo.description }
                : todo
            )
          )
        })
      }
    },
    [todos]
  )

  const handleAssigneeChange = React.useCallback(
    async (todoId: string, assigneeIds: string[]) => {
      if (!canEditTaskAssignee) {
        return
      }

      const currentTodo = todos.find((todo) => todo.id === todoId)
      const assigneeId = assigneeIds[0] ?? null
      const nextAssigneeName = assigneeIds.map((id) => getAssigneeOption(id)?.name).filter(Boolean).join(", ")

      if (!currentTodo || isTaskCompletionLocked(currentTodo, todos) || taskAssigneeIds(currentTodo).join(",") === assigneeIds.join(",")) {
        return
      }

      setTodos((currentTodos) =>
        currentTodos.map((todo) =>
          todo.id === todoId
            ? {
                ...todo,
                assigneeId, assigneeIds,
                assignee: nextAssigneeName,
              }
            : todo
        )
      )
      broadcastDashboardActivitySync({ itemId: todoId, assigneeIds })

      try {
        const response = await fetchWorkspaceTaskMutation(`/api/backlog-items/${todoId}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            assigneeIds,
          }),
        })

        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as { error?: string } | null
          throw new Error(data?.error || "Failed to update backlog item assignee")
        }
      } catch (error) {
        console.error(error)
        setTodos((currentTodos) =>
          currentTodos.map((todo) =>
            todo.id === todoId
              ? {
                  ...todo,
                  assigneeId: currentTodo.assigneeId ?? null, assigneeIds: taskAssigneeIds(currentTodo),
                  assignee: currentTodo.assignee,
                }
              : todo
          )
        )
        broadcastDashboardActivitySync({
          itemId: todoId,
          assigneeId: currentTodo.assigneeId ?? null, assigneeIds: taskAssigneeIds(currentTodo),
        })
      }
    },
    [canEditTaskAssignee, todos]
  )

  const handleUpdateSubtask = React.useCallback(
    async (
      subtaskId: string,
      updates: Pick<TodoItem, "title" | "description" | "startDate" | "deadline">
    ) => {
      const currentSubtask = todos.find((todo) => todo.id === subtaskId)

      if (!currentSubtask) {
        return
      }

      setTodos((currentTodos) =>
        currentTodos.map((todo) =>
          todo.id === subtaskId
            ? {
                ...todo,
                title: updates.title,
                description: updates.description,
                startDate: updates.startDate,
                deadline: updates.deadline,
              }
            : todo
        )
      )

      try {
        const response = await fetchWorkspaceTaskMutation(`/api/backlog-items/${subtaskId}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: updates.title,
            description: updates.description,
            startDate: updates.startDate || null,
            dueDate: updates.deadline || null,
          }),
        })

        if (!response.ok) {
          throw new Error("Failed to update subtask")
        }
      } catch (error) {
        console.error(error)
        setTodos((currentTodos) =>
          currentTodos.map((todo) =>
            todo.id === subtaskId ? currentSubtask : todo
          )
        )
        throw error
      }
    },
    [todos]
  )

  const handleArchiveTodo = React.useCallback(
    async (todo: TodoItem) => {
      const activeProjectId = getSelectedDashboardProjectId()

      if (!activeProjectId) {
        router.replace("/dashboard")
        return
      }

      const previousTodos = todos
      const nextTodos = todo.parentId
        ? todos.filter((item) => item.id !== todo.id)
        : todos.filter((item) => item.id !== todo.id && item.parentId !== todo.id)

      setTodos(() => {
        const baseTodos = nextTodos

        if (!todo.parentId) {
          return baseTodos
        }

        return baseTodos.map((item) =>
          item.id === todo.parentId
            ? { ...item, checklist: buildChecklist(baseTodos, todo.parentId) }
            : item
        )
      })

      try {
        const response = await fetchWorkspaceTaskMutation(`/api/backlog-items/${todo.id}/archive`, {
          method: "POST",
        })

        if (!response.ok) {
          throw new Error("Failed to archive item")
        }

        const refreshedTodos = await fetchTodosForProject(activeProjectId)
        setTodos(refreshedTodos)
      } catch (error) {
        console.error(error)
        setTodos(previousTodos)
        throw error
      }
    },
    [buildChecklist, fetchTodosForProject, router, todos]
  )

  const resetCreateForm = () => {
    setCreateTitle("")
    setCreateTaskError(null)
    setCreateStartDate(undefined)
    setCreateDueDate(undefined)
    setCreateDescription("")
    setCreateAssigneeIds([])
    setCreatePriority("Medium")
    setCreateChapterNumber(null)
  }

  const handleCreateItem = async (setupSurvey = false) => {
    if (isCreatingTask) return

    if (!createTitle.trim() || !createStartDate || !createDueDate || (workflow?.requiresChapter !== false && !createChapterNumber)) {
      setCreateTaskError("Complete the required task fields.")
      return
    }

    const titleValidationError = validateDisplayName(createTitle, "Task name", {
      maxLength: TASK_SPRINT_NAME_MAX_LENGTH,
    })

    if (titleValidationError) {
      setCreateTaskError(titleValidationError)
      return
    }

    const selectedProjectId = getSelectedDashboardProjectId()

    if (!selectedProjectId) {
      router.replace("/dashboard")
      return
    }

    try {
      setIsCreatingTask(true)
      const response = await fetchWorkspaceTaskMutation("/api/backlog-items", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          projectId: selectedProjectId,
          parentId: null,
          title: createTitle.trim(),
          description: createDescription.trim(),
          startDate: createStartDate ? getLocalDateString(createStartDate) : null,
          dueDate: createDueDate ? getLocalDateString(createDueDate) : null,
          status: "todo",
          assigneeIds: createAssigneeIds,
          priority: createPriority,
          chapterNumber: workflow?.requiresChapter === false ? undefined : createChapterNumber,
          enableSurvey: setupSurvey || undefined,
        }),
      })

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(data?.error || "Failed to create backlog item")
      }

      const data = (await response.json()) as { item: BacklogApiItem }

      const createdTodos = mapBacklogItemsToTodos(
        [data.item],
        getCurrentProjectCode(selectedProjectId)
      )

      setTodos((currentTodos) => upsertItemsById(currentTodos, createdTodos))
      resetCreateForm()
      setCreateOpen(false)
      if (setupSurvey && currentUser?.role === "student") {
        router.push("/dashboard/surveys/" + encodeURIComponent(data.item.id) + "?new=1")
      }
    } catch (error) {
      setCreateTaskError(
        error instanceof Error ? error.message : "Failed to create backlog item"
      )
    } finally {
      setIsCreatingTask(false)
    }
  }

  React.useEffect(() => {
    let cancelled = false

    async function loadTodosForSelectedProject(forceRefresh = false) {
      if (requestedProjectId && requestedProjectId !== appliedEmailProjectRef.current &&
        initialProjects.some((project) => project.id === requestedProjectId)) {
        appliedEmailProjectRef.current = requestedProjectId
        setDashboardProject(requestedProjectId)
      }
      const savedProjectId = getSelectedDashboardProjectId()

      if (!savedProjectId || !findDashboardProject(savedProjectId)) {
        router.replace("/dashboard")
        return
      }

      setSelectedProjectId(savedProjectId)
      const nextProject =
        initialProjects.find((project) => project.id === savedProjectId) ?? null
      setAssigneeOptions(
        createAssigneeOptionsFromProject(nextProject, currentUser)
      )

      if (!forceRefresh && savedProjectId === initialSelectedProjectId) {
        return
      }

      try {
        const mappedTodos = await fetchTodosForProject(savedProjectId)

        if (!cancelled) {
          setTodos((currentTodos) =>
            areTodoListsEqual(currentTodos, mappedTodos) ? currentTodos : mappedTodos
          )
          setHasLoadedBoardData(true)
        }
      } catch (error) {
        if (!cancelled) {
          console.error(error)
        }
      }
    }

    void loadTodosForSelectedProject()
    const handleProjectChange = () => {
      void loadTodosForSelectedProject(true)
    }

    window.addEventListener(PROJECT_CHANGE_EVENT, handleProjectChange)

    return () => {
      cancelled = true
      window.removeEventListener(PROJECT_CHANGE_EVENT, handleProjectChange)
    }
  }, [
    currentUser,
    fetchTodosForProject,
    initialProjects,
    initialSelectedProjectId,
    router,
    requestedProjectId,
  ])

  React.useEffect(() => {
    if (!selectedProjectId) {
      return
    }

    let cancelled = false
    let isSyncing = false
    let lastRefresh = 0
    let refreshFailures = 0
    let nextRefreshAt = 0

    const syncBoardData = async (mutation = false) => {
      if (
        cancelled ||
        (isSyncing && !mutation) ||
        (!tabActive && !mutation) ||
        statusSaveInFlightRef.current ||
        isMovingTodoRef.current ||
        !navigator.onLine ||
        document.hidden ||
        (!mutation && Date.now() < Math.max(nextRefreshAt, localMutationGuardUntilRef.current))
      ) {
        return
      }

      isSyncing = true
      const refresh = ++lastRefresh
      const mutationRevision = boardMutationRevisionRef.current

      try {
        const nextTodos = await fetchTodosForProject(selectedProjectId)
        if (!cancelled && refresh === lastRefresh) {
          refreshFailures = 0
          nextRefreshAt = 0
        }

        if (
          cancelled ||
          refresh !== lastRefresh ||
          statusSaveInFlightRef.current ||
          isMovingTodoRef.current ||
          mutationRevision !== boardMutationRevisionRef.current ||
          (!mutation && Date.now() < localMutationGuardUntilRef.current)
        ) {
          return
        }

        setTodos((currentTodos) =>
          areTodoListsEqual(currentTodos, nextTodos) ? currentTodos : nextTodos
        )
      } catch {
        if (!cancelled && refresh === lastRefresh) {
          refreshFailures += 1
          nextRefreshAt = Date.now() + Math.min(60_000, BOARD_REALTIME_REFRESH_INTERVAL_MS * 2 ** Math.min(refreshFailures, 4))
          if (refreshFailures === 1) console.warn("Board refresh unavailable. Showing the last loaded data.")
        }
      } finally {
        if (refresh === lastRefresh) isSyncing = false
      }
    }

    const unsubscribe = subscribeWorkspaceTasks(selectedProjectId, () => void syncBoardData(true), ["/dashboard/board", "/coordinator/board"])
    const intervalId = window.setInterval(
      () => void syncBoardData(),
      BOARD_REALTIME_REFRESH_INTERVAL_MS
    )
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void syncBoardData()
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    const handleOnline = () => {
      nextRefreshAt = 0
      void syncBoardData()
    }
    window.addEventListener("online", handleOnline)

    return () => {
      cancelled = true
      unsubscribe()
      window.clearInterval(intervalId)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      window.removeEventListener("online", handleOnline)
    }
  }, [fetchTodosForProject, selectedProjectId, tabActive])

  const handleCreateSubtask = React.useCallback(
    async (
      parentTodo: TodoItem,
      input: {
        title: string
        description: string
        startDate?: string
        dueDate?: string
      }
    ) => {
      if (isCreatingSubtask) {
        return
      }

      const titleValidationError = validateDisplayName(input.title, "Subtask name", {
        maxLength: TASK_SPRINT_NAME_MAX_LENGTH,
      })

      if (titleValidationError) {
        setCreateSubtaskError(titleValidationError)
        throw new Error(titleValidationError)
      }

      const selectedProjectId = getSelectedDashboardProjectId()

      if (!selectedProjectId) {
        router.replace("/dashboard")
        return
      }

      try {
        setIsCreatingSubtask(true)
        setCreateSubtaskError(null)
        const response = await fetchWorkspaceTaskMutation(`/api/backlog-items/${parentTodo.id}/subtasks`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            projectId: selectedProjectId,
            title: input.title,
            description: input.description,
            startDate: input.startDate ?? null,
            dueDate: input.dueDate ?? null,
            status: "todo",
            assigneeId: null,
          }),
        })

        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as { error?: string } | null
          throw new Error(data?.error || "Failed to create subtask")
        }

        const data = (await response.json()) as { item: BacklogApiItem }

        setTodos((currentTodos) => {
          const existingSubtask = currentTodos.find(
            (todo) => todo.id === data.item.id
          )
          const currentSiblingCount = currentTodos.filter(
            (todo) =>
              todo.parentId === parentTodo.id && todo.id !== data.item.id
          ).length
          const createdSubtask: TodoItem = existingSubtask ?? {
            id: data.item.id,
            displayId: buildSubtaskDisplayId(parentTodo.displayId, currentSiblingCount + 1),
            orderIndex: data.item.orderIndex,
            parentId: parentTodo.id,
            createdByUserId: data.item.createdByUserId ?? currentUser?.id ?? null,
            createdByName: data.item.createdByName ?? currentUser?.name ?? null,
            title: data.item.title,
            description: data.item.description,
            assignee: "",
            assigneeId: data.item.assigneeId ?? null, assigneeIds: taskAssigneeIds(data.item),
            startDate: data.item.startDate ?? "",
            deadline: data.item.dueDate ?? "",
            status: isDashboardColumn(data.item.status)
              ? data.item.status
              : "todo",
            checked: data.item.checked,
            comments: data.item.commentCount ?? 0,
            links: 0,
            checklist: "0/0",
            priority: data.item.priority ?? "Medium",
          }
          const nextTodos = upsertItemsById(currentTodos, [createdSubtask])

          return nextTodos.map((todo) =>
            todo.id === parentTodo.id
              ? { ...todo, checklist: buildChecklist(nextTodos, parentTodo.id) }
              : todo
          )
        })
        setHasLoadedBoardData(true)
      } catch (error) {
        setCreateSubtaskError(
          error instanceof Error ? error.message : "Failed to create subtask"
        )
        throw error
      } finally {
        setIsCreatingSubtask(false)
      }
    },
    [buildChecklist, currentUser?.id, currentUser?.name, isCreatingSubtask, router]
  )

  const filteredTodos = React.useMemo(() => {
    const normalizedSearch = searchValue.trim().toLowerCase()

    return todos.filter((todo) => {
      if (filterValue === "subtask" && !todo.parentId) {
        return false
      }

      if (
        filterValue === "assignee" &&
        !taskAssigneeIds(todo).some((id) => currentUserAssigneeIds.has(id))
      ) {
        return false
      }

      if (!normalizedSearch) {
        return true
      }

      const searchableValues = [
        todo.title,
        todo.displayId,
        todo.description,
        todo.assignee,
      ]

      return searchableValues.some((value) =>
        value.toLowerCase().includes(normalizedSearch)
      )
    })
  }, [currentUserAssigneeIds, filterValue, searchValue, todos])

  if (workflowFailed) {
    return <div role="alert" className="flex items-center gap-3 text-sm">
      <span>Could not load this group’s workflow.</span>
      <Button type="button" variant="outline" size="sm" onClick={retryWorkflow}>Retry</Button>
    </div>
  }

  if (!hasLoadedBoardData || isWorkflowLoading) {
    return <DelayedLoading><BoardLoadingState /></DelayedLoading>
  }

  return (
    <ProjectWorkflowContext.Provider value={workflow}>
    <div className="flex w-full min-w-0 shrink-0 flex-col gap-4 md:h-full md:min-h-0 md:shrink md:overflow-hidden">
      <DashboardHeader
        breadcrumbSectionLabel={breadcrumbSectionLabel}
        boardTitle="Board"
        showFilter={currentUser?.role === "student"}
        showCreateButton={Boolean(
          currentUser &&
          !taskReadOnly &&
          currentUser.role !== "admin" &&
          currentUser.id !== "tester-coordinator"
        )}
        onProjectRootSelect={() => {
          router.push(isCoordinatorBoard ? "/coordinator" : "/dashboard")
        }}
        onProjectSelect={() => {
          router.push(onProjectBoardSelectPath)
        }}
        onBreadcrumbSectionSelect={() => {
          if (!breadcrumbSectionLabel) {
            return
          }

          router.push(onProjectBoardSelectPath)
        }}
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        filterValue={filterValue}
        onFilterChange={setFilterValue}
        onCreate={() => {
          setCreateOpen(true)
        }}
      />
      <div className="min-h-0 w-full min-w-0 flex-1 md:overflow-x-auto">
        <AlertDialog
          open={tabActive && (statusChangeError !== null)}
          onOpenChange={(open) => {
            if (!open) setStatusChangeError(null)
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Unable to move task</AlertDialogTitle>
              <AlertDialogDescription>{statusChangeError}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction>OK</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <div className="min-h-0 w-full min-w-0 md:max-w-[calc(100vw-var(--sidebar-width)-3rem)] xl:max-w-[calc(100vw-var(--sidebar-width)-4rem)] 2xl:max-w-[calc(100vw-var(--sidebar-width)-5rem)]">
          <DashboardBoard
            supportsResearchTracking={supportsResearchTracking(selectedProject)}
            todos={todos}
            visibleTodos={filteredTodos}
            openTodoId={openTaskId}
            onTaskDialogClose={() => {
              const url = new URL(window.location.href)
              if (!url.searchParams.has("taskId")) return
              url.searchParams.delete("taskId")
              // Keep deep-link cleanup on the current Board route.
              window.history.replaceState(null, "", url)
            }}
            currentUserId={currentUser?.id ?? null}
            isSavingTaskStatus={isSavingTaskStatus}
            canChangeTaskState={canChangeTaskState}
            creatorNamesById={creatorNamesById}
            canEditAssignee={canEditTaskAssignee}
            canManageOtherProjectResources={canManageProjectResources}
            canSubmitTaskResources={currentUser?.role === "student"}
            canCreateSubtasks={
              canEditTaskAssignee && !isCoordinatorBoard && currentUser?.role === "faculty"
            }
            isDragDisabled={
              !canChangeTaskState ||
              isCoordinatorBoard ||
              currentUser?.id === "tester-coordinator" ||
              isSuperAdminViewer
            }
            onStatusChange={handleStatusChange}
            onMoveTodo={handleMoveTodo}
            onAssigneeChange={handleAssigneeChange}
            onTodoUpdate={handleTodoUpdate}
            onCreateSubtask={handleCreateSubtask}
            isCreatingSubtask={isCreatingSubtask}
            createSubtaskError={createSubtaskError}
            onCreateSubtaskInputChange={() => setCreateSubtaskError(null)}
            onUpdateSubtask={handleUpdateSubtask}
            onArchiveTodo={handleArchiveTodo}
          />
        </div>
      </div>

      <CreateWorkItemDialog
        open={tabActive && (createOpen)}
        onOpenChange={(open) => {
          setCreateOpen(open)
          if (!open) {
            resetCreateForm()
          }
        }}
        title={createTitle}
        titleError={createTaskError}
        startDate={createStartDate}
        dueDate={createDueDate}
        description={createDescription}
        assigneeIds={createAssigneeIds}
        priority={createPriority}
        chapterNumber={createChapterNumber}
        requiresChapter={workflow?.requiresChapter}
        opensSurveyAfterCreate={currentUser?.role === "student"}
        supportsResearchTracking={supportsResearchTracking(selectedProject)}
        onTitleChange={(value) => {
          setCreateTaskError(null)
          setCreateTitle(value)
        }}
        onStartDateChange={setCreateStartDate}
        onDueDateChange={setCreateDueDate}
        onDescriptionChange={setCreateDescription}
        onAssigneeChange={setCreateAssigneeIds}
        onPriorityChange={setCreatePriority}
        onChapterChange={setCreateChapterNumber}
        isSubmitting={isCreatingTask}
        onAddItem={handleCreateItem}
      />

    </div>
    </ProjectWorkflowContext.Provider>
  )
}
