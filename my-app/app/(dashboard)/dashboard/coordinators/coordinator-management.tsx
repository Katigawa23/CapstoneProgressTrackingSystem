"use client"

import { Avatar, AvatarFallback, AvatarImage, AvatarNameTooltip } from "@/components/ui/avatar"
import * as React from "react"
import Link from "next/link"
import { Loader2, MoreHorizontal, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"

type Assignment = { programId: string; programLabel: string; facultyUserId: string | null; facultyName: string | null; facultyEmail: string | null; assignedAt: string | null; profilePhoto: string | null }
type Faculty = { id: string; name: string; email: string; role: string }

async function responseJson<T>(response: Response): Promise<T> {
  const payload = await response.json() as T & { error?: string }
  if (!response.ok) throw new Error(payload.error || "Request failed.")
  return payload
}

export function CoordinatorManagement() {
  const [assignments, setAssignments] = React.useState<Assignment[]>([])
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [activeProgram, setActiveProgram] = React.useState<Assignment | null>(null)
  const [removeProgram, setRemoveProgram] = React.useState<Assignment | null>(null)
  const [assignmentQuery, setAssignmentQuery] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState("all")
  const [query, setQuery] = React.useState("")
  const [faculty, setFaculty] = React.useState<Faculty[]>([])
  const [facultyLoading, setFacultyLoading] = React.useState(false)
  const [selectedFaculty, setSelectedFaculty] = React.useState<Faculty | null>(null)
  const [changeConfirmOpen, setChangeConfirmOpen] = React.useState(false)

  const loadAssignments = React.useCallback(async () => {
    try {
      const payload = await responseJson<{ assignments: Assignment[] }>(await fetch("/api/coordinator-assignments", { cache: "no-store" }))
      setAssignments(payload.assignments)
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Failed to load assignments.") }
    finally { setLoading(false) }
  }, [])

  React.useEffect(() => { void loadAssignments() }, [loadAssignments])
  React.useEffect(() => {
    if (!activeProgram) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setFacultyLoading(true)
      void fetch(`/api/registered-users?role=faculty&q=${encodeURIComponent(query)}`, { signal: controller.signal, cache: "no-store" })
        .then((response) => responseJson<{ users: Faculty[] }>(response))
        .then((payload) => setFaculty(payload.users))
        .catch((cause: unknown) => { if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(cause instanceof Error ? cause.message : "Failed to load faculty.") })
        .finally(() => setFacultyLoading(false))
    }, 200)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [activeProgram, query])

  const openAssignment = (assignment: Assignment) => {
    setActiveProgram(assignment); setQuery(""); setSelectedFaculty(null); setError(null)
  }
  const saveAssignment = async () => {
    if (!activeProgram || !selectedFaculty || saving) return
    setSaving(true); setError(null)
    try {
      await responseJson(await fetch("/api/coordinator-assignments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ programId: activeProgram.programId, facultyUserId: selectedFaculty.id }) }))
      const { programId } = activeProgram
      const { id, name, email } = selectedFaculty
      setAssignments((items) => items.map((item) => item.programId === programId
        ? { ...item, facultyUserId: id, facultyName: name, facultyEmail: email,
          profilePhoto: items.find((assignment) => assignment.facultyUserId === id)?.profilePhoto ?? null }
        : item))
      setChangeConfirmOpen(false); setActiveProgram(null); setSelectedFaculty(null); await loadAssignments()
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Failed to assign coordinator.") }
    finally { setSaving(false) }
  }
  const requestSaveAssignment = () => {
    if (!activeProgram || !selectedFaculty) return
    if (activeProgram.facultyUserId && activeProgram.facultyUserId !== selectedFaculty.id) {
      setChangeConfirmOpen(true)
      return
    }
    void saveAssignment()
  }
  const confirmRemove = async () => {
    if (!removeProgram || saving) return
    setSaving(true); setError(null)
    try {
      await responseJson(await fetch(`/api/coordinator-assignments?programId=${encodeURIComponent(removeProgram.programId)}`, { method: "DELETE" }))
      setAssignments((items) => items.map((item) => item.programId === removeProgram.programId
        ? { ...item, facultyUserId: null, facultyName: null, facultyEmail: null, profilePhoto: null, assignedAt: null }
        : item))
      setRemoveProgram(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Failed to remove coordinator.") }
    finally { setSaving(false) }
  }

  const search = assignmentQuery.trim().toLowerCase()
  const visibleAssignments = assignments.filter((item) =>
    (statusFilter === "all" || statusFilter === (item.facultyUserId ? "assigned" : "unassigned")) &&
    [item.programLabel, item.facultyName, item.facultyEmail].some((value) => value?.toLowerCase().includes(search)),
  )

  return <>
    <div className="h-full overflow-y-auto pb-8 pr-1"><div className="mx-auto w-full max-w-6xl space-y-4">
      <header className="pb-1">
        <div className="mb-3 flex items-center gap-1.5 text-sm"><Link href="/dashboard" className="text-muted-foreground hover:text-[var(--brand-primary-fixed)] hover:underline">Project</Link><span className="text-muted-foreground">/</span><span className="font-medium">Coordinator Management</span></div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Coordinator Management</h1>
        <p className="mt-1 text-sm text-muted-foreground">Assign a coordinator to each program. A faculty member can coordinate multiple programs.</p>
      </header>
      {error ? <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-300">{error}</div> : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative sm:w-80">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Search programs or coordinators" placeholder="Search programs or coordinators"
            value={assignmentQuery} onChange={(event) => setAssignmentQuery(event.target.value)} className="pl-9" />
        </div>
        <select aria-label="Assignment status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring">
          <option value="all">All statuses</option>
          <option value="assigned">Assigned</option>
          <option value="unassigned">Unassigned</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <table role="table" aria-label="Coordinator assignments" className="block w-full text-sm lg:table lg:table-fixed">
          <thead role="rowgroup" className="sr-only bg-muted/40 text-muted-foreground lg:not-sr-only lg:table-header-group">
            <tr role="row" className="border-b">
              <th role="columnheader" scope="col" className="w-[29%] px-4 py-3 text-left font-medium">Academic Program</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-left font-medium">Assigned Coordinator</th>
              <th role="columnheader" scope="col" className="w-40 px-4 py-3 text-left font-medium">Assignment Status</th>
              <th role="columnheader" scope="col" className="w-36 px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y lg:table-row-group">
            {visibleAssignments.map((item) => (
              <tr role="row" key={item.programId}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 p-3 hover:bg-muted/25 lg:table-row lg:h-[68px] lg:p-0">
                <th role="rowheader" scope="row" className="col-span-2 text-left font-semibold break-words lg:px-4 lg:py-2">
                  {item.programLabel}
                </th>
                <td role="cell" className="col-span-2 min-w-0 lg:px-4 lg:py-2">
                  {item.facultyUserId ? (
                    <div className="flex items-center gap-2.5">
                      <Avatar name={item.facultyName ?? undefined} className="size-9 shrink-0">
                        {item.profilePhoto && <AvatarImage src={item.profilePhoto} alt="" className="object-cover" />}
                        <AvatarFallback>{item.facultyName?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "FC"}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="break-words font-medium">{item.facultyName}</p>
                        <p className="break-all text-xs text-muted-foreground">{item.facultyEmail}</p>
                      </div>
                    </div>
                  ) : <span className="text-muted-foreground" aria-label="No coordinator assigned">—</span>}
                </td>
                <td role="cell" className="lg:px-4 lg:py-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${item.facultyUserId
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : "bg-muted text-muted-foreground"}`}>
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    {item.facultyUserId ? "Assigned" : "Unassigned"}
                  </span>
                </td>
                <td role="cell" className="lg:px-4 lg:py-2">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant={item.facultyUserId ? "outline" : "default"} disabled={saving}
                      aria-label={`${item.facultyUserId ? "Change" : "Assign"} coordinator for ${item.programLabel}`}
                      onClick={() => openAssignment(item)}>{item.facultyUserId ? "Change" : "Assign"}</Button>
                    {item.facultyUserId && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" disabled={saving} aria-label={`More actions for ${item.programLabel}`}>
                            <MoreHorizontal aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem variant="destructive" onSelect={() => setRemoveProgram(item)}>Remove</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!visibleAssignments.length && (
              <tr role="row" className="block lg:table-row">
                <td role="cell" colSpan={4} className="block px-4 py-6 text-center text-muted-foreground lg:table-cell">
                  {loading ? <span role="status" className="inline-flex items-center gap-2"><Loader2 aria-hidden="true" className="size-4 animate-spin" />Loading programs…</span>
                    : error ? "Assignments are unavailable."
                    : assignments.length ? "No programs match your search and filters."
                    : "No programs configured. Add a program in System Configuration first."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div></div>

    <Dialog open={Boolean(activeProgram)} onOpenChange={(open) => { if (!open && !saving && !changeConfirmOpen) setActiveProgram(null) }}><DialogContent className="max-w-lg dark:border-[var(--border)] dark:bg-[var(--card)]"><DialogHeader><DialogTitle>{activeProgram?.facultyUserId ? "Change coordinator" : "Assign coordinator"}</DialogTitle></DialogHeader><p className="text-sm text-muted-foreground">Program: <span className="font-medium text-foreground">{activeProgram?.programLabel}</span></p><div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search registered faculty" className="pl-9" /></div><div className="max-h-64 space-y-2 overflow-y-auto pr-1">{facultyLoading ? <div className="flex justify-center py-8"><Loader2 className="size-5 animate-spin" /></div> : faculty.map((user) => <button type="button" key={user.id} onClick={() => setSelectedFaculty(user)} className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left transition ${selectedFaculty?.id === user.id ? "border-[var(--brand-primary-fixed)] bg-[color:rgba(var(--brand-primary-rgb),0.08)]" : "dark:border-[var(--border)]"}`}><AvatarNameTooltip name={user.name}><div tabIndex={-1} className="flex size-9 items-center justify-center rounded-full bg-[var(--brand-primary-fixed)] text-xs font-semibold text-white">{user.name.split(/\s+/).map((part) => part[0]).slice(0,2).join("").toUpperCase()}</div></AvatarNameTooltip><div className="min-w-0"><p className="truncate text-sm font-medium">{user.name}</p><p className="truncate text-xs text-muted-foreground">{user.email}</p></div></button>)}{!facultyLoading && faculty.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No eligible faculty found.</p> : null}</div><DialogFooter><Button variant="outline" disabled={saving} onClick={() => setActiveProgram(null)}>Cancel</Button><Button disabled={!selectedFaculty || saving || selectedFaculty.id === activeProgram?.facultyUserId} onClick={requestSaveAssignment}>{saving ? <><Loader2 className="mr-2 size-4 animate-spin" />Saving...</> : activeProgram?.facultyUserId ? "Continue" : "Assign coordinator"}</Button></DialogFooter></DialogContent></Dialog>

    <AlertDialog open={changeConfirmOpen} onOpenChange={(open) => { if (!saving) setChangeConfirmOpen(open) }}><AlertDialogContent className="dark:border-[var(--border)] dark:bg-[var(--card)]"><AlertDialogHeader><AlertDialogTitle>Change assigned coordinator?</AlertDialogTitle><AlertDialogDescription asChild><div className="space-y-3"><p>The coordinator for <span className="font-medium text-foreground">{activeProgram?.programLabel}</span> will be changed.</p><div className="rounded-lg border bg-muted/30 p-3 text-sm dark:border-[var(--border)]"><p><span className="text-muted-foreground">Current:</span> <span className="font-medium text-foreground">{activeProgram?.facultyName}</span></p><p className="mt-1"><span className="text-muted-foreground">New:</span> <span className="font-medium text-[var(--brand-primary-fixed)]">{selectedFaculty?.name}</span></p></div></div></AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Keep current</AlertDialogCancel><AlertDialogAction disabled={saving} onClick={(event) => { event.preventDefault(); void saveAssignment() }}>{saving ? <><Loader2 className="mr-2 size-4 animate-spin" />Saving...</> : "Confirm change"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>

    <AlertDialog open={Boolean(removeProgram)} onOpenChange={(open) => { if (!open && !saving) setRemoveProgram(null) }}><AlertDialogContent className="dark:border-[var(--border)] dark:bg-[var(--card)]"><AlertDialogHeader><AlertDialogTitle>Remove coordinator?</AlertDialogTitle><AlertDialogDescription>{removeProgram?.facultyName} will no longer be the coordinator of {removeProgram?.programLabel}.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel><AlertDialogAction disabled={saving} onClick={(event) => { event.preventDefault(); void confirmRemove() }} className="bg-red-600 text-white hover:bg-red-700">{saving ? "Removing..." : "Remove coordinator"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </>
}
