"use client"

import { refreshDashboardProjects } from "@/lib/projects"
import { fetchClientJson, invalidateClientData, isClientDataUnavailable, readClientData } from "@/lib/client-data-cache"
import { DelayedLoading } from "@/components/ui/delayed-loading"

import { LandingBannerSettings } from "@/components/landing-banner-settings"

import * as React from "react"
import Link from "next/link"
import { Check, GraduationCap, Loader2, Pencil, Plus, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { duplicateGroupTypeRows } from "@/lib/program-configuration-validation"
import { Input } from "@/components/ui/input"
import { PROGRAM_GROUP_TYPES, PROJECT_METADATA_MAX_LENGTH, type ProgramGroupTypeOption } from "@/lib/projects"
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

type ApiCategory = "program" | "year_level" | "group_type" | "sy_term"
type CategoryKey = "programs" | "yearLevels" | "terms"
type ConfigOption = { id: string; category: ApiCategory; label: string; displayOrder: number; programGroupTypes: ProgramGroupTypeOption[] | null }
type OptionState = Record<CategoryKey, ConfigOption[]>

const emptyOptions = (): OptionState => ({ programs: [], yearLevels: [], terms: [] })
const categoryApiMap: Record<CategoryKey, ApiCategory> = {
  programs: "program", yearLevels: "year_level", terms: "sy_term",
}
const categoryDetails: Array<{ key: CategoryKey; title: string; description: string; placeholder: string; icon: React.ElementType }> = [
  { key: "yearLevels", title: "Year levels", description: "Student year levels shown in the group form.", placeholder: "Add a year level", icon: GraduationCap },
  { key: "terms", title: "SY terms", description: "Academic terms available for new groups.", placeholder: "Add an SY term", icon: GraduationCap },
]

function groupOptions(items: ConfigOption[]) {
  const grouped = emptyOptions()
  for (const item of items) {
    const key = (Object.keys(categoryApiMap) as CategoryKey[]).find((candidate) => categoryApiMap[candidate] === item.category)
    if (key) grouped[key].push(item)
  }
  return grouped
}

async function readResponse(response: Response) {
  const payload = (await response.json()) as { option?: ConfigOption; options?: ConfigOption[]; error?: string }
  if (!response.ok) throw new Error(payload.error || "The configuration could not be saved.")
  return payload
}

const maxGroupTypes = 30

function ProgramEditor({ program, programs, onCancel, onSaved }: {
  program: ConfigOption | null
  programs: ConfigOption[]
  onCancel: () => void
  onSaved: (option: ConfigOption) => void
}) {
  const initialTypes = program?.programGroupTypes ?? []
  const nextRowId = React.useRef(Math.max(initialTypes.length, 1))
  const [label, setLabel] = React.useState(program?.label ?? "")
  const [rows, setRows] = React.useState(() => initialTypes.length
    ? initialTypes.map((option, id) => ({ ...option, id }))
    : [{ id: 0, label: "", workflow: "Research" as const, requiresResearchApproach: undefined }])
  const [submitted, setSubmitted] = React.useState(false)
  const [duplicateOnServer, setDuplicateOnServer] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState("")
  const name = label.trim()
  const duplicateProgram = duplicateOnServer || programs.some((item) =>
    item.id !== program?.id && item.label.trim().toLowerCase() === name.toLowerCase())
  const nameError = !name ? "Enter a program name."
    : name.length > PROJECT_METADATA_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(name) ? "Enter a valid program name."
    : duplicateProgram ? "This academic program already exists." : undefined
  const duplicates = duplicateGroupTypeRows(rows)
  const groupErrors = rows.map((row, index) => {
    const group = row.label.trim()
    if (!group) return "Enter a group type name."
    if (duplicates.has(index)) return "This group type already exists in this program."
    if (group.length > PROJECT_METADATA_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(group) ||
      ["other", "__other__"].includes(group.toLowerCase())) return "Enter a valid group type name."
  })

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setSubmitted(true)
    setError("")
    if (nameError || groupErrors.some(Boolean)) {
      const first = nameError ? "program-name" : `program-group-${rows[groupErrors.findIndex(Boolean)].id}`
      const form = event.currentTarget
      window.requestAnimationFrame(() => form.querySelector<HTMLInputElement>(`#${first}`)?.focus())
      return
    }
    setSaving(true)
    try {
      const programGroupTypes = rows.map(({ label: groupLabel, workflow, requiresResearchApproach }) => ({
        label: groupLabel.trim(), workflow, requiresResearchApproach,
      }))
      const response = await fetch("/api/project-configuration", {
        method: program ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(program ? { id: program.id } : { category: "program" }), label: name, programGroupTypes }),
      })
      if (response.status === 409) {
        setDuplicateOnServer(true)
        return
      }
      const { option } = await readResponse(response)
      if (!option) throw new Error("Could not save the program.")
      onSaved(option)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the program.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open>
      <DialogContent showCloseButton={false} onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{program ? "Edit Program" : "Add Program"}</DialogTitle>
          <DialogDescription>Set the program name and its available group types.</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={save} className="min-w-0 space-y-4">
          <label className="grid gap-1 text-sm font-medium" htmlFor="program-name">
            Academic Program
            <Input id="program-name" required value={label} readOnly={saving}
              aria-invalid={submitted && Boolean(nameError)}
              aria-describedby={submitted && nameError ? "program-name-error" : undefined}
              onChange={(event) => { setLabel(event.target.value); setDuplicateOnServer(false) }} />
            {submitted && nameError && <span id="program-name-error" className="text-destructive">{nameError}</span>}
          </label>
          <fieldset disabled={saving} className="min-w-0 space-y-3">
            <legend className="mb-2 text-sm font-medium">Group Types</legend>
            {rows.map((row, index) => {
              const fieldId = `program-group-${row.id}`
              const message = submitted ? groupErrors[index] : undefined
              return (
                <div key={row.id} className="space-y-1">
                  <div className="flex items-center gap-1">
                    <Input id={fieldId} required aria-label={`Group type ${index + 1} name`} placeholder="Group type name"
                      value={row.label} aria-invalid={Boolean(message)} aria-describedby={message ? `${fieldId}-error` : undefined}
                      onChange={(event) => {
                        const value = event.target.value
                        const original = initialTypes[row.id]
                        const key = value.trim().toLowerCase()
                        const workflow = PROGRAM_GROUP_TYPES.find((type) => type.toLowerCase() === key)
                          ?? (key === original?.label.trim().toLowerCase() ? original.workflow : "Research")
                        setRows((items) => items.map((item) => item.id === row.id ? { ...item, label: value, workflow } : item))
                      }} />
                    <Button type="button" variant="ghost" size="icon-sm" disabled={rows.length === 1}
                      aria-label={`Remove group type ${index + 1}`}
                      onClick={() => setRows((items) => items.filter((item) => item.id !== row.id))}><X aria-hidden="true" /></Button>
                  </div>
                  {message && <p id={`${fieldId}-error`} className="text-sm text-destructive">{message}</p>}
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={row.requiresResearchApproach ?? row.workflow === "Thesis"}
                      onChange={(event) => {
                        const requiresResearchApproach = event.target.checked
                        setRows((items) => items.map((item) => item.id === row.id ? { ...item, requiresResearchApproach } : item))
                      }} />
                    Require Research Approach
                  </label>
                </div>
              )
            })}
            <Button type="button" variant="outline" size="sm" disabled={rows.length >= maxGroupTypes}
              onClick={() => {
                const id = nextRowId.current++
                setRows((items) => [...items, { id, label: "", workflow: "Research", requiresResearchApproach: undefined }])
              }}><Plus aria-hidden="true" /> Add Group Type</Button>
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save Program"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}


export function SystemConfigurationPreview() {
  const [options, setOptions] = React.useState<OptionState>(emptyOptions)
  const [drafts, setDrafts] = React.useState<Record<CategoryKey, string>>({ programs: "", yearLevels: "", terms: "" })
  const [editing, setEditing] = React.useState<{ category: CategoryKey; id: string } | null>(null)
  const [editValue, setEditValue] = React.useState("")
  const [programEditor, setProgramEditor] = React.useState<ConfigOption | "new" | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [loadFailed, setLoadFailed] = React.useState(false)
  const [loadAttempt, setLoadAttempt] = React.useState(0)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [deleteError, setDeleteError] = React.useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = React.useState<{ category: CategoryKey; option: ConfigOption } | null>(null)
  const [pendingAdd, setPendingAdd] = React.useState<{ category: CategoryKey; label: string } | null>(null)
  const [pendingEdit, setPendingEdit] = React.useState<{ category: CategoryKey; id: string; oldLabel: string; newLabel: string } | null>(null)

  React.useEffect(() => {
    const controller = new AbortController()
    const cached = readClientData<{ options?: ConfigOption[] }>("/api/project-configuration")
    if (cached) {
      setOptions(groupOptions(cached.options ?? []))
      setLoading(false)
    }
    void fetchClientJson<{ options?: ConfigOption[] }>("/api/project-configuration", 10_000, loadAttempt > 0).then((payload) => {
      if (!controller.signal.aborted) setOptions(groupOptions(payload.options ?? []))
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return
      const unavailable = isClientDataUnavailable(cause)
      if (unavailable) setOptions(emptyOptions())
      setLoadFailed(!cached || unavailable)
      setError(cause instanceof TypeError ? "Couldn’t connect to load configuration options." :
        cause instanceof Error ? cause.message : "Failed to load configuration options.")
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [loadAttempt])

  const requestAddOption = (category: CategoryKey) => {
    const label = drafts[category].trim()
    if (!label || saving) return
    if (options[category].some((item) => item.label.toLowerCase() === label.toLowerCase())) return setError("This option already exists.")
    setError(null)
    setPendingAdd({ category, label })
  }

  const addOption = async () => {
    if (!pendingAdd || saving) return
    const { category, label } = pendingAdd
    setSaving(true); setError(null)
    try {
      const payload = await readResponse(await fetch("/api/project-configuration", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ category: categoryApiMap[category], label }) }))
      if (payload.option) setOptions((current) => ({ ...current, [category]: [...current[category], payload.option!] }))
      invalidateClientData("/api/project-configuration")
      setDrafts((current) => ({ ...current, [category]: "" }))
      setPendingAdd(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Failed to add option.") }
    finally { setSaving(false) }
  }

  const deleteOption = async () => {
    if (saving || !pendingDelete) return
    const { category, option } = pendingDelete
    setSaving(true); setDeleteError(null)
    try {
      await readResponse(await fetch(`/api/project-configuration?id=${encodeURIComponent(option.id)}`, { method: "DELETE" }))
      invalidateClientData("/api/project-configuration")
      setOptions((current) => ({ ...current, [category]: current[category].filter((item) => item.id !== option.id) }))
      if (editing?.id === option.id) setEditing(null)
      setPendingDelete(null)
    } catch (cause) { setDeleteError(cause instanceof Error ? cause.message : "Failed to delete option.") }
    finally { setSaving(false) }
  }

  const requestSaveEdit = () => {
    const label = editValue.trim()
    if (!editing || !label || saving) return
    const currentOption = options[editing.category].find((item) => item.id === editing.id)
    if (!currentOption) return
    if (currentOption.label === label) {
      setEditing(null); setEditValue("")
      return
    }
    if (options[editing.category].some((item) => item.id !== editing.id && item.label.toLowerCase() === label.toLowerCase())) return setError("This option already exists.")
    setError(null)
    setPendingEdit({ category: editing.category, id: editing.id, oldLabel: currentOption.label, newLabel: label })
  }

  const saveEdit = async () => {
    if (!pendingEdit || saving) return
    const { category, id, newLabel } = pendingEdit
    setSaving(true); setError(null)
    try {
      const payload = await readResponse(await fetch("/api/project-configuration", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, label: newLabel }) }))
      if (payload.option) {
        invalidateClientData("/api/project-configuration")
        if (category === "terms") void refreshDashboardProjects().catch(() => undefined)
        const updated = payload.option
        setOptions((current) => ({ ...current, [category]: current[category].map((item) => item.id === updated.id ? updated : item) }))
      }
      setEditing(null); setEditValue(""); setPendingEdit(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Failed to update option.") }
    finally { setSaving(false) }
  }

  return <><div className="h-full overflow-y-auto pb-8 pr-1"><div className="mx-auto w-full max-w-6xl space-y-6">
    <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 dark:border-[var(--border)]">
      <div className="flex items-center gap-1.5 text-sm">
        <Link href="/dashboard" className="text-muted-foreground transition-colors hover:text-[var(--brand-primary-fixed)] hover:underline">Project</Link>
        <span className="text-muted-foreground">/</span>
        <span className="font-medium text-foreground">System Configuration</span>
      </div>
      <div><h1 className="font-display text-2xl font-semibold tracking-tight">System Configuration</h1><p className="mt-1 text-sm text-muted-foreground">Manage the choices displayed in the Create Group form.</p></div>
    </div>
    <LandingBannerSettings />
    {error ? <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-300">{error}</div> : null}
    {loading ? <DelayedLoading><p role="status" className="text-sm text-muted-foreground">Loading configuration?</p></DelayedLoading> : loadFailed ? (
      <Button type="button" variant="outline" onClick={() => {
        setLoadFailed(false)
        setLoading(true)
        setError(null)
        setLoadAttempt((attempt) => attempt + 1)
      }}>Retry</Button>
    ) :
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className="overflow-hidden rounded-lg border bg-card lg:col-span-2" aria-labelledby="programs-heading">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h2 id="programs-heading" className="font-display text-base font-semibold">Programs</h2>
          <Button size="sm" disabled={saving} onClick={() => setProgramEditor("new")}><Plus aria-hidden="true" /> Add Program</Button>
        </div>
        <table className="w-full table-fixed border-t text-sm" aria-labelledby="programs-heading">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr>
              <th scope="col" className="w-[40%] px-3 py-2 text-left font-medium sm:px-4">Academic Program</th>
              <th scope="col" className="px-2 py-2 text-left font-medium sm:px-4">Group Types</th>
              <th scope="col" className="w-24 px-3 py-2 text-right font-medium sm:px-4">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y border-t">
            {options.programs.map((option) => (
              <tr key={option.id} className="hover:bg-muted/25">
                <th scope="row" className="px-3 py-2 text-left font-medium break-words sm:px-4">{option.label}</th>
                <td className="px-2 py-2 break-words text-muted-foreground sm:px-4">{option.programGroupTypes?.map(({ label }) => label).join(", ") || "—"}</td>
                <td className="px-2 py-2">
                  <div className="flex justify-end gap-1">
                    <Button size="icon-sm" variant="ghost" disabled={saving} aria-label={`Edit ${option.label}`}
                      onClick={() => setProgramEditor(option)}><Pencil aria-hidden="true" /></Button>
                    <Button size="icon-sm" variant="ghost" disabled={saving} aria-label={`Delete ${option.label}`}
                      onClick={() => setPendingDelete({ category: "programs", option })}><Trash2 aria-hidden="true" /></Button>
                  </div>
                </td>
              </tr>
            ))}
            {!options.programs.length && <tr><td colSpan={3} className="px-4 py-5 text-center text-muted-foreground">No programs configured.</td></tr>}
          </tbody>
        </table>
      </section>
      {categoryDetails.map((category) => {
      const Icon = category.icon
      return <section key={category.key} className="overflow-hidden rounded-xl border bg-card shadow-sm dark:border-[var(--border)] dark:bg-[var(--card)]">
        <div className="flex items-start gap-3 border-b p-4 dark:border-[var(--border)]"><div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[color:rgba(var(--brand-primary-rgb),0.12)] text-[var(--brand-primary-fixed)]"><Icon className="size-5" /></div><div><h2 className="font-display text-base font-semibold">{category.title}</h2><p className="mt-0.5 text-xs text-muted-foreground">{category.description}</p></div></div>
        <div className="space-y-3 p-4"><div className="flex flex-wrap gap-2"><Input aria-label={category.placeholder} value={drafts[category.key]} disabled={saving} onChange={(event) => setDrafts((current) => ({ ...current, [category.key]: event.target.value }))} onKeyDown={(event) => { if (event.key === "Enter") requestAddOption(category.key) }} placeholder={category.placeholder} className="h-9 min-w-36 flex-1" /><Button type="button" size="sm" disabled={saving || !drafts[category.key].trim()} className="h-9 gap-1.5" onClick={() => requestAddOption(category.key)}><Plus className="size-4" /> Add</Button></div>
          <div className="max-h-[204px] space-y-2 overflow-y-auto pr-1">{options[category.key].map((option) => {
            const isEditing = editing?.category === category.key && editing.id === option.id
            return <div key={option.id} className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-2 dark:border-[var(--border)]">
              {isEditing ? <Input autoFocus disabled={saving} value={editValue} onChange={(event) => setEditValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") requestSaveEdit(); if (event.key === "Escape") setEditing(null) }} className="h-8 flex-1" /> : <span className="min-w-0 flex-1 truncate text-sm font-medium">{option.label}</span>}
              {isEditing ? <><button disabled={saving} type="button" className="rounded-md p-1.5 text-emerald-500 hover:bg-emerald-500/10" onClick={requestSaveEdit} aria-label={`Save ${option.label}`}><Check className="size-4" /></button><button disabled={saving} type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted" onClick={() => setEditing(null)} aria-label="Cancel editing"><X className="size-4" /></button></> : <><button disabled={saving} type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => { setEditing({ category: category.key, id: option.id }); setEditValue(option.label) }} aria-label={`Edit ${option.label}`}><Pencil className="size-4" /></button><button disabled={saving} type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-red-500/10 hover:text-red-500" onClick={() => setPendingDelete({ category: category.key, option })} aria-label={`Delete ${option.label}`}><Trash2 className="size-4" /></button></>}
            </div>
          })}{options[category.key].length === 0 ? <div className="rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">No options added yet.</div> : null}</div>
        </div>
      </section>
    })}</div>}
  </div></div>
    {programEditor && <ProgramEditor
      program={programEditor === "new" ? null : programEditor}
      programs={options.programs}
      onCancel={() => setProgramEditor(null)}
      onSaved={(option) => {
        setOptions((current) => ({
          ...current,
          programs: current.programs.some(({ id }) => id === option.id)
            ? current.programs.map((item) => item.id === option.id ? option : item)
            : [...current.programs, option],
        }))
        invalidateClientData("/api/project-configuration")
        setProgramEditor(null)
      }} />}
    <AlertDialog open={Boolean(pendingAdd)} onOpenChange={(open) => { if (!open && !saving) setPendingAdd(null) }}>
      <AlertDialogContent className="max-w-md rounded-xl border-slate-200 bg-white text-slate-950 shadow-2xl dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100">
        <AlertDialogHeader>
          <AlertDialogTitle>Add configuration option?</AlertDialogTitle>
          <AlertDialogDescription className="text-slate-600 dark:text-slate-300">
            Add <span className="font-medium text-slate-900 dark:text-slate-100">{pendingAdd?.label}</span> under {pendingAdd ? categoryDetails.find((item) => item.key === pendingAdd.category)?.title : "this category"}? It will become available in the Coordinator Create Group form.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={saving} onClick={(event) => { event.preventDefault(); void addOption() }}>
            {saving ? <><Loader2 className="mr-2 size-4 animate-spin" />Adding...</> : <><Plus className="mr-2 size-4" />Add option</>}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={Boolean(pendingEdit)} onOpenChange={(open) => { if (!open && !saving) setPendingEdit(null) }}>
      <AlertDialogContent className="max-w-md rounded-xl border-slate-200 bg-white text-slate-950 shadow-2xl dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100">
        <AlertDialogHeader>
          <AlertDialogTitle>Save configuration changes?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-slate-600 dark:text-slate-300">
              <p>This change will appear in the Coordinator Create Group form.</p>
              <div className="rounded-lg border bg-slate-50 p-3 text-sm dark:border-[var(--border)] dark:bg-[var(--background)]">
                <p><span className="text-muted-foreground">Current:</span> <span className="font-medium text-slate-900 dark:text-slate-100">{pendingEdit?.oldLabel}</span></p>
                <p className="mt-1"><span className="text-muted-foreground">New:</span> <span className="font-medium text-[var(--brand-primary-fixed)]">{pendingEdit?.newLabel}</span></p>
              </div>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={saving} onClick={(event) => { event.preventDefault(); void saveEdit() }}>
            {saving ? <><Loader2 className="mr-2 size-4 animate-spin" />Saving...</> : <><Check className="mr-2 size-4" />Save changes</>}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={Boolean(pendingDelete)} onOpenChange={(open) => {
      if (!open && !saving) {
        setPendingDelete(null)
        setDeleteError(null)
      }
    }}>
      <AlertDialogContent className="max-w-md rounded-xl border-slate-200 bg-white text-slate-950 shadow-2xl dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete configuration option?</AlertDialogTitle>
          <AlertDialogDescription className="text-slate-600 dark:text-slate-300">
            <span className="font-medium text-slate-900 dark:text-slate-100">{pendingDelete?.option.label}</span> will be removed from the Coordinator Create Group form. Existing groups will not be changed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {deleteError && <p role="alert" className="text-sm text-destructive">{deleteError}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={saving} onClick={(event) => { event.preventDefault(); void deleteOption() }} className="bg-red-600 text-white hover:bg-red-700 focus:ring-red-600">
            {saving ? <><Loader2 className="mr-2 size-4 animate-spin" />Deleting...</> : <><Trash2 className="mr-2 size-4" />Delete</>}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>
}
