"use client"

import { ProjectSyTerm } from "@/components/projects/project-sy-term"
import { useCallback, useContext, useEffect, useState } from "react"
import { OpenProjectCreationContext } from "@/app/(dashboard)/dashboard/layout-client"
import { useRouter, useSearchParams } from "next/navigation"
import { coordinatorProgramParam, rememberCoordinatorProgram } from "@/lib/coordinator-program-context"
import { Archive, Check, ChevronDown, ChevronUp, FolderCheck, Layers, MoreHorizontal, Pause, Play, Plus, Search, X } from "lucide-react"

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { AcademicProgramTabs } from "@/components/academic-program-tabs"
import { Card, CardHeader, CardTitle } from "@/components/ui/card"
import { capstonePhaseLabels, isCapstoneProject, type CapstoneAction, type CapstonePhase } from "@/lib/capstone-calendar"
import { finalProjectType } from "@/lib/final-materials"
import {
  getDashboardProjects,
  PROJECTS_CHANGE_EVENT,
  refreshDashboardProjects,
  setDashboardProject,
  type DashboardProject,
} from "@/lib/projects"

type GroupPhase = { id: string; phase: CapstonePhase; week: number; endedAt?: string; resumedAt?: string | null }
const actionLabels: Record<CapstoneAction, string> = {
  "end-capstone-1": "End Capstone 1",
  "start-capstone-2": "Start Capstone 2",
}

export function CoordinatorDashboard({ assignedPrograms, userId }: {
  assignedPrograms: { id: string; label: string }[]
  userId: string
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const openProjectCreation = useContext(OpenProjectCreationContext)
  const [groups, setGroups] = useState<DashboardProject[]>([])
  const [showAllGroups, setShowAllGroups] = useState(false)
  const [searchValue, setSearchValue] = useState("")
  const [pendingArchive, setPendingArchive] = useState<DashboardProject | null>(null)
  const [archiving, setArchiving] = useState(false)
  const [archiveError, setArchiveError] = useState("")
  const [failureRemarks, setFailureRemarks] = useState("")
  const [pendingFailure, setPendingFailure] = useState<DashboardProject | null>(null)
  const [phases, setPhases] = useState<Record<string, GroupPhase>>({})
  const [phaseFilter, setPhaseFilter] = useState<CapstonePhase | "all">("all")
  const [selected, setSelected] = useState<string[]>([])
  const [pendingPhase, setPendingPhase] = useState<{ groups: DashboardProject[]; action: CapstoneAction } | null>(null)
  const [changingPhase, setChangingPhase] = useState(false)
  const [phaseLoadError, setPhaseLoadError] = useState("")
  const [phaseError, setPhaseError] = useState("")
  const [pendingCompletion, setPendingCompletion] = useState<DashboardProject[] | null>(null)
  const [completing, setCompleting] = useState(false)
  const [completionError, setCompletionError] = useState("")

  async function completeGroup() {
    if (!pendingCompletion || completing) return
    setCompleting(true)
    setCompletionError("")
    const completed = new Set<string>()
    const failures: string[] = []
    try {
      for (const group of pendingCompletion) {
        try {
          const response = await fetch(`/api/projects/${group.id}/final-materials`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "complete" }),
          })
          if (!response.ok) {
            const data = await response.json().catch(() => null)
            throw new Error(data?.error ?? "Could not complete this group.")
          }
          completed.add(group.id)
        } catch (error) {
          failures.push(`${group.name} ? ${error instanceof Error ? error.message : "Could not complete this group."}`)
        }
      }
      setPendingCompletion(null)
      setSelected((ids) => ids.filter((id) => !completed.has(id)))
      setCompletionError(failures.join(" "))
      if (completed.size) {
        setGroups((groups) => groups.map((group) =>
          completed.has(group.id) ? { ...group, completedAt: new Date().toISOString() } : group
        ))
        await refreshDashboardProjects().catch(() => null)
        router.refresh()
      }
    } finally {
      setCompleting(false)
    }
  }

  const loadPhases = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/projects/capstone-phases", { cache: "no-store", signal })
      if (!response.ok) throw new Error("Could not load Capstone phases.")
      const { phases } = await response.json() as { phases: GroupPhase[] }
      if (signal?.aborted) return
      setPhases(Object.fromEntries(phases.map((phase) => [phase.id, phase])))
      setPhaseLoadError("")
    } catch {
      if (!signal?.aborted) setPhaseLoadError("Could not load Capstone phases.")
    }
  }, [])

  useEffect(() => {
    if (!groups.some(({ projectType }) => isCapstoneProject(projectType))) return
    const controller = new AbortController()
    void loadPhases(controller.signal)
    return () => controller.abort()
  }, [groups, loadPhases])

  async function changePhase() {
    if (!pendingPhase || changingPhase) return
    const { groups: affected, action } = pendingPhase
    setChangingPhase(true)
    setPhaseError("")
    try {
      const response = await fetch("/api/projects/capstone-phases", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ids: affected.map(({ id }) => id) }),
      })
      const data = await response.json() as { updated: GroupPhase[]; skipped: string[]; error?: string }
      if (!response.ok) throw new Error(data.error || "Could not change Capstone phases.")
      setPhases((current) => ({ ...current, ...Object.fromEntries(data.updated.map((phase) => [phase.id, phase])) }))
      setSelected([])
      setPendingPhase(null)
      if (data.skipped.length) {
        const names = affected.filter(({ id }) => data.skipped.includes(id)).map(({ name }) => name)
        setPhaseError(`Review the current phase and try again for: ${names.join(", ")}.`)
      }
      await loadPhases()
    } catch (error) {
      setPhaseError(error instanceof Error ? error.message : "Could not change Capstone phases.")
    } finally {
      setChangingPhase(false)
    }
  }

  async function archiveGroup(group: DashboardProject, remarks?: string) {
    setArchiving(true)
    setArchiveError("")
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(group.id)}/archive`, {
        method: "POST",
        ...(remarks ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "fail", remarks }) } : {}),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string } | null
        throw new Error(data?.error || "Could not archive the group.")
      }
      setGroups((current) => current.filter(({ id }) => id !== group.id))
      setPendingFailure(null)
      await refreshDashboardProjects().catch(() => undefined)
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : "Could not archive the group.")
    } finally {
      setArchiving(false)
    }
  }

  useEffect(() => {
    const syncGroups = () => setGroups(getDashboardProjects())

    syncGroups()
    void refreshDashboardProjects().then(setGroups).catch(() => undefined)
    window.addEventListener(PROJECTS_CHANGE_EVENT, syncGroups)
    window.addEventListener("storage", syncGroups)

    return () => {
      window.removeEventListener(PROJECTS_CHANGE_EVENT, syncGroups)
      window.removeEventListener("storage", syncGroups)
    }
  }, [])

  const normalizedSearch = searchValue.trim().toLowerCase()
  const showProgramTabs = assignedPrograms.length > 1
  const activeProgramId = searchParams.get(coordinatorProgramParam)
  const activeProgram = assignedPrograms.find(({ id }) => id === activeProgramId)?.label ?? ""
  useEffect(() => {
    if (!activeProgram || !activeProgramId) return
    rememberCoordinatorProgram(userId, activeProgramId)
  }, [activeProgram, activeProgramId, userId])
  const programGroups = showProgramTabs
    ? groups.filter((group) => group.program.trim().toLowerCase() === activeProgram.trim().toLowerCase())
    : groups
  const hasCapstoneGroups = programGroups.some(({ projectType }) => isCapstoneProject(projectType))
  const filteredGroups = programGroups.filter((group) =>
    (phaseFilter === "all" || phases[group.id]?.phase === phaseFilter) &&
    (!normalizedSearch || [group.name, group.groupTypeLabel ?? "", group.projectType, group.program, group.yearLevel]
      .some((value) => value.toLowerCase().includes(normalizedSearch))))
  const showFilteredCards = phaseFilter !== "all" || showAllGroups
  const visibleGroups = showFilteredCards ? filteredGroups : filteredGroups.slice(0, 4)
  const recentGroups = showFilteredCards ? [] : filteredGroups.slice(4)
  const bulkAction = phaseFilter === "capstone1" ? "end-capstone-1" : phaseFilter === "break" ? "start-capstone-2" : null
  function canComplete(group: DashboardProject) {
    const type = finalProjectType(group.projectType)
    return !group.completedAt && type !== null && (type !== "Capstone" || phases[group.id]?.phase === "capstone2")
  }
  const selectableGroups = bulkAction ? filteredGroups : visibleGroups.filter(canComplete)
  const selectedGroups = selectableGroups.filter(({ id }) => selected.includes(id))
  const allSelected = selectableGroups.length > 0 && selectedGroups.length === selectableGroups.length
  const selecting = selectedGroups.length > 0
  const BulkActionIcon = bulkAction === "end-capstone-1" ? Pause : bulkAction === "start-capstone-2" ? Play : FolderCheck

  function toggleGroupSelection(id: string) {
    setSelected((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id])
  }

  function showPhaseDialog(groups: DashboardProject[], action: CapstoneAction) {
    setPhaseError("")
    setPendingPhase({ groups, action })
  }

  function groupPhaseLabel(id: string) {
    const phase = phases[id]
    if (!phase) return null
    return phase.phase === "break" ? `On break · Journal paused · Week ${phase.week}`
      : `${capstonePhaseLabels[phase.phase]} · Week ${phase.week}`
  }

  function groupMenu(group: DashboardProject, className: string) {
    const phase = phases[group.id]?.phase
    const action = phase === "capstone1" ? "end-capstone-1" : phase === "break" ? "start-capstone-2" : null
    return <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" onClick={(event) => event.stopPropagation()} aria-label={`More options for ${group.name}`}
          className={`${className} inline-flex size-8 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-[var(--surface-hover)]`}>
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
        {selectableGroups.some(({ id }) => id === group.id) && (
          <DropdownMenuItem onSelect={() => toggleGroupSelection(group.id)}>
            {selected.includes(group.id) ? <><X aria-hidden="true" />Deselect group</> : <><Check aria-hidden="true" />Select group</>}
          </DropdownMenuItem>
        )}
        {canComplete(group) && (
          <DropdownMenuItem onSelect={() => {
            setCompletionError("")
            setPendingCompletion([group])
          }}><FolderCheck aria-hidden="true" />Mark as Completed</DropdownMenuItem>
        )}
        {action ? <DropdownMenuItem onSelect={() => showPhaseDialog([group], action)}>
          {action === "end-capstone-1" ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          Manage Capstone phase
        </DropdownMenuItem> : null}
        <DropdownMenuItem disabled={archiving || Boolean(group.completedAt)} onSelect={() => setPendingArchive(group)}>
          <Archive className="size-4" />
          Archive group
        </DropdownMenuItem>
        <DropdownMenuItem disabled={archiving || Boolean(group.completedAt)} onSelect={() => {
          setFailureRemarks("")
          setArchiveError("")
          setPendingFailure(group)
        }}>
          <X aria-hidden="true" /> Mark as Failed
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  }

  function getInitials(name: string) {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("")
  }

  function getGroupCode(group: DashboardProject, index: number) {
    const prefix = group.projectType.trim().toUpperCase().startsWith("CAPSTONE") ? "CP" : "GR"
    const year = new Date(group.createdAt).getFullYear() || new Date().getFullYear()
    return `${prefix}-${year}${String(index + 1).padStart(3, "0")}`
  }

  function selectProgram(program: string) {
    const programId = assignedPrograms.find(({ label }) => label === program)?.id
    if (!programId || programId === activeProgramId) return
    const url = new URL(window.location.href)
    url.searchParams.set(coordinatorProgramParam, programId)
    window.history.replaceState(null, "", url)
    setSelected([])
    setShowAllGroups(false)
    setPhaseFilter("all")
  }

  return (
    <Tabs value={activeProgram} className="min-h-full min-w-0 gap-0" onValueChange={selectProgram}>
      <div>
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">
              Choose a group
            </h1>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            {openProjectCreation && activeProgram ? <Button
              type="button"
              className="shrink-0 rounded-lg px-4 sm:px-5"
              style={{
                backgroundColor: "var(--brand-primary-fixed)",
                color: "var(--brand-primary-fixed-foreground)",
              }}
              onClick={() => openProjectCreation(activeProgram)}
            >
              <Plus aria-hidden="true" />
              Create
            </Button> : null}
            <div className="relative min-w-0 flex-1 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchValue}
                onChange={(event) => { setSearchValue(event.target.value); setSelected([]) }}
                placeholder="Search groups"
                aria-label="Search groups"
                className="h-10 pl-9"
              />
            </div>
          </div>
        </div>
        {showProgramTabs && <AcademicProgramTabs programs={assignedPrograms.map(({ label }) => label)} selected={activeProgram} onSelect={selectProgram} />}
        {(hasCapstoneGroups || selectableGroups.length > 0) ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {hasCapstoneGroups && <label className="flex flex-wrap items-center gap-2 text-sm">
              <Layers className="size-4 text-muted-foreground" aria-hidden="true" />
              Capstone phase
              <select value={phaseFilter} onChange={(event) => {
                setPhaseFilter(event.target.value as typeof phaseFilter)
                setSelected([])
              }} className="h-9 rounded-md border bg-background px-2">
                <option value="all">All groups</option>
                {Object.entries(capstonePhaseLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>}
            {selectableGroups.length > 0 ? <>
              <Button type="button" size="sm" variant="outline" onClick={() => setSelected(
                allSelected ? [] : selectableGroups.map(({ id }) => id)
              )}>
                {allSelected ? <><X aria-hidden="true" />Clear selection</> : <><Check aria-hidden="true" />Select all</>}
              </Button>
              <Button type="button" size="sm" disabled={!selectedGroups.length} onClick={() => {
                if (bulkAction) showPhaseDialog(selectedGroups, bulkAction)
                else { setCompletionError(""); setPendingCompletion(selectedGroups) }
              }}>
                <BulkActionIcon aria-hidden="true" />
                {bulkAction ? actionLabels[bulkAction] : "Mark as Completed"} ({selectedGroups.length})
              </Button>
            </> : null}
          </div>
        ) : null}
        <div className="mt-3 h-px w-full bg-slate-200 dark:bg-slate-800" />
      </div>

      <TabsContent value={activeProgram} className="flex-none" role={showProgramTabs ? "tabpanel" : undefined}
        {...(!showProgramTabs ? { "aria-labelledby": undefined, tabIndex: undefined } : {})}>
      <section className="mt-6 space-y-4">
        {completionError && <p role="alert" className="text-sm text-destructive">{completionError}</p>}
        {archiveError ? <p role="alert" className="text-sm text-destructive">{archiveError}</p> : null}
        {phaseLoadError ? <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">{phaseLoadError}</p>
          <Button size="sm" variant="outline" onClick={() => void loadPhases()}>Retry</Button>
        </div> : null}
        {phaseError && !pendingPhase ? <p role="alert" className="text-sm text-destructive">{phaseError}</p> : null}
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-lg font-semibold tracking-tight">For you</h2>
          {phaseFilter === "all" && filteredGroups.length > 4 ? (
            <button
              type="button"
              onClick={() => { setSelected([]); setShowAllGroups((current) => !current) }}
              aria-expanded={showAllGroups}
              className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-[var(--brand-primary-fixed)] hover:text-[var(--brand-hover)] dark:text-[var(--brand-link)]"
            >
              {showAllGroups ? "Show less" : "View all groups"}
              {showAllGroups ? <ChevronUp className="size-4" aria-hidden="true" /> : <ChevronDown className="size-4" aria-hidden="true" />}
            </button>
          ) : null}
        </div>

        {filteredGroups.length === 0 ? (
          <div className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground dark:border-[var(--border)]">
            {!activeProgram
              ? "Ask the administrator to assign you to a program before creating a group."
              : normalizedSearch ? "No matching groups found." : "No groups yet. Click Create to add your first group."}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {visibleGroups.map((group) => {
              const eligible = Boolean(bulkAction) || canComplete(group)
              const isSelected = eligible && selected.includes(group.id)
              return (
                <Card
                  key={group.id}
                  className={`relative flex min-h-[160px] w-full min-w-0 flex-col overflow-hidden rounded-none pt-0 shadow-sm transition ${isSelected
                    ? "border-[var(--brand-primary-fixed)] bg-accent/60 ring-2 ring-[var(--brand-primary-fixed)]"
                    : "border-border/60 bg-card hover:border-primary/40 hover:shadow-md dark:border-[var(--border)] dark:bg-[var(--card)]"}`}
                >
                  <button type="button" title={group.name} disabled={selecting && !eligible}
                    aria-label={`${selecting ? isSelected ? "Deselect" : "Select" : "Open"} ${group.name}`}
                    aria-pressed={selecting && eligible ? isSelected : undefined}
                    className="absolute inset-0 z-10 cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default"
                    onClick={() => {
                      if (selecting) toggleGroupSelection(group.id)
                      else {
                        setDashboardProject(group.id)
                        router.push("/coordinator/board")
                      }
                    }} />
                  <div className="absolute inset-y-0 left-0 w-1.5 bg-[var(--brand-primary-fixed)]" />
                  {isSelected && <span className="absolute right-12 top-4 grid size-5 place-items-center rounded-full bg-[var(--brand-primary-fixed)] text-white" aria-hidden="true"><Check className="size-3.5" /></span>}
                  {groupMenu(group, "absolute right-2 top-2 z-20")}
                  <CardHeader className="flex min-w-0 flex-1 flex-col items-stretch px-5 pb-3 pt-4">
                    <p className="pr-14 text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
                      {getGroupCode(group, groups.indexOf(group))}
                    </p>
                    <CardTitle
                      className="w-full min-w-0 truncate font-display text-base font-semibold leading-snug"
                      title={group.name}
                    >
                      {group.name}
                    </CardTitle>
                    <p className="text-xs text-slate-500 dark:text-slate-300">
                      {group.completedAt ? "Completed" : [group.groupTypeLabel, groupPhaseLabel(group.id)].filter(Boolean).join(" ? ") || group.projectType || "No group type"}
                    </p>
                    <ProjectSyTerm term={group.syTerm} />
                    <div className="mt-auto flex items-center justify-end pt-3">
                      {[...group.advisers, ...group.members].slice(0, 4).map((person, personIndex) => (
                        <Avatar name={person} userId={personIndex < group.advisers.length ? (person === group.ownerName ? group.ownerUserId : undefined) : group.memberUserIds.length === group.members.length ? group.memberUserIds[personIndex - group.advisers.length] : undefined} key={`${group.id}-${person}-${personIndex}`} className={`size-7 border-2 border-white dark:border-[var(--card)] ${personIndex ? "-ml-2" : ""}`}>
                          <AvatarFallback className="bg-[var(--brand-primary-fixed)] text-[10px] text-white">
                            {getInitials(person)}
                          </AvatarFallback>
                        </Avatar>
                      ))}
                    </div>
                  </CardHeader>
                </Card>
              )
            })}
          </div>
        )}
      </section>

      {!showFilteredCards ? <section className="mt-8 border-t border-slate-200 pt-5 dark:border-slate-800">
        <h2 className="font-display text-lg font-semibold tracking-tight">Recent groups</h2>
        {recentGroups.length === 0 ? (
          <p className="px-1 py-6 text-sm text-muted-foreground">No recent groups yet.</p>
        ) : (
          <div className="mt-4 space-y-2">
            {recentGroups.map((group, index) => (
              <div key={group.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDashboardProject(group.id)
                  router.push("/coordinator/board")
                }}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-1 py-2 text-left hover:bg-slate-50 dark:hover:bg-[var(--surface-hover)]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar className="size-8 rounded-md"><AvatarFallback className="rounded-md bg-[var(--brand-primary-fixed)] text-[10px] text-white">{getInitials(group.name)}</AvatarFallback></Avatar>
                  <div className="min-w-0">
                    <p className="text-sm font-medium [overflow-wrap:anywhere]">{group.name}</p>
                    <p className="text-xs text-muted-foreground">{getGroupCode(group, index + 4)} - {group.completedAt ? "Completed" : [group.groupTypeLabel, groupPhaseLabel(group.id)].filter(Boolean).join(" ? ") || group.projectType}</p>
                    <ProjectSyTerm term={group.syTerm} />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">Created {new Date(group.createdAt).toLocaleDateString()}</p>
              </button>
              {groupMenu(group, "")}
              </div>
            ))}
          </div>
        )}
      </section> : null}
      </TabsContent>
      <AlertDialog open={pendingPhase !== null} onOpenChange={(open) => {
        if (!open && !changingPhase) setPendingPhase(null)
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingPhase ? actionLabels[pendingPhase.action] : "Manage Capstone phase"}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingPhase?.action === "end-capstone-1"
                ? "These groups will go on break and their Weekly Journals will become read-only."
                : "These groups will start Capstone 2 and their Weekly Journals will open at the next week number."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-56 space-y-2 overflow-y-auto text-sm">
            {pendingPhase?.groups.map(({ id, name }) => <li key={id} className="flex flex-wrap justify-between gap-2 rounded-md border px-3 py-2">
              <span className="break-words font-medium">{name}</span>
              <span className="text-muted-foreground">
                {pendingPhase.action === "end-capstone-1" ? "Last active week" : "First Capstone 2 week"}{" "}
                {(phases[id]?.week ?? 0) + (pendingPhase.action === "start-capstone-2" ? 1 : 0)}
              </span>
            </li>)}
          </ul>
          {phaseError ? <p role="alert" className="text-sm text-destructive">{phaseError}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={changingPhase}>Cancel</AlertDialogCancel>
            <Button type="button" onClick={() => void changePhase()} disabled={changingPhase || !pendingPhase}>
              {changingPhase ? "Updating…" : pendingPhase ? actionLabels[pendingPhase.action] : "Confirm"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={pendingCompletion !== null} onOpenChange={(open) => {
        if (!open && !completing) setPendingCompletion(null)
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark {pendingCompletion?.length === 1 ? pendingCompletion[0].name : (pendingCompletion?.length ?? 0) + " groups"} as completed?</AlertDialogTitle>
            <AlertDialogDescription>
              The selected groups can submit their final materials from Project Library after you confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingCompletion && pendingCompletion.length > 1 && (
            <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-sm">
              {pendingCompletion.map((group) => <li key={group.id}>{group.name}</li>)}
            </ul>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={completing}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={completing} onClick={() => void completeGroup()}>
              {completing ? "Completing…" : "Mark as Completed"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={pendingArchive !== null} onOpenChange={(open) => {
        if (!open) setPendingArchive(null)
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {pendingArchive?.name}?</AlertDialogTitle>
            <AlertDialogDescription>You can restore this group from the Archive page.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (pendingArchive) void archiveGroup(pendingArchive)
            }}>Archive group</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={pendingFailure !== null} onOpenChange={(open) => {
        if (!open && !archiving) setPendingFailure(null)
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark {pendingFailure?.name} as failed?</AlertDialogTitle>
            <AlertDialogDescription>The project will move to Failed Projects in Archive.</AlertDialogDescription>
          </AlertDialogHeader>
          <label className="grid gap-1.5 text-sm">Failure remarks
            <textarea className="min-h-24 rounded-md border bg-background px-3 py-2" required maxLength={1000}
              value={failureRemarks} disabled={archiving} onChange={(event) => setFailureRemarks(event.target.value)} />
          </label>
          {archiveError ? <p role="alert" className="text-sm text-destructive">{archiveError}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archiving}>Cancel</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={archiving || !failureRemarks.trim()}
              onClick={() => { if (pendingFailure) void archiveGroup(pendingFailure, failureRemarks.trim()) }}>
              {archiving ? "Saving…" : "Mark as Failed"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  )
}
