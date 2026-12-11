"use client"

import { ProjectSyTerm } from "@/components/projects/project-sy-term"
import * as React from "react"
import Link from "next/link"
import {
  Archive,
  MoreHorizontal,
  Search,
  Star,
} from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { ProjectMonogram } from "@/components/projects/project-monogram"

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
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useRouter } from "next/navigation"
import {
  type DashboardProject,
  type DashboardProjectAccessRecord,
  PROJECT_CHANGE_EVENT,
  PROJECTS_CHANGE_EVENT,
  cacheDashboardProjects,
  getDashboardProjectAccessRecords,
  getDashboardProjects,
  setDashboardProject,
  setDashboardProjectStarred,
} from "@/lib/projects"
import {
  markDashboardHomeSeenInSession,
} from "@/lib/dashboard-first-open"
import {
  readClientAuthSession,
  subscribeToAuthChange,
  type AuthenticatedUser,
} from "@/lib/auth-client"
import {
  formatTrustedDate,
  getTrustedCurrentYear,
  getTrustedNowDate,
} from "@/lib/trusted-time"
import { canCreateProject as canCreateProjectForRole, isUserRole } from "@/lib/rbac"
import { writeDashboardHomeState } from "@/lib/dashboard-home-state"
import type { BacklogApiItem } from "./types"
import { StudentTodo } from "./components/student-todo"
import { projectTypeKey } from "@/lib/admin-project-filters"
import { useAdminProjectFilters, type AdminProjectFilters } from "./use-admin-project-filters"

type DashboardPageClientProps = {
  adminFilters?: AdminProjectFilters
  initialProjects: DashboardProject[]
  initialActivities: Array<
    BacklogApiItem & {
      projectName: string
      projectType: string
      projectMembers: string[]
    }
  >
}

type RecentProjectEntry = {
  project: DashboardProject
  accessedAt?: string
}

export function DashboardPageClient({
  initialProjects,
  initialActivities,
  adminFilters,
}: DashboardPageClientProps) {
  const router = useRouter()
  const [hasHydrated, setHasHydrated] = React.useState(false)
  const [projects, setProjects] = React.useState<DashboardProject[]>(initialProjects)
  const [projectAccessRecords, setProjectAccessRecords] = React.useState<DashboardProjectAccessRecord[]>([])
  const [currentUser, setCurrentUser] = React.useState<AuthenticatedUser | null>(null)
  const [pendingArchiveProject, setPendingArchiveProject] = React.useState<DashboardProject | null>(null)
  const [projectSearch, setProjectSearch] = React.useState("")
  const filters = useAdminProjectFilters(adminFilters)
  const canSearchProjects =
    Boolean(adminFilters) || currentUser?.role === "faculty" ||
    currentUser?.id === "tester-coordinator" ||
    currentUser?.id === "tester-admin"
  const canCreateProject =
    currentUser?.role && isUserRole(currentUser.role)
      ? canCreateProjectForRole(currentUser.role, currentUser.id)
      : false

  const getMemberInitials = React.useCallback((name: string) => {
    return name
      .split(" ")
      .map((part) => part[0] ?? "")
      .join("")
      .slice(0, 2)
      .toUpperCase()
  }, [])

  const getProjectTypeCode = React.useCallback((projectType: string) => {
    const words = projectType
      .trim()
      .toUpperCase()
      .split(/[^A-Z0-9]+/)
      .filter(Boolean)

    if (words.length >= 2) {
      return `${words[0][0] ?? "P"}${words[1][0] ?? "J"}`
    }

    const normalized = words[0] ?? ""

    if (!normalized) {
      return "PJ"
    }

    const consonant = normalized
      .slice(1)
      .split("")
      .find((character) => !"AEIOU".includes(character))

    const fallback = normalized[1] ?? "X"

    return `${normalized[0]}${consonant ?? fallback}`.slice(0, 2)
  }, [])

  const getProjectDisplayId = React.useCallback((projectType: string, index: number) => {
    const year = getTrustedCurrentYear()
    return `${getProjectTypeCode(projectType)}-${year}${String(index + 1).padStart(3, "0")}`
  }, [getProjectTypeCode])

  const getStableProjectIndex = React.useCallback(
    (projectId: string) =>
      [...projects]
        .sort((left, right) => {
          const leftTime = new Date(left.createdAt).getTime()
          const rightTime = new Date(right.createdAt).getTime()

          if (Number.isNaN(leftTime) && Number.isNaN(rightTime)) {
            return left.name.localeCompare(right.name)
          }

          if (Number.isNaN(leftTime)) {
            return 1
          }

          if (Number.isNaN(rightTime)) {
            return -1
          }

          if (leftTime === rightTime) {
            return left.name.localeCompare(right.name)
          }

          return leftTime - rightTime
        })
        .findIndex((project) => project.id === projectId),
    [projects]
  )

  const projectDisplayIds = React.useMemo(() => {
    return new Map(
      projects.map((project) => [
        project.id,
        getProjectDisplayId(
          project.projectType,
          Math.max(getStableProjectIndex(project.id), 0)
        ),
      ])
    )
  }, [getProjectDisplayId, getStableProjectIndex, projects])

  React.useEffect(() => {
    setHasHydrated(true)
  }, [])

  React.useEffect(() => {
    markDashboardHomeSeenInSession()
  }, [])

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
    cacheDashboardProjects(initialProjects)
    setProjects(getDashboardProjects())

    const syncProjects = () => {
      setProjects(getDashboardProjects())
      setProjectAccessRecords(getDashboardProjectAccessRecords())
    }

    syncProjects()
    window.addEventListener("storage", syncProjects)
    window.addEventListener(PROJECT_CHANGE_EVENT, syncProjects)
    window.addEventListener(PROJECTS_CHANGE_EVENT, syncProjects)

    return () => {
      window.removeEventListener("storage", syncProjects)
      window.removeEventListener(PROJECT_CHANGE_EVENT, syncProjects)
      window.removeEventListener(PROJECTS_CHANGE_EVENT, syncProjects)
    }
  }, [initialProjects])

  const createdProjects = React.useMemo(() => {
    return [...projects].sort((left, right) => {
      const leftTime = new Date(left.createdAt).getTime()
      const rightTime = new Date(right.createdAt).getTime()

      if (Number.isNaN(leftTime) && Number.isNaN(rightTime)) {
        return left.name.localeCompare(right.name)
      }

      if (Number.isNaN(leftTime)) {
        return 1
      }

      if (Number.isNaN(rightTime)) {
        return -1
      }

      if (leftTime === rightTime) {
        return left.name.localeCompare(right.name)
      }

      return rightTime - leftTime
    })
  }, [projects])

  const orderedProjectEntries = React.useMemo(() => {
    const projectById = new Map(projects.map((project) => [project.id, project]))
    const includedProjectIds = new Set<string>()
    const accessedProjects: RecentProjectEntry[] = projectAccessRecords
      .flatMap((record) => {
        const project = projectById.get(record.projectId)
        return project ? [{ project, accessedAt: record.accessedAt }] : []
      })
      .filter((entry) => {
        if (includedProjectIds.has(entry.project.id)) {
          return false
        }

        includedProjectIds.add(entry.project.id)
        return true
      })

    const remainingProjects = createdProjects
      .filter((project) => !includedProjectIds.has(project.id))
      .map((project) => ({ project }))

    return [...accessedProjects, ...remainingProjects]
  }, [createdProjects, projectAccessRecords, projects])

  const visibleProjectEntries = React.useMemo(() => {
    const query = projectSearch.trim().toLowerCase()
    const ids = filters.ids ? new Set(filters.ids) : null
    const program = adminFilters?.programs.find(({ id }) => id === filters.programId)
    return orderedProjectEntries.filter(({ project }) => {
      if (ids && !ids.has(project.id)) return false
      if (!ids && (program || filters.type)) {
        const configuredProgram = adminFilters?.programs.find(({ label }) => projectTypeKey(label) === projectTypeKey(project.program))
        if (program && configuredProgram?.id !== program.id) return false
        if (filters.type && (projectTypeKey(project.groupTypeLabel ?? project.projectType) !== filters.type ||
          !configuredProgram?.types.some((label) => projectTypeKey(label) === filters.type))) return false
      }
      if (!query || !canSearchProjects) return true
      const fields = [project.name, project.projectType, project.program, project.yearLevel]
      if (adminFilters) fields.push(project.id, projectDisplayIds.get(project.id) ?? "", project.groupTypeLabel ?? "")
      return fields.some((value) => value.toLowerCase().includes(query))
    })
  }, [adminFilters, canSearchProjects, filters.ids, filters.programId, filters.type, orderedProjectEntries, projectDisplayIds, projectSearch])

  const forYouProjects = React.useMemo(() => {
    return (filters.viewAll ? visibleProjectEntries : visibleProjectEntries.slice(0, 4)).map((entry) => entry.project)
  }, [filters.viewAll, visibleProjectEntries])

  const recentProjects = React.useMemo(() => {
    return visibleProjectEntries.slice(4)
  }, [visibleProjectEntries])

  const handleToggleStarred = React.useCallback(async (projectId: string, starred: boolean) => {
    const updatedProject = await setDashboardProjectStarred(projectId, starred)
    setProjects((currentProjects) =>
      currentProjects.map((project) =>
        project.id === updatedProject.id ? updatedProject : project
      )
    )
  }, [])

  const handleArchiveProject = React.useCallback(async (projectId: string) => {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/archive`, {
      method: "POST",
    })
    if (!response.ok) return
    setProjects((currentProjects) => currentProjects.filter((project) => project.id !== projectId))
    setProjectAccessRecords((current) => current.filter((record) => record.projectId !== projectId))
  }, [])

  const handleConfirmArchiveProject = React.useCallback(() => {
    if (!pendingArchiveProject) {
      return
    }

    void handleArchiveProject(pendingArchiveProject.id)
    setPendingArchiveProject(null)
  }, [handleArchiveProject, pendingArchiveProject])

  React.useEffect(() => {
    writeDashboardHomeState({
      recentProjectsCount: forYouProjects.length,
      workedOnCount: recentProjects.length,
    })
  }, [forYouProjects.length, recentProjects.length])

  const oneMonthAgo = React.useMemo(() => {
    const date = getTrustedNowDate()
    date.setMonth(date.getMonth() - 1)
    return date
  }, [])

  const groupProjectsByRecency = React.useCallback(
    (entries: RecentProjectEntry[]) => ({
      recent: entries.filter((entry) => new Date(entry.accessedAt ?? entry.project.createdAt).getTime() >= oneMonthAgo.getTime()),
      older: entries.filter((entry) => new Date(entry.accessedAt ?? entry.project.createdAt).getTime() < oneMonthAgo.getTime()),
    }),
    [oneMonthAgo]
  )

  const formatProjectDate = React.useCallback((value: string) => {
    return formatTrustedDate(value)
  }, [])

  const renderCreatedProjectList = React.useCallback(
    (entries: RecentProjectEntry[]) => {
      const groupedEntries = groupProjectsByRecency(entries)

      if (entries.length === 0) {
        return (
          <div className="px-1 py-6 text-sm text-muted-foreground">
            No recent projects yet.
          </div>
        )
      }

      const sections = [
        { title: "In the last month", items: groupedEntries.recent },
        { title: "More than a month ago", items: groupedEntries.older },
      ].filter((section) => section.items.length > 0)

      return (
        <div className="space-y-6">
          {sections.map((section) => (
            <section key={section.title} className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
                {section.title}
              </h3>
              <div className="space-y-2">
                {section.items.map((entry) => {
                  const { project } = entry
                  const dateLabel = entry.accessedAt ? "Opened" : "Created"

                  return (
                    <div
                      key={project.id}
                      className="flex w-full items-start justify-between gap-4 rounded-lg px-1 py-1.5 transition hover:bg-slate-50 dark:hover:bg-[var(--surface-hover)]"
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-start gap-3 text-left"
                        onClick={() => {
                          setDashboardProject(project.id)
                          router.push("/dashboard/board")
                        }}
                      >
                        <ProjectMonogram
                          name={project.name}
                          seed={project.id}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                            {project.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {projectDisplayIds.get(project.id) ?? "PJ-000"} - {(adminFilters && project.groupTypeLabel) || project.projectType || "No project type"}
                            {adminFilters && project.program ? ` · ${project.program}` : ""}
                          </p>
                          <ProjectSyTerm term={project.syTerm} />
                        </div>
                      </button>

                      <div className="flex shrink-0 items-start gap-2">
                        <button
                          type="button"
                          className="text-right"
                          onClick={() => {
                            setDashboardProject(project.id)
                            router.push("/dashboard/board")
                          }}
                        >
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            {dateLabel}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatProjectDate(entry.accessedAt ?? project.createdAt)}
                          </p>
                        </button>

                        {currentUser && currentUser.role !== "student" ? <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label={`More options for ${project.name}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--brand-primary-fixed)] dark:text-slate-500 dark:hover:bg-[var(--surface-hover)] dark:hover:text-slate-200"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="w-52 border-slate-200 bg-white text-slate-700 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-200"
                          >
                            <DropdownMenuItem
                              className="cursor-pointer"
                              onSelect={() => {
                                void handleToggleStarred(project.id, !project.starred)
                              }}
                            >
                              <Star className={project.starred ? "h-4 w-4 fill-current text-amber-500" : "h-4 w-4"} />
                              {project.starred ? "Remove from starred" : "Add to starred"}
                            </DropdownMenuItem>
                            {currentUser?.id === "tester-coordinator" ? (
                              <DropdownMenuItem
                                className="cursor-pointer"
                                onSelect={() => {
                                  setPendingArchiveProject(project)
                                }}
                              >
                                <Archive className="h-4 w-4" />
                                Archive project
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu> : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )
    },
    [adminFilters, currentUser, formatProjectDate, groupProjectsByRecency, handleToggleStarred, projectDisplayIds, router]
  )

  const renderRecentProjectSections = React.useMemo(
    () => (
      <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
        <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Recent projects
        </h2>
        <div className="mt-3">
          {renderCreatedProjectList(recentProjects)}
        </div>
      </div>
    ),
    [recentProjects, renderCreatedProjectList]
  )
  return (
    <TooltipProvider>
      <div className="w-full">
        <div className="mx-auto flex w-full max-w-[92rem] flex-col gap-6 px-1 pb-6 pr-6 sm:pr-8 xl:px-2 xl:pr-10">
          <div>
            <div className={adminFilters ? "flex flex-wrap items-center justify-between gap-4" : "flex items-center justify-between gap-4"}>
              <h1 className="font-display text-2xl font-semibold tracking-tight">
                Choose a project
              </h1>
              <div className="flex items-center gap-2">
              {canCreateProject ? (
                <Button
                  type="button"
                  className="rounded-lg px-5"
                  style={{
                    backgroundColor: "var(--brand-primary-fixed)",
                    color: "var(--brand-primary-fixed-foreground)",
                  }}
                  onClick={() => {
                    window.dispatchEvent(new Event("tracksphere-open-create-project"))
                  }}
                >
                  Create
                </Button>
              ) : null}
              {canSearchProjects ? (
                <div className="relative w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={projectSearch}
                    onChange={(event) => setProjectSearch(event.target.value)}
                    placeholder={adminFilters ? "Search by title or project ID" : "Search projects"}
                    aria-label="Search projects"
                    className="h-10 pl-9"
                  />
                </div>
              ) : null}
              </div>
            </div>
            {adminFilters && (
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="grid min-w-0 gap-1 text-xs font-medium">
                  Academic Program
                  <select value={filters.programId} onChange={(event) => filters.select(event.target.value, filters.type)}
                    className="h-9 w-full max-w-60 rounded-md border border-input bg-background px-2 text-sm text-foreground">
                    <option value="">All Programs</option>
                    {adminFilters.programs.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </label>
                <label className="grid min-w-0 gap-1 text-xs font-medium">
                  Project Type
                  <select value={filters.type} onChange={(event) => filters.select(filters.programId, event.target.value)}
                    className="h-9 max-w-48 rounded-md border border-input bg-background px-2 text-sm text-foreground">
                    <option value="">All Types</option>
                    {[...filters.types].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <Button variant="outline" size="sm" onClick={() => { filters.select("", ""); setProjectSearch("") }}>Reset Filters</Button>
                <span className="self-end py-2 text-sm text-muted-foreground" role="status">
                  {visibleProjectEntries.length} {visibleProjectEntries.length === 1 ? "project" : "projects"}
                  {filters.failed ? " · Could not verify filters" : filters.pending ? " · Updating…" : ""}
                </span>
              </div>
            )}
            <div className="mt-3 h-px w-full bg-slate-200 dark:bg-slate-800" />
          </div>

          {adminFilters && !visibleProjectEntries.length && !filters.pending ? (
            <p className="rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">No projects match your search and filters.</p>
          ) : !adminFilters && projects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/70 bg-card px-6 py-10 text-center">
              <h2 className="font-display text-lg font-semibold tracking-tight">No projects yet</h2>
              <p className="mt-2 text-sm text-muted-foreground">
               Wait for the coordinator to create the group workspace. Once it is ready, you can start managing and completing your capstone or thesis work here.
              </p>
            </div>
          ) : null}

          <div className="space-y-6">
          <div className="min-w-0 space-y-6">
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                {filters.viewAll ? "All projects" : "For you"}
              </h2>
              {adminFilters || (currentUser && currentUser.role !== "student") ? <Link
                href={adminFilters ? filters.alternateHref : "/dashboard/projects"}
                onClick={adminFilters ? (event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  window.history.pushState(null, "", filters.alternateHref)
                } : undefined}
                className="text-sm font-medium text-[var(--brand-primary-fixed)] transition hover:text-[var(--brand-hover)] dark:text-[var(--brand-link)] dark:hover:text-[var(--brand-link)]"
              >
                {filters.viewAll ? "Back to For you" : "View all projects"}
              </Link> : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {forYouProjects.map((project, index) => (
                <div
                  key={project.id}
                  className="w-full"
                >
                    <Card
                      className="relative flex min-h-[124px] w-full cursor-pointer flex-col overflow-hidden rounded-none border-border/60 bg-card pt-0 shadow-sm transition hover:border-primary/40 hover:shadow-md dark:border-[var(--border)] dark:bg-[var(--card)]"
                      onClick={() => {
                        setDashboardProject(project.id)
                        router.push("/dashboard/board")
                      }}
                    >
                      <div className="absolute inset-y-0 left-0 w-1.5 bg-[var(--brand-primary-fixed)] dark:bg-[var(--brand-primary-fixed)]" />
                      {hasHydrated && currentUser?.role !== "student" ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label={`More options for ${project.name}`}
                              className="absolute right-2 top-2 z-10 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--brand-primary-fixed)] dark:text-slate-500 dark:hover:bg-[var(--surface-hover)] dark:hover:text-slate-200"
                              onClick={(event) => {
                                event.stopPropagation()
                              }}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="w-52 border-slate-200 bg-white text-slate-700 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-200"
                            onClick={(event) => {
                              event.stopPropagation()
                            }}
                          >
                            <DropdownMenuItem
                              className="cursor-pointer"
                              onSelect={() => {
                                void handleToggleStarred(project.id, !project.starred)
                              }}
                            >
                              <Star className={project.starred ? "h-4 w-4 fill-current text-amber-500" : "h-4 w-4"} />
                              {project.starred ? "Remove from starred" : "Add to starred"}
                            </DropdownMenuItem>
                            {currentUser?.id === "tester-coordinator" ? (
                              <DropdownMenuItem
                                className="cursor-pointer"
                                onSelect={() => {
                                  setPendingArchiveProject(project)
                                }}
                              >
                                <Archive className="h-4 w-4" />
                                Archive project
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : !hasHydrated ? (
                        <span className="absolute right-2 top-2 z-10 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 dark:text-slate-500">
                          <MoreHorizontal className="h-4 w-4" />
                        </span>
                      ) : null}

                      <CardHeader className="flex-1 space-y-2 px-4 pb-2.5 pt-3">
                        <div className="min-w-0 space-y-1">
                          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                            {projectDisplayIds.get(project.id) ?? getProjectDisplayId(project.projectType, index)}
                          </p>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <CardTitle
                                className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-display text-base font-semibold tracking-tight dark:text-slate-100"
                                title={project.name}
                              >
                                {project.name}
                              </CardTitle>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>{project.name}</p>
                            </TooltipContent>
                          </Tooltip>
                          <p className="text-xs text-slate-500 dark:text-slate-300">
                            {(adminFilters && project.groupTypeLabel) || project.projectType || "No project type"}
                          </p>
                          {adminFilters && <p title={project.program} className="truncate text-[11px] font-medium text-muted-foreground">
                            {project.program || "Program unassigned"}
                          </p>}
                          <ProjectSyTerm term={project.syTerm} />
                        </div>

                        <div className="flex justify-end">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <div className="flex items-center" tabIndex={0}>
                                {project.members.slice(0, 4).map((member, index) => (
                                  <Avatar
                                    userId={project.memberUserIds.length === project.members.length ? project.memberUserIds[index] : undefined} key={`${project.id}-${index}`}
                                    className={`h-7 w-7 border-2 border-white ${index === 0 ? "" : "-ml-2"}`}
                                  >
                                    <AvatarFallback className="text-[10px]">
                                      {getMemberInitials(member)}
                                    </AvatarFallback>
                                  </Avatar>
                                ))}
                              </div>
                            </TooltipTrigger>
                            <TooltipContent align="end" className="max-w-[240px]">
                              <div className="space-y-1">
                                {project.members.map((member) => (
                                  <p key={`${project.id}-tooltip-${member}`} className="text-xs">
                                    {member}
                                  </p>
                                ))}
                              </div>
                            </TooltipContent>
                          </Tooltip>
                        </div>
                      </CardHeader>
                    </Card>
                </div>
              ))}
            </div>
          </section>

          {!filters.viewAll && (adminFilters || (currentUser && currentUser.role !== "student")) ? renderRecentProjectSections : null}
          </div>
          {currentUser?.role === "student" ? <StudentTodo items={initialActivities} userId={currentUser.id} projectIds={projects.map((project) => project.id)} /> : null}
          </div>
        </div>
      </div>

      <AlertDialog
        open={pendingArchiveProject !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setPendingArchiveProject(null)
          }
        }}
      >
        <AlertDialogContent className="max-w-md rounded-[2px] border-slate-200 dark:border-[var(--border)] dark:bg-[var(--card)]">
          <AlertDialogHeader className="place-items-start text-left">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-[2px] bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
                <Archive className="h-4 w-4" />
              </div>
              <AlertDialogTitle>
                Archive Project {pendingArchiveProject?.name}
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription className="space-y-2 pt-2">
              <span className="block">
                This project will be archived and removed from your active dashboard project lists. You won&apos;t be able to open it while it is archived.
              </span>
              <span className="block">
                You can restore this project later from Archives.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm" className="rounded-[2px]">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              size="sm"
              className="rounded-[2px] bg-amber-400 text-white hover:bg-amber-300"
              onClick={handleConfirmArchiveProject}
            >
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TooltipProvider>
  )
}
