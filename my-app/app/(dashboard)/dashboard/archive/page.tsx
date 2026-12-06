"use client"

import { fetchClientJson, isClientDataUnavailable } from "@/lib/client-data-cache"

import { WorkspaceTabActive } from "@/components/projects/workspace-tabs"

import { fetchWorkspaceTaskMutation, subscribeWorkspaceTasks } from "@/lib/workspace-task-data"

import { WorkspaceTab } from "@/components/projects/workspace-tabs"

import { useTaskReadOnly } from "@/lib/role-context"
import * as React from "react"
import {
  ArchiveRestore,
  ChevronDown,
  Ellipsis,
  FileText,
  Filter,
  FolderKanban,
  GitFork,
  Link2,
  RotateCcw,
  Search,
} from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import {
  findDashboardProject,
  getDashboardProjectCode,
  getSelectedDashboardProjectId,
  PROJECT_CHANGE_EVENT,
} from "@/lib/projects"
import { markDashboardProjectPageSeenInSession } from "@/lib/dashboard-first-open"
import { readClientAuthSession, subscribeToAuthChange } from "@/lib/auth-client"
import type { BacklogApiItem, TodoItem } from "../types"
import {
  buildSubtaskDisplayId,
  buildTaskDisplayId,
  mapBacklogItemsToTodos,
  getInitials,
  formatDeadline,
} from "../utils"

type ArchiveFilter = "none" | "assignee"

type ArchiveItem = BacklogApiItem
type ArchivedAttachment = {
  id: string
  backlogItemId: string
  backlogItemParentId: string | null
  backlogItemSequenceNumber: number
  parentSequenceNumber: number | null
  attachmentType: "file" | "link"
  uploadedByUserId: string | null
  archivedByUserId: string | null
  fileName: string
  fileUrl: string
  fileType: string
  fileSize: number
  label: string
  uploadedAt: string
  archivedAt: string | null
}
type ArchiveTableRow =
  | { type: "item"; item: TodoItem; depth: number }
  | { type: "attachment"; item: ArchivedAttachment; depth: number }
type ArchiveGroup = {
  id: string
  label: string
  rows: ArchiveTableRow[]
}

const activeHeaderFilterItemClassName =
  "bg-[color:rgba(var(--brand-primary-rgb),0.08)] text-[var(--brand-primary-fixed)] data-[highlighted]:bg-[color:rgba(var(--brand-primary-rgb),0.12)] data-[highlighted]:text-[var(--brand-primary-fixed)] dark:bg-[color:rgba(var(--brand-primary-rgb),0.22)] dark:text-[var(--brand-link)] dark:data-[highlighted]:bg-[color:rgba(var(--brand-primary-rgb),0.28)] dark:data-[highlighted]:text-[var(--brand-link)]"

function getStartOfDay(value: Date) {
  const nextDate = new Date(value)
  nextDate.setHours(0, 0, 0, 0)
  return nextDate
}

function getArchivedGroupId(archivedAt?: string | null) {
  if (!archivedAt) {
    return "unknown"
  }

  const archivedDate = new Date(archivedAt)

  if (Number.isNaN(archivedDate.getTime())) {
    return "unknown"
  }

  const today = getStartOfDay(new Date())
  const archivedDay = getStartOfDay(archivedDate)
  const diffDays = Math.floor(
    (today.getTime() - archivedDay.getTime()) / (24 * 60 * 60 * 1000)
  )

  if (diffDays <= 0) return "today"
  if (diffDays === 1) return "yesterday"
  if (diffDays <= 7) return "last-week"
  if (diffDays <= 31) return "last-month"
  return "older"
}

function getArchiveRowArchivedAt(row: ArchiveTableRow) {
  return row.item.archivedAt
}

const archiveGroupLabels: Record<string, string> = {
  today: "Today",
  yesterday: "Yesterday",
  "last-week": "Last week",
  "last-month": "Last month",
  older: "Older",
  unknown: "Unknown date",
}

const archiveGroupOrder = [
  "today",
  "yesterday",
  "last-week",
  "last-month",
  "older",
  "unknown",
]

export default function ArchivePage() {
  return <WorkspaceTab path="/dashboard/archive"><ArchivePageContent /></WorkspaceTab>
}

function ArchivePageContent() {
  const tabActive = React.useContext(WorkspaceTabActive)
  const taskReadOnly = useTaskReadOnly()
  const [searchValue, setSearchValue] = React.useState("")
  const [filterValue, setFilterValue] = React.useState<ArchiveFilter>("none")
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  const [archiveNamesById, setArchiveNamesById] = React.useState<Record<string, string>>({})
  const [archiveItems, setArchiveItems] = React.useState<ArchiveItem[]>([])
  const [archivedAttachments, setArchivedAttachments] = React.useState<ArchivedAttachment[]>([])
  const [projectId, setProjectId] = React.useState<string | null>(null)
  const [currentUserName, setCurrentUserName] = React.useState("")
  const [currentUserId, setCurrentUserId] = React.useState("")
  const [currentUserRole, setCurrentUserRole] = React.useState("")
  const [actionError, setActionError] = React.useState<string | null>(null)
  const [pendingRestoreRow, setPendingRestoreRow] = React.useState<ArchiveTableRow | null>(null)
  const [collapsedGroupIds, setCollapsedGroupIds] = React.useState<string[]>([])
  const hasActiveFilters = filterValue !== "none"
  const activeFilterCount = hasActiveFilters ? 1 : 0

  const loadArchiveItems = React.useCallback(async (nextProjectId: string | null, refresh = false) => {
    if (!nextProjectId) {
      setArchiveItems([])
      setArchivedAttachments([])
      setArchiveNamesById({})
      return
    }

    const data = await fetchClientJson<{ items: ArchiveItem[]; attachments: ArchivedAttachment[]; namesById?: Record<string, string> }>(`/api/archive?projectId=${encodeURIComponent(nextProjectId)}`, 3500, refresh)
    if (nextProjectId !== getSelectedDashboardProjectId()) return
    setArchiveItems(data.items)
    setArchivedAttachments(data.attachments)
    setArchiveNamesById(data.namesById ?? {})
  }, [])

  React.useEffect(() => {
    const syncProject = () => {
      setProjectId(getSelectedDashboardProjectId())
    }

    const syncAuth = () => {
      const session = readClientAuthSession()?.user
      setCurrentUserName(session?.name?.trim() ?? "")
      setCurrentUserId(session?.id?.trim() ?? "")
      setCurrentUserRole(session?.role?.trim() ?? "")
    }

    syncProject()
    syncAuth()
    window.addEventListener("storage", syncProject)
    window.addEventListener(PROJECT_CHANGE_EVENT, syncProject)
    const unsubscribe = subscribeToAuthChange(syncAuth)

    return () => {
      window.removeEventListener("storage", syncProject)
      window.removeEventListener(PROJECT_CHANGE_EVENT, syncProject)
      unsubscribe()
    }
  }, [])

  React.useEffect(() => {
    if (projectId) {
      markDashboardProjectPageSeenInSession("archive", projectId)
    }
  }, [projectId])

  React.useEffect(() => {
    void loadArchiveItems(projectId).catch((error) => {
      if (isClientDataUnavailable(error)) {
        setArchiveItems([])
        setArchivedAttachments([])
        setArchiveNamesById({})
      }
      setActionError("Could not load archived items.")
    })
  }, [loadArchiveItems, projectId])

  React.useEffect(() => subscribeWorkspaceTasks(projectId, () => {
    void loadArchiveItems(projectId, true).catch((error) => console.error("Could not refresh the archive", error))
  }, ["/dashboard/archive"]), [loadArchiveItems, projectId])

  const selectedProject = React.useMemo(
    () => findDashboardProject(projectId),
    [projectId]
  )
  const projectCode = React.useMemo(
    () => getDashboardProjectCode(selectedProject),
    [selectedProject]
  )
  const todos = React.useMemo(
    () => mapBacklogItemsToTodos(archiveItems, projectCode),
    [archiveItems, projectCode]
  )
  const namesById = React.useMemo(() => {
    const next: Record<string, string> = {}
    const memberIds = selectedProject?.memberUserIds ?? []
    const memberNames = selectedProject?.members ?? []

    memberIds.forEach((id, index) => {
      if (id.trim() && memberNames[index]?.trim()) {
        next[id.trim()] = memberNames[index].trim()
      }
    })

    Object.assign(next, archiveNamesById)

    if (currentUserId && currentUserName) {
      next[currentUserId] = currentUserName
    }

    return next
  }, [archiveNamesById, currentUserId, currentUserName, selectedProject])

  const visibleItems = React.useMemo(() => {
    const normalizedSearch = searchValue.trim().toLowerCase()

    return todos.filter((item) => {
      const createdByName = namesById[item.createdByUserId ?? ""] ?? "Unknown user"
      const archivedByName = namesById[item.archivedByUserId ?? ""] ?? "Unknown user"
      const matchesSearch =
        !normalizedSearch ||
        item.displayId.toLowerCase().includes(normalizedSearch) ||
        item.title.toLowerCase().includes(normalizedSearch) ||
        createdByName.toLowerCase().includes(normalizedSearch) ||
        archivedByName.toLowerCase().includes(normalizedSearch)

      const matchesFilter =
        filterValue !== "assignee" || archivedByName === currentUserName

      return matchesSearch && matchesFilter
    })
  }, [currentUserName, filterValue, namesById, searchValue, todos])

  const visibleAttachmentItems = React.useMemo(() => {
    const normalizedSearch = searchValue.trim().toLowerCase()

    return archivedAttachments.filter((item) => {
      const createdByName = namesById[item.uploadedByUserId ?? ""] ?? "Unknown user"
      const archivedByName = namesById[item.archivedByUserId ?? ""] ?? "Unknown user"
      const displayId =
        item.backlogItemParentId && item.parentSequenceNumber
          ? buildSubtaskDisplayId(
              buildTaskDisplayId(projectCode, item.parentSequenceNumber),
              item.backlogItemSequenceNumber
            )
          : buildTaskDisplayId(projectCode, item.backlogItemSequenceNumber)
      const name = item.attachmentType === "file" ? item.fileName : item.label || item.fileUrl

      const matchesSearch =
        !normalizedSearch ||
        displayId.toLowerCase().includes(normalizedSearch) ||
        name.toLowerCase().includes(normalizedSearch) ||
        createdByName.toLowerCase().includes(normalizedSearch) ||
        archivedByName.toLowerCase().includes(normalizedSearch)

      const matchesFilter =
        filterValue !== "assignee" || archivedByName === currentUserName

      return matchesSearch && matchesFilter
    })
  }, [archivedAttachments, currentUserName, filterValue, namesById, projectCode, searchValue])

  const buildArchiveRows = React.useCallback((items: TodoItem[], attachments: ArchivedAttachment[]) => {
    const archivedItemIds = new Set(todos.map((item) => item.id))
    const topLevelItems = items
      .filter((item) => !item.parentId || !archivedItemIds.has(item.parentId))
      .map((item): ArchiveTableRow => ({ type: "item", item, depth: 0 }))
    const looseAttachments = attachments
      .filter((item) => !archivedItemIds.has(item.backlogItemId))
      .map((item): ArchiveTableRow => ({ type: "attachment", item, depth: 0 }))

    return [...topLevelItems, ...looseAttachments]
  }, [todos])
  const archiveRows = React.useMemo(
    () => buildArchiveRows(visibleItems, visibleAttachmentItems),
    [buildArchiveRows, visibleAttachmentItems, visibleItems]
  )
  const totalArchiveRows = React.useMemo(
    () => buildArchiveRows(todos, archivedAttachments),
    [archivedAttachments, buildArchiveRows, todos]
  )
  const archiveGroups = React.useMemo<ArchiveGroup[]>(() => {
    const rowsByGroup = new Map<string, ArchiveTableRow[]>()

    for (const row of archiveRows) {
      const groupId = getArchivedGroupId(getArchiveRowArchivedAt(row))
      rowsByGroup.set(groupId, [...(rowsByGroup.get(groupId) ?? []), row])
    }

    return archiveGroupOrder
      .map((groupId) => ({
        id: groupId,
        label: archiveGroupLabels[groupId] ?? groupId,
        rows: rowsByGroup.get(groupId) ?? [],
      }))
      .filter((group) => group.rows.length > 0)
  }, [archiveRows])

  const restorableRows = archiveRows.filter((row) => !taskReadOnly && (
    row.type === "item"
      ? currentUserRole === "faculty" && selectedProject?.advisers.some((name) => name.trim().toLowerCase() === currentUserName.toLowerCase()) === true
      : ["faculty", "admin"].includes(currentUserRole) || row.item.uploadedByUserId === currentUserId
  ))
  const showSelection = currentUserRole !== "" && currentUserRole !== "student"
  const columnCount = showSelection ? 8 : 6
  const allRows = restorableRows.map((row) => row.item.id)
  const selectedRows = restorableRows.filter((row) => selectedIds.includes(row.item.id))
  const [bulkRestoreOpen, setBulkRestoreOpen] = React.useState(false)
  const [restoring, setRestoring] = React.useState(false)
  const allVisibleSelected =
    allRows.length > 0 &&
    allRows.every((id) => selectedIds.includes(id))
  const someVisibleSelected =
    allRows.some((id) => selectedIds.includes(id)) && !allVisibleSelected
  const getArchiveRowTypeLabel = React.useCallback((row: ArchiveTableRow) => {
    if (row.type === "attachment") {
      return row.item.attachmentType === "link" ? "Weblink" : "Attachment"
    }

    return row.item.parentId ? "Subtask" : "Task"
  }, [])
  const toggleGroup = React.useCallback((groupId: string) => {
    setCollapsedGroupIds((current) =>
      current.includes(groupId)
        ? current.filter((id) => id !== groupId)
        : [...current, groupId]
    )
  }, [])
  const getArchiveRowIcon = React.useCallback((row: ArchiveTableRow) => {
    if (row.type === "attachment") {
      return row.item.attachmentType === "link" ? Link2 : FileText
    }

    return row.item.parentId ? GitFork : FolderKanban
  }, [])
  const renderArchiveKey = React.useCallback((row: ArchiveTableRow, displayId: string) => {
    const RowIcon = getArchiveRowIcon(row)

    return (
      <span className="inline-flex items-center gap-1.5">
        <RowIcon className="h-3.5 w-3.5 shrink-0 text-slate-600 dark:text-slate-300" />
        <span>{displayId}</span>
      </span>
    )
  }, [getArchiveRowIcon])

  const readErrorMessage = React.useCallback(async (response: Response, fallbackMessage: string) => {
    try {
      const data = (await response.json()) as { error?: string; details?: string }
      return data.details || data.error || fallbackMessage
    } catch {
      return fallbackMessage
    }
  }, [])

  const restoreRows = async (rows: ArchiveTableRow[]) => {
    if (restoring) return
    setRestoring(true)
    setActionError(null)
    const restored: string[] = []
    const failures: string[] = []

    try {
      for (const row of rows) {
        const item = row.item
        let route = `/api/backlog-items/${item.id}/restore`
        if (row.type === "attachment") {
          const attachment = row.item
          route = attachment.attachmentType === "file"
            ? `/api/backlog-items/${attachment.backlogItemId}/submissions/restore?submissionId=${encodeURIComponent(attachment.id)}`
            : `/api/backlog-items/${attachment.backlogItemId}/links/restore?linkId=${encodeURIComponent(attachment.id)}`
        }
        try {
          const response = await fetchWorkspaceTaskMutation(route, { method: "POST" })
          if (!response.ok) throw new Error(await readErrorMessage(response, "Restore failed"))
          restored.push(item.id)
        } catch (error) {
          failures.push(error instanceof Error ? error.message : "Restore failed")
        }
      }
      setSelectedIds((current) => current.filter((id) => !restored.includes(id)))
      await loadArchiveItems(projectId, true).catch(() => failures.push("Could not refresh the archive"))
      if (failures.length) setActionError(failures.join(" ? "))
    } finally {
      setRestoring(false)
    }
  }

  const handleConfirmRestore = () => {
    void restoreRows(pendingRestoreRow ? [pendingRestoreRow] : selectedRows)
    setPendingRestoreRow(null)
    setBulkRestoreOpen(false)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="font-display text-xl font-semibold tracking-tight">Archive</h1>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
          {showSelection && selectedRows.length > 0 ? (
            <button type="button" disabled={restoring} onClick={() => setBulkRestoreOpen(true)}
              className="h-8 shrink-0 rounded-md bg-primary px-3 text-xs text-primary-foreground">
              Restore selected ({selectedRows.length})
            </button>
          ) : null}
          <div className="relative min-w-0 flex-1 sm:w-[220px] sm:flex-none">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 w-full pl-8 text-xs"
              placeholder="Search"
              value={searchValue}
              onChange={(event) => setSearchValue(event.target.value)}
            />
          </div>

          {currentUserRole === "student" ? (
          <div className="flex shrink-0 items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-600 shadow-xs transition hover:bg-slate-50 hover:text-slate-900 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-300 dark:hover:bg-[var(--surface-hover)] dark:hover:text-slate-100"
                  aria-label="Filter archive items"
                  title="Filter"
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span>Filter</span>
                  {hasActiveFilters ? (
                    <span className="inline-flex min-w-5 items-center justify-center rounded bg-[color:rgba(var(--brand-primary-rgb),0.1)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--brand-primary-fixed)] dark:bg-[color:rgba(var(--brand-primary-rgb),0.22)] dark:text-[var(--brand-link)]">
                      {activeFilterCount}
                    </span>
                  ) : null}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-48 border-slate-200 bg-white text-slate-700 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-200"
              >
                <DropdownMenuItem
                  className={
                    filterValue === "assignee"
                      ? activeHeaderFilterItemClassName
                      : undefined
                  }
                  onSelect={() =>
                    setFilterValue(filterValue === "assignee" ? "none" : "assignee")
                  }
                >
                  Assign to me
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {hasActiveFilters ? (
              <button
                type="button"
                className="text-xs text-slate-500 transition hover:text-slate-900 dark:text-[var(--muted-foreground)] dark:hover:text-[var(--foreground)]"
                onClick={() => setFilterValue("none")}
              >
                Clear filters
              </button>
            ) : null}
          </div>
          ) : null}
        </div>
      </div>

      {actionError ? (
        <div className="rounded-[2px] border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
          {actionError}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-[2px] border border-slate-200 bg-white shadow-xs dark:border-[var(--border)] dark:bg-[var(--card)]">
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse">
            <thead className="border-b border-slate-200 bg-slate-50 dark:border-[var(--border)] dark:bg-[var(--card)]">
              <tr className="text-left">
                <th hidden={!showSelection} className="w-9 px-2.5 py-2">
                  <Checkbox
                    disabled={restoring || !allRows.length}
                    checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        setSelectedIds(allRows)
                        return
                      }
                      setSelectedIds([])
                    }}
                    aria-label="Select all archived items"
                  />
                </th>
                <th className="px-2 py-2 text-xs font-medium text-slate-500 dark:text-slate-400">Task ID</th>
                <th className="px-2 py-2 text-xs font-medium text-slate-500 dark:text-slate-400">Type</th>
                <th className="px-2 py-2 text-xs font-medium text-slate-500 dark:text-slate-400">Name</th>
                <th className="px-2 py-2 text-xs font-medium text-slate-500 dark:text-slate-400">Date archived</th>
                <th className="px-2 py-2 text-xs font-medium text-slate-500 dark:text-slate-400">Created by</th>
                <th className="px-2 py-2 text-xs font-medium text-slate-500 dark:text-slate-400">Archived by</th>
                <th hidden={!showSelection} className="w-11 px-2 py-2 text-right text-xs font-medium text-slate-500 dark:text-slate-400">Actions</th>
              </tr>
            </thead>
            <tbody>
              {archiveGroups.map((group) => {
                const isCollapsed = collapsedGroupIds.includes(group.id)

                return (
                  <React.Fragment key={group.id}>
                    <tr className="bg-slate-50/80 dark:bg-[var(--card)]">
                      <td colSpan={columnCount} className="px-2.5 py-2">
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 text-left text-sm font-semibold text-slate-700 transition hover:text-slate-950 dark:text-slate-200 dark:hover:text-white"
                          onClick={() => toggleGroup(group.id)}
                          aria-expanded={!isCollapsed}
                        >
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 transition-transform ${
                              isCollapsed ? "-rotate-90" : "rotate-0"
                            }`}
                          />
                          <span>
                            {group.label} ({group.rows.length})
                          </span>
                        </button>
                      </td>
                    </tr>

                    {isCollapsed
                      ? null
                      : group.rows.map((row) => {
                if (row.type === "item") {
                  const item = row.item
                  const createdByName = namesById[item.createdByUserId ?? ""] ?? "Unknown user"
                  const archivedByName = namesById[item.archivedByUserId ?? ""] ?? "Unknown user"
                  const isSelected = selectedIds.includes(item.id)
                  const canRestoreTask = allRows.includes(item.id)

                  return (
                    <tr
                      key={item.id}
                      className="border-b border-slate-200 transition hover:bg-slate-50 dark:border-[var(--border)] dark:hover:bg-[var(--surface-hover)]"
                    >
                      <td hidden={!showSelection} className="px-2.5 py-2 align-middle">
                        <Checkbox
                          disabled={restoring || !allRows.includes(item.id)}
                          checked={isSelected}
                          onCheckedChange={(checked) => {
                            setSelectedIds((current) =>
                              checked
                                ? [...current, item.id]
                                : current.filter((id) => id !== item.id)
                            )
                          }}
                          aria-label={`Select ${item.displayId}`}
                        />
                      </td>
                      <td
                        className="px-2 py-2 align-middle text-sm font-semibold text-slate-900 dark:text-slate-100"
                        style={{ paddingLeft: `${0.75 + row.depth * 1.25}rem` }}
                      >
                        {renderArchiveKey(row, item.displayId)}
                      </td>
                      <td className="px-2 py-2 align-middle">
                        <span className="inline-flex rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-[var(--surface-hover)] dark:text-slate-300">
                          {getArchiveRowTypeLabel(row)}
                        </span>
                      </td>
                      <td className="max-w-[220px] px-2 py-2 align-middle text-sm text-slate-700 dark:text-slate-200">
                        <div className="flex min-w-0 items-center gap-2">
                          {row.depth > 0 ? (
                            <span className="h-px w-4 bg-slate-300 dark:bg-[var(--input)]" aria-hidden="true" />
                          ) : null}
                          <span className="truncate whitespace-nowrap" title={item.title}>
                            {item.title}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-2 align-middle">
                        <span className="inline-flex rounded-md border border-slate-300 px-1.5 py-0.5 text-xs text-slate-700 dark:border-[var(--input)] dark:text-slate-200">
                          {item.archivedAt ? formatDeadline(item.archivedAt) : "-"}
                        </span>
                      </td>
                      <td className="px-2 py-2 align-middle">
                        <div className="flex items-center gap-2">
                          <Avatar name={createdByName} userId={item.createdByUserId} size="sm">
                            <AvatarFallback>{getInitials(createdByName)}</AvatarFallback>
                          </Avatar>
                          <span className="text-sm text-slate-700 dark:text-slate-200">
                            {createdByName}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-2 align-middle">
                        <div className="flex items-center gap-2">
                          <Avatar name={archivedByName} userId={item.archivedByUserId} size="sm">
                            <AvatarFallback>{getInitials(archivedByName)}</AvatarFallback>
                          </Avatar>
                          <span className="text-sm text-slate-700 dark:text-slate-200">
                            {archivedByName}
                          </span>
                        </div>
                      </td>
                      <td hidden={!showSelection} className="px-2 py-2 align-middle text-right">
                        {canRestoreTask ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[var(--surface-hover)] dark:hover:text-slate-100"
                                aria-label={`Open actions for ${item.displayId}`}
                                title="Actions"
                            >
                                <Ellipsis className="h-4 w-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              className="w-36 border-slate-200 bg-white text-slate-700 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-200"
                            >
                              <DropdownMenuItem onSelect={() => setPendingRestoreRow(row)}>
                                <RotateCcw className="h-4 w-4" />
                                Restore
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </td>
                    </tr>
                  )
                }

                const item = row.item
                const createdByName = namesById[item.uploadedByUserId ?? ""] ?? "Unknown user"
                const archivedByName = namesById[item.archivedByUserId ?? ""] ?? "Unknown user"
                const isSelected = selectedIds.includes(item.id)
                const canManageAttachment = allRows.includes(item.id)
                const displayId =
                  item.backlogItemParentId && item.parentSequenceNumber
                    ? buildSubtaskDisplayId(
                        buildTaskDisplayId(projectCode, item.parentSequenceNumber),
                        item.backlogItemSequenceNumber
                      )
                    : buildTaskDisplayId(projectCode, item.backlogItemSequenceNumber)
                const resourceName =
                  item.attachmentType === "file" ? item.fileName : item.label || item.fileUrl

                return (
                  <tr
                    key={item.id}
                    className="border-b border-slate-200 transition hover:bg-slate-50 dark:border-[var(--border)] dark:hover:bg-[var(--surface-hover)]"
                  >
                    <td hidden={!showSelection} className="px-2.5 py-2 align-middle">
                      <Checkbox
                        disabled={restoring || !allRows.includes(item.id)}
                          checked={isSelected}
                        onCheckedChange={(checked) => {
                          setSelectedIds((current) =>
                            checked ? [...current, item.id] : current.filter((id) => id !== item.id)
                          )
                        }}
                        aria-label={`Select ${displayId}`}
                      />
                    </td>
                    <td
                      className="px-2 py-2 align-middle text-sm font-semibold text-slate-900 dark:text-slate-100"
                      style={{ paddingLeft: `${0.75 + row.depth * 1.25}rem` }}
                    >
                      {renderArchiveKey(row, displayId)}
                    </td>
                    <td className="px-2 py-2 align-middle">
                      <span className="inline-flex rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-[var(--surface-hover)] dark:text-slate-300">
                        {getArchiveRowTypeLabel(row)}
                      </span>
                    </td>
                    <td className="max-w-[220px] px-2 py-2 align-middle text-sm text-slate-700 dark:text-slate-200">
                      <div className="flex min-w-0 items-center gap-2">
                        {row.depth > 0 ? (
                          <span className="h-px w-4 bg-slate-300 dark:bg-[var(--input)]" aria-hidden="true" />
                        ) : null}
                        <span className="truncate whitespace-nowrap" title={resourceName}>
                          {resourceName}
                        </span>
                      </div>
                    </td>
                    <td className="px-2 py-2 align-middle">
                      <span className="inline-flex rounded-md border border-slate-300 px-1.5 py-0.5 text-xs text-slate-700 dark:border-[var(--input)] dark:text-slate-200">
                        {item.archivedAt ? formatDeadline(item.archivedAt) : "-"}
                      </span>
                    </td>
                    <td className="px-2 py-2 align-middle">
                      <div className="flex items-center gap-2">
                        <Avatar name={createdByName} userId={item.uploadedByUserId} size="sm">
                          <AvatarFallback>{getInitials(createdByName)}</AvatarFallback>
                        </Avatar>
                        <span className="text-sm text-slate-700 dark:text-slate-200">
                          {createdByName}
                        </span>
                      </div>
                    </td>
                    <td className="px-2 py-2 align-middle">
                      <div className="flex items-center gap-2">
                        <Avatar name={archivedByName} userId={item.archivedByUserId} size="sm">
                          <AvatarFallback>{getInitials(archivedByName)}</AvatarFallback>
                        </Avatar>
                        <span className="text-sm text-slate-700 dark:text-slate-200">
                          {archivedByName}
                        </span>
                      </div>
                    </td>
                    <td hidden={!showSelection} className="px-2 py-2 align-middle text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[var(--surface-hover)] dark:hover:text-slate-100"
                            aria-label={`Open actions for ${displayId}`}
                            title="Actions"
                          >
                            <Ellipsis className="h-4 w-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          className="w-36 border-slate-200 bg-white text-slate-700 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-200"
                        >
                          <DropdownMenuItem
                            disabled={!canManageAttachment}
                            onSelect={() => setPendingRestoreRow(row)}
                          >
                            <RotateCcw className="h-4 w-4" />
                            Restore
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                )
              })}
                  </React.Fragment>
                )
              })}
              {archiveRows.length === 0 ? (
                <tr>
                  <td colSpan={columnCount} className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No archived items match your search or filter.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-200 px-4 py-2 text-center text-sm text-slate-500 dark:border-[var(--border)] dark:text-slate-400">
          {archiveRows.length} of {totalArchiveRows.length}
        </div>
      </div>

      <AlertDialog
        open={tabActive && (pendingRestoreRow !== null || bulkRestoreOpen)}
        onOpenChange={(open) => {
          if (!open) {
            setPendingRestoreRow(null)
            setBulkRestoreOpen(false)
          }
        }}
      >
        <AlertDialogContent className="max-w-sm border-slate-200 bg-white text-slate-950 shadow-2xl dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100">
          <AlertDialogHeader className="place-items-start text-left">
            <AlertDialogTitle className="flex items-center gap-3 text-xl font-semibold leading-tight text-slate-950 dark:text-slate-100">
              <ArchiveRestore className="h-5 w-5 shrink-0 text-[var(--brand-primary-fixed)] dark:text-amber-400" />
              {bulkRestoreOpen ? `Restore ${selectedRows.length} selected items?` : "Restore this work item?"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-slate-600 dark:text-slate-200">
              Restored items will return to the project
              {pendingRestoreRow?.type === "item" && !pendingRestoreRow.item.parentId
                ? ", including subtasks,"
                : ""}
              {"."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              className="border-transparent bg-transparent text-slate-500 shadow-none hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-transparent dark:hover:text-white"
              onClick={() => setPendingRestoreRow(null)}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-[var(--brand-primary-fixed)] text-white hover:bg-[var(--brand-hover)] dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300"
              onClick={() => void handleConfirmRestore()}
            >
              Restore
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
