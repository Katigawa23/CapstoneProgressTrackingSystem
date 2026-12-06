"use client"

import { WorkspaceTab, WorkspaceTabActive } from "@/components/projects/workspace-tabs"
import { DelayedLoading } from "@/components/ui/delayed-loading"
import { fetchClientJson, invalidateClientData, isClientDataUnavailable, readClientData } from "@/lib/client-data-cache"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import {
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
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
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { AdviserPanel } from "./adviser-panel"
import { MembersLoadingSkeleton } from "./members-loading-skeleton"
import { readClientAuthSession, subscribeToAuthChange } from "@/lib/auth-client"
import { markDashboardProjectPageSeenInSession } from "@/lib/dashboard-first-open"
import {
  findDashboardProject,
  getDashboardProjects,
  getSelectedDashboardProjectId,
  PROJECT_CHANGE_EVENT,
  PROJECTS_CHANGE_EVENT,
  refreshDashboardProjects,
} from "@/lib/projects"
import { getInitials } from "../utils"
import { canCreateProject, isUserRole } from "@/lib/rbac"

type ProjectMember = {
  userId: string
  profilePhoto?: string | null
  name: string
  email: string
  role: "student" | "faculty" | "admin"
  projectRole: string
  canCreateSprint: boolean
  isOwner: boolean
}

type RegisteredUserOption = {
  id: string
  email: string
  name: string
  role: string
}

export default function MembersPage() {
  return (
    <WorkspaceTab path="/dashboard/members">
      <React.Suspense fallback={<DelayedLoading><MembersLoadingSkeleton /></DelayedLoading>}>
        <MembersPageContent />
      </React.Suspense>
    </WorkspaceTab>
  )
}

function MembersPageContent() {
  const tabActive = React.useContext(WorkspaceTabActive)
  const activeTab = useSearchParams().get("tab") === "adviser" ? "adviser" : "members"
  const [projectId, setProjectId] = React.useState<string | null>(null)
  const [selectedProject, setSelectedProject] = React.useState<ReturnType<typeof findDashboardProject>>()
  const [currentUserId, setCurrentUserId] = React.useState("")
  const [currentUserRole, setCurrentUserRole] = React.useState("")
  const [members, setMembers] = React.useState<ProjectMember[]>([])
  const [searchValue, setSearchValue] = React.useState("")
  const [addSearchValue, setAddSearchValue] = React.useState("")
  const [memberOptions, setMemberOptions] = React.useState<RegisteredUserOption[]>([])
  const [isMemberOptionsOpen, setIsMemberOptionsOpen] = React.useState(false)
  const [isLoadingMemberOptions, setIsLoadingMemberOptions] = React.useState(false)
  const [isLoading, setIsLoading] = React.useState(true)
  const [savingMemberIds, setSavingMemberIds] = React.useState<string[]>([])
  const [pendingRemoveMember, setPendingRemoveMember] =
    React.useState<ProjectMember | null>(null)
  const [pendingAddMember, setPendingAddMember] = React.useState<{
    member: RegisteredUserOption
    currentGroupName: string | null
    requiresTransfer: boolean
  } | null>(null)
  const [actionError, setActionError] = React.useState<string | null>(null)
  const [roleEdit, setRoleEdit] = React.useState<{ projectId: string; userId: string; label: string } | null>(null)
  const [roleError, setRoleError] = React.useState("")
  const [isSavingRole, setIsSavingRole] = React.useState(false)
  const latestMemberRequestId = React.useRef(0)
  const memberAddsInFlight = React.useRef(new Set<string>())

  React.useEffect(() => {
    const syncProject = () => {
      const id = getSelectedDashboardProjectId()
      setProjectId(id)
      setSelectedProject(findDashboardProject(id))
    }
    const syncAuth = () => {
      const session = readClientAuthSession()?.user
      setCurrentUserId(session?.id?.trim() ?? "")
      setCurrentUserRole(session?.role?.trim() ?? "")
    }

    syncProject()
    syncAuth()
    window.addEventListener("storage", syncProject)
    window.addEventListener(PROJECT_CHANGE_EVENT, syncProject)
    window.addEventListener(PROJECTS_CHANGE_EVENT, syncProject)
    const unsubscribe = subscribeToAuthChange(syncAuth)

    return () => {
      window.removeEventListener("storage", syncProject)
      window.removeEventListener(PROJECT_CHANGE_EVENT, syncProject)
      window.removeEventListener(PROJECTS_CHANGE_EVENT, syncProject)
      unsubscribe()
    }
  }, [])

  React.useEffect(() => {
    if (projectId) {
      markDashboardProjectPageSeenInSession("members", projectId)
    }
  }, [projectId])

  const canManageMembers =
    isUserRole(currentUserRole) && canCreateProject(currentUserRole, currentUserId)

  const memberListUrl = projectId ? `/api/projects/${encodeURIComponent(projectId)}/members` : null
  const loadedMemberList = React.useRef<string | null>(null)
  const memberListRevision = React.useRef(0)
  React.useEffect(() => {
    if (!projectId) {
      setMembers([])
      setIsLoading(false)
      return
    }
    if (!tabActive || !memberListUrl) return

    let active = true
    const revision = memberListRevision.current
    const cached = readClientData<{ members: ProjectMember[] }>(memberListUrl)
    if (cached) {
      loadedMemberList.current = memberListUrl
      setMembers(cached.members)
    }
    const hasData = loadedMemberList.current === memberListUrl
    if (!hasData) setMembers([])
    setIsLoading(!hasData)
    setActionError(null)

    void fetchClientJson<{ members: ProjectMember[] }>(memberListUrl, 10_000).then((data) => {
      if (active && revision === memberListRevision.current) {
        loadedMemberList.current = memberListUrl
        setMembers(data.members)
      }
    }).catch((error) => {
      if (active && revision === memberListRevision.current) {
        if (isClientDataUnavailable(error)) {
          loadedMemberList.current = null
          setMembers([])
        }
        setActionError("Failed to load project members.")
      }
    }).finally(() => { if (active) setIsLoading(false) })
    return () => { active = false }
  }, [memberListUrl, projectId, tabActive])

  const visibleMembers = React.useMemo(() => {
    const normalizedSearch = searchValue.trim().toLowerCase()

    if (!normalizedSearch) {
      return members
    }

    return members.filter((member) =>
      [
        member.name,
        member.email,
        member.projectRole,
      ].some((value) => value.toLowerCase().includes(normalizedSearch))
    )
  }, [members, searchValue])
  const addableMemberOptions = React.useMemo(() => {
    const existingUserIds = new Set(members.map((member) => member.userId))

    return memberOptions.filter(
      (member) =>
        member.role !== "faculty" &&
        member.role !== "admin" &&
        !existingUserIds.has(member.id)
    )
  }, [memberOptions, members])

  React.useEffect(() => {
    if (!canManageMembers || !isMemberOptionsOpen) {
      setMemberOptions([])
      return
    }

    const controller = new AbortController()
    const requestId = latestMemberRequestId.current + 1
    latestMemberRequestId.current = requestId
    const timeoutId = window.setTimeout(async () => {
      try {
        setIsLoadingMemberOptions(true)
        const response = await fetch(
          `/api/registered-users?q=${encodeURIComponent(addSearchValue.trim())}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        )

        if (!response.ok) {
          throw new Error("Failed to load registered users")
        }

        const data = (await response.json()) as { users?: RegisteredUserOption[] }

        if (latestMemberRequestId.current === requestId) {
          setMemberOptions(Array.isArray(data.users) ? data.users : [])
        }
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          console.error("Failed to load registered users", error)
          if (latestMemberRequestId.current === requestId) {
            setMemberOptions([])
          }
        }
      } finally {
        if (latestMemberRequestId.current === requestId) {
          setIsLoadingMemberOptions(false)
        }
      }
    }, 180)

    return () => {
      controller.abort()
      window.clearTimeout(timeoutId)
    }
  }, [addSearchValue, canManageMembers, isMemberOptionsOpen])

  const addMember = React.useCallback(
    async (member: RegisteredUserOption, transferApproved = false) => {
      if (!projectId || !canManageMembers || memberAddsInFlight.current.has(member.id)) {
        return
      }

      memberAddsInFlight.current.add(member.id)
      setSavingMemberIds((current) => [...new Set([...current, member.id])])
      setActionError(null)

      try {
        const response = await fetch(`/api/projects/${projectId}/members`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ userId: member.id, transferApproved }),
        })

        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as
            | { error?: string; code?: string }
            | null
          if (response.status === 409 && data?.code === "STUDENT_ALREADY_ASSIGNED" && !transferApproved) {
            setPendingAddMember({ member, currentGroupName: null, requiresTransfer: true })
            return
          }
          setActionError(data?.error || "Failed to add member")
          return
        }

        const data = (await response.json()) as { member: ProjectMember }
        memberListRevision.current++
        loadedMemberList.current = memberListUrl
        if (memberListUrl) invalidateClientData(memberListUrl)
        setMembers((current) =>
          current.some((currentMember) => currentMember.userId === data.member.userId)
            ? current
            : [...current, data.member]
        )
        setAddSearchValue("")
        setIsMemberOptionsOpen(false)
        await refreshDashboardProjects().catch(() => undefined)
      } catch (error) {
        setActionError(error instanceof Error ? error.message : "Failed to add member.")
      } finally {
        memberAddsInFlight.current.delete(member.id)
        setSavingMemberIds((current) =>
          current.filter((memberId) => memberId !== member.id)
        )
      }
    },
    [canManageMembers, memberListUrl, projectId]
  )

  const removeMember = React.useCallback(
    async (member: ProjectMember) => {
      if (!projectId || !canManageMembers || member.isOwner) {
        return
      }

      setSavingMemberIds((current) => [...new Set([...current, member.userId])])
      setActionError(null)

      try {
        const response = await fetch(
          `/api/projects/${projectId}/members?userId=${encodeURIComponent(member.userId)}`,
          {
            method: "DELETE",
          }
        )

        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as
            | { error?: string }
            | null
          throw new Error(data?.error || "Failed to remove member")
        }

        memberListRevision.current++
        loadedMemberList.current = memberListUrl
        if (memberListUrl) invalidateClientData(memberListUrl)
        setMembers((current) =>
          current.filter((currentMember) => currentMember.userId !== member.userId)
        )
        await refreshDashboardProjects().catch(() => undefined)
      } catch (error) {
        console.error(error)
        setActionError(
          error instanceof Error ? error.message : "Failed to remove member."
        )
      } finally {
        setSavingMemberIds((current) =>
          current.filter((memberId) => memberId !== member.userId)
        )
      }
    },
    [canManageMembers, memberListUrl, projectId]
  )

  async function saveProjectRole(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!roleEdit || roleEdit.projectId !== projectId || roleEdit.userId !== currentUserId || isSavingRole) return
    setIsSavingRole(true)
    setRoleError("")
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(roleEdit.projectId)}/members`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: roleEdit.userId, projectRole: roleEdit.label }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? "Could not save your project role.")
      memberListRevision.current++
      invalidateClientData(`/api/projects/${encodeURIComponent(roleEdit.projectId)}/members`)
      if (getSelectedDashboardProjectId() === roleEdit.projectId && readClientAuthSession()?.user.id === roleEdit.userId) {
        setMembers((current) => current.map((member) => member.userId === roleEdit.userId
          ? { ...member, projectRole: data.projectRole }
          : member))
      }
      setRoleEdit(null)
    } catch (error) {
      setRoleError(error instanceof Error ? error.message : "Could not save your project role.")
    } finally {
      setIsSavingRole(false)
    }
  }

  return (
    <div className="space-y-4 px-2 py-1 sm:px-4">
      <h1 className="font-display text-xl font-semibold tracking-tight text-slate-950 dark:text-slate-100">
        Members
      </h1>
      <Tabs value={activeTab} onValueChange={(value) => {
        const url = new URL(window.location.href)
        if (value === "adviser") url.searchParams.set("tab", "adviser")
        else url.searchParams.delete("tab")
        window.history.replaceState(null, "", url)
      }}>
        <TabsList variant="line" aria-label="Project members">
          <TabsTrigger value="members">Student</TabsTrigger>
          <TabsTrigger value="adviser">Adviser</TabsTrigger>
        </TabsList>
        <TabsContent value="adviser" className="pt-3">
          <AdviserPanel selectedProject={selectedProject} />
        </TabsContent>
        <TabsContent value="members" forceMount className="space-y-4 pt-3 data-[state=inactive]:hidden">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {selectedProject
                  ? `View members and manage project access for ${selectedProject.name}.`
                  : "Select a project to view its members."}
              </p>
              {selectedProject?.researchApproach ? (
                <p className="mt-1 text-xs text-muted-foreground">Research approach · {selectedProject.researchApproach}</p>
              ) : null}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchValue}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="Search"
                className="h-9 rounded-[8px] border-slate-200 bg-white pl-9 text-xs shadow-sm dark:border-[var(--border)] dark:bg-[var(--background)]"
              />
            </div>
          </div>


          {actionError ? (
            <div className="rounded-[2px] border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
              {actionError}
            </div>
          ) : null}

          {canManageMembers ? (
            <div className="relative max-w-sm">
              <div className="relative">
                <Plus className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={addSearchValue}
                  onChange={(event) => {
                    setAddSearchValue(event.target.value)
                    setIsMemberOptionsOpen(true)
                  }}
                  onFocus={() => setIsMemberOptionsOpen(true)}
                  placeholder="Add student member"
                  className="h-8 rounded-[6px] border-slate-200 bg-white pl-9 text-xs shadow-sm dark:border-[var(--border)] dark:bg-[var(--background)]"
                />
              </div>

              {isMemberOptionsOpen ? (
                <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-[6px] border border-slate-200 bg-white p-1 shadow-lg dark:border-[var(--border)] dark:bg-[var(--background)]">
                  {isLoadingMemberOptions ? (
                    <div className="flex items-center justify-center gap-2 px-3 py-5 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading students...
                    </div>
                  ) : addableMemberOptions.length > 0 ? (
                    <div className="max-h-56 overflow-y-auto">
                      {addableMemberOptions.map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          className="flex w-full items-center gap-2 rounded-[5px] px-2 py-2 text-left transition hover:bg-slate-50 dark:hover:bg-[var(--card)]"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            const currentGroup = getDashboardProjects().find(
                              (project) =>
                                !project.completedAt && project.id !== projectId &&
                                project.memberUserIds.includes(member.id)
                            )
                            setPendingAddMember({
                              member,
                              currentGroupName: currentGroup?.name ?? null,
                              requiresTransfer: Boolean(currentGroup),
                            })
                            setIsMemberOptionsOpen(false)
                          }}
                        >
                          <Avatar name={member.name} className="h-7 w-7">
                            <AvatarFallback className="text-[10px]">
                              {getInitials(member.name) || <UserRound className="h-3.5 w-3.5" />}
                            </AvatarFallback>
                          </Avatar>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                              {member.name}
                            </span>
                            <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                              {member.email}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="px-3 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                      No student members found.
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="overflow-hidden rounded-[6px] border border-slate-200 bg-white shadow-sm dark:border-[var(--card)] dark:bg-[var(--card)]">
            <div className="max-w-full overflow-x-auto" role="region" aria-label="Project members table" tabIndex={0}>
              <table className="w-full min-w-[24rem] table-fixed border-collapse">
                <thead className="border-b border-slate-200 bg-slate-50 dark:border-[var(--card)] dark:bg-[var(--background)]">
                  <tr className="text-left">
                    <th className="w-[48%] px-4 py-2 text-[11px] font-semibold text-slate-600 dark:text-slate-200">
                      Name
                    </th>
                    <th className="w-[24%] px-3 py-2 text-[11px] font-semibold text-slate-600 dark:text-slate-200">
                      Role
                    </th>
                    <th className="w-[28%] px-3 py-2 text-right text-[11px] font-semibold text-slate-600 dark:text-slate-200">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[var(--card)]">
                  {isLoading ? (
                    <tr>
                      <td colSpan={3} className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-2">
                          <DelayedLoading><span role="status" className="inline-flex items-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin" /> Loading members…
                          </span></DelayedLoading>
                        </span>
                      </td>
                    </tr>
                  ) : visibleMembers.length > 0 ? (
                    visibleMembers.map((member) => {
                      const isSaving = savingMemberIds.includes(member.userId)
                      const canEditMember = canManageMembers && !member.isOwner && !isSaving
                      const displayedProjectRole = member.projectRole.trim() || "No role set"

                      return (
                        <tr
                          key={member.userId}
                          className="transition hover:bg-slate-50 dark:hover:bg-[var(--card)]"
                        >
                          <td className="px-4 py-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <Avatar name={member.name} className="h-7 w-7">
                                {member.profilePhoto && (
                                  <AvatarImage src={member.profilePhoto} alt="" className="object-cover" />
                                )}
                                <AvatarFallback className="bg-emerald-500 text-[10px] font-semibold text-white dark:bg-emerald-500">
                                  {getInitials(member.name) || <UserRound className="h-4 w-4" />}
                                </AvatarFallback>
                              </Avatar>
                              <div className="min-w-0">
                                <div className="flex min-w-0 items-center gap-2">
                                  <p className="truncate text-xs font-medium text-slate-950 dark:text-slate-100">
                                    {member.name}
                                  </p>
                                </div>
                                {member.email ? (
                                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                                    {member.email}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <span className="text-xs text-slate-600 dark:text-slate-300">{displayedProjectRole}</span>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center justify-end gap-1.5">
                              {projectId && currentUserRole === "student" && currentUserId === member.userId ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-7"
                                  aria-label="Edit your project role"
                                  title="Edit project role"
                                  disabled={isSavingRole}
                                  onClick={() => {
                                    setRoleError("")
                                    setRoleEdit({ projectId, userId: member.userId, label: member.projectRole })
                                  }}
                                >
                                  <Pencil aria-hidden="true" className="size-3.5" />
                                </Button>
                              ) : null}
                              {isSaving ? (
                                <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                              ) : null}
                              {canManageMembers ? (
                                <button
                                  type="button"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] text-red-500 transition hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-red-500/10 dark:hover:text-red-300"
                                  disabled={!canEditMember}
                                  onClick={() => setPendingRemoveMember(member)}
                                  aria-label={`Remove ${member.name}`}
                                  title="Remove member"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  ) : (
                    <tr>
                      <td colSpan={3} className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                        No members found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <AlertDialog
            open={tabActive && (pendingAddMember !== null)}
            onOpenChange={(open) => {
              if (!open) setPendingAddMember(null)
            }}
          >
            <AlertDialogContent className="max-w-md rounded-[2px] border-slate-200 bg-white text-slate-950 shadow-2xl dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100">
              <AlertDialogHeader className="text-left">
                <AlertDialogTitle>
                  {pendingAddMember?.requiresTransfer ? "Transfer student?" : "Add student?"}
                </AlertDialogTitle>
                <AlertDialogDescription className="space-y-2 text-slate-600 dark:text-slate-300">
                  {pendingAddMember?.requiresTransfer ? (
                    <>
                      <span className="block">
                        This student is already assigned to another group. Do you want to transfer them to this group?
                      </span>
                      {pendingAddMember.currentGroupName ? <span className="block font-medium text-slate-900 dark:text-slate-100">
                        {pendingAddMember.member.name} is currently in {pendingAddMember.currentGroupName}.
                      </span> : <span className="block font-medium text-slate-900 dark:text-slate-100">
                        {pendingAddMember.member.name} has an existing group assignment. Confirm to move this student to the selected group.
                      </span>}
                    </>
                  ) : (
                    "Are you sure you want to add this student to the group?"
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    if (pendingAddMember) {
                      void addMember(
                        pendingAddMember.member,
                        pendingAddMember.requiresTransfer
                      )
                    }
                    setPendingAddMember(null)
                  }}
                  style={{
                    backgroundColor: "var(--brand-primary-fixed)",
                    color: "var(--brand-primary-fixed-foreground)",
                  }}
                >
                  {pendingAddMember?.requiresTransfer ? "Transfer Student" : "Add Student"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog
            open={tabActive && (pendingRemoveMember !== null)}
            onOpenChange={(open) => {
              if (!open) {
                setPendingRemoveMember(null)
              }
            }}
          >
            <AlertDialogContent className="border-slate-200 bg-white text-slate-950 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100">
              <AlertDialogHeader>
                <AlertDialogTitle>Remove this member?</AlertDialogTitle>
                <AlertDialogDescription className="text-slate-600 dark:text-slate-300">
                  This member will be removed from the project and will no longer be
                  able to access this project workspace.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-red-600 text-white hover:bg-red-700"
                  onClick={() => {
                    if (pendingRemoveMember) {
                      void removeMember(pendingRemoveMember)
                    }
                    setPendingRemoveMember(null)
                  }}
                >
                  Remove member
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </TabsContent>
      </Tabs>
      <Dialog
        open={Boolean(tabActive && activeTab === "members" && roleEdit && roleEdit.projectId === projectId && roleEdit.userId === currentUserId)}
        onOpenChange={(open) => { if (!open && !isSavingRole) setRoleEdit(null) }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit project role</DialogTitle>
            <DialogDescription>Enter your role in this group, such as Researcher or Developer. Leave it blank to clear it.</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveProjectRole} className="space-y-4">
            <label className="block space-y-1.5 text-sm">
              <span>Project role</span>
              <Input maxLength={40} value={roleEdit?.label ?? ""} disabled={isSavingRole} onChange={(event) => {
                const label = event.target.value
                setRoleEdit((current) => current ? { ...current, label } : current)
              }} />
            </label>
            {roleError ? <p role="alert" className="text-sm text-destructive">{roleError}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={isSavingRole} onClick={() => setRoleEdit(null)}>Cancel</Button>
              <Button type="submit" disabled={isSavingRole}>{isSavingRole ? "Saving…" : "Save role"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
