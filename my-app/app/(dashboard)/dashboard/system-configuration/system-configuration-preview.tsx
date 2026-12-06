"use client"

import { fetchClientJson, invalidateClientData, isClientDataUnavailable, readClientData } from "@/lib/client-data-cache"
import { DelayedLoading } from "@/components/ui/delayed-loading"

import { LandingBannerSettings } from "@/components/landing-banner-settings"

import * as React from "react"
import Link from "next/link"
import { Check, GraduationCap, Loader2, Pencil, Plus, School, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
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
  { key: "programs", title: "Programs", description: "Academic programs available when creating a group.", placeholder: "Add a program", icon: School },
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

function ProgramGroupTypeChoices({ value, onChange, disabled }: {
  value: ProgramGroupTypeOption[]
  onChange: (value: ProgramGroupTypeOption[]) => void
  disabled: boolean
}) {
  const [label, setLabel] = React.useState("")
  const [editingLabel, setEditingLabel] = React.useState<string | null>(null)
  const name = label.trim()
  const workflow = PROGRAM_GROUP_TYPES.find((type) => type.toLowerCase() === name.toLowerCase()) ?? "Research"
  const duplicate = value.some((option) => option.label !== editingLabel && option.label.toLowerCase() === name.toLowerCase())
  return (
    <fieldset disabled={disabled} className="min-w-0 basis-full space-y-2">
      <legend className="mb-1 text-sm font-medium">Group types <span className="text-red-500">*</span></legend>
      <ul className="space-y-1">
        {value.map((option) => (
          <li key={option.label} className="rounded border px-2 pb-2 pt-1 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 break-words font-medium">{option.label}</span>
              <Button type="button" variant="ghost" size="icon" className="ml-auto size-8 shrink-0"
                aria-label={"Rename " + option.label} onClick={() => {
                  setEditingLabel(option.label)
                  setLabel(option.label)
                }}><Pencil className="size-4" /></Button>
              <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" aria-label={"Remove " + option.label}
                onClick={() => {
                  onChange(value.filter((item) => item.label !== option.label))
                  if (editingLabel === option.label) {
                    setEditingLabel(null)
                    setLabel("")
                  }
                }}><X className="size-4" /></Button>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={option.requiresResearchApproach ?? (option.workflow === "Thesis")}
                aria-label={`Require research approach for ${option.label}`}
                onChange={(event) => {
                  const requiresResearchApproach = event.target.checked
                  onChange(value.map((item) => item.label === option.label ? { ...item, requiresResearchApproach } : item))
                }} />
              Require research approach
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Group type name" placeholder="Group type name" maxLength={PROJECT_METADATA_MAX_LENGTH}
          value={label} onChange={(event) => setLabel(event.target.value)} className="h-9 min-w-36 flex-1" />
        <Button type="button" size="sm" variant="outline"
          disabled={!name || duplicate || (!editingLabel && value.length >= 30) || ["other", "__other__"].includes(name.toLowerCase())}
          onClick={() => {
            onChange(editingLabel
              ? value.map((item) => item.label === editingLabel ? { ...item, label: name, workflow } : item)
              : [...value, { label: name, workflow }])
            setEditingLabel(null)
            setLabel("")
          }}>{editingLabel ? "Save group type name" : <><Plus className="size-4" /> Add group type</>}</Button>
      </div>
      {duplicate && <p className="text-sm text-destructive">This group type already exists.</p>}
    </fieldset>
  )
}

export function SystemConfigurationPreview() {
  const [options, setOptions] = React.useState<OptionState>(emptyOptions)
  const [drafts, setDrafts] = React.useState<Record<CategoryKey, string>>({ programs: "", yearLevels: "", terms: "" })
  const [editing, setEditing] = React.useState<{ category: CategoryKey; id: string } | null>(null)
  const [editValue, setEditValue] = React.useState("")
  const [newProgramType, setNewProgramType] = React.useState<ProgramGroupTypeOption[]>([])
  const [editProgramType, setEditProgramType] = React.useState<ProgramGroupTypeOption[]>([])
  const [loading, setLoading] = React.useState(true)
  const [loadFailed, setLoadFailed] = React.useState(false)
  const [loadAttempt, setLoadAttempt] = React.useState(0)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [deleteError, setDeleteError] = React.useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = React.useState<{ category: CategoryKey; option: ConfigOption } | null>(null)
  const [pendingAdd, setPendingAdd] = React.useState<{ category: CategoryKey; label: string; programGroupTypes?: ProgramGroupTypeOption[] } | null>(null)
  const [pendingEdit, setPendingEdit] = React.useState<{ category: CategoryKey; id: string; oldLabel: string; newLabel: string; oldType?: ProgramGroupTypeOption[] | null; programGroupTypes?: ProgramGroupTypeOption[] } | null>(null)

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
    if (category === "programs" && !newProgramType.length) return setError("Select at least one group type for this program.")
    if (options[category].some((item) => item.label.toLowerCase() === label.toLowerCase())) return setError("This option already exists.")
    setError(null)
    setPendingAdd({ category, label, programGroupTypes: category === "programs" ? newProgramType : undefined })
  }

  const addOption = async () => {
    if (!pendingAdd || saving) return
    const { category, label, programGroupTypes } = pendingAdd
    setSaving(true); setError(null)
    try {
      const payload = await readResponse(await fetch("/api/project-configuration", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ category: categoryApiMap[category], label, programGroupTypes }) }))
      if (payload.option) setOptions((current) => ({ ...current, [category]: [...current[category], payload.option!] }))
      invalidateClientData("/api/project-configuration")
      setDrafts((current) => ({ ...current, [category]: "" }))
      if (category === "programs") setNewProgramType([])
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
    const programGroupTypes = editing.category === "programs" ? editProgramType : undefined
    if (editing.category === "programs" && !programGroupTypes?.length) return setError("Select at least one group type for this program.")
    if (currentOption.label === label && (!programGroupTypes || JSON.stringify(currentOption.programGroupTypes) === JSON.stringify(programGroupTypes))) {
      setEditing(null); setEditValue("")
      return
    }
    if (options[editing.category].some((item) => item.id !== editing.id && item.label.toLowerCase() === label.toLowerCase())) return setError("This option already exists.")
    setError(null)
    setPendingEdit({ category: editing.category, id: editing.id, oldLabel: currentOption.label, newLabel: label, oldType: currentOption.programGroupTypes, programGroupTypes })
  }

  const saveEdit = async () => {
    if (!pendingEdit || saving) return
    const { category, id, newLabel, programGroupTypes } = pendingEdit
    setSaving(true); setError(null)
    try {
      const payload = await readResponse(await fetch("/api/project-configuration", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, label: newLabel, programGroupTypes }) }))
      if (payload.option) {
        invalidateClientData("/api/project-configuration")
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
    <div className="grid items-start gap-4 lg:grid-cols-2">{categoryDetails.map((category) => {
      const Icon = category.icon
      return <section key={category.key} className={`overflow-hidden rounded-xl border bg-card shadow-sm dark:border-[var(--border)] dark:bg-[var(--card)] ${category.key === "programs" ? "lg:col-span-2" : ""}`}>
        <div className="flex items-start gap-3 border-b p-4 dark:border-[var(--border)]"><div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[color:rgba(var(--brand-primary-rgb),0.12)] text-[var(--brand-primary-fixed)]"><Icon className="size-5" /></div><div><h2 className="font-display text-base font-semibold">{category.title}</h2><p className="mt-0.5 text-xs text-muted-foreground">{category.description}</p></div></div>
        <div className="space-y-3 p-4"><div className="flex flex-wrap gap-2"><Input aria-label={category.placeholder} value={drafts[category.key]} disabled={saving} onChange={(event) => setDrafts((current) => ({ ...current, [category.key]: event.target.value }))} onKeyDown={(event) => { if (event.key === "Enter") requestAddOption(category.key) }} placeholder={category.placeholder} className="h-9 min-w-36 flex-1" />{category.key === "programs" && <ProgramGroupTypeChoices value={newProgramType} onChange={setNewProgramType} disabled={saving} />}<Button type="button" size="sm" disabled={saving || !drafts[category.key].trim() || (category.key === "programs" && !newProgramType.length)} className="h-9 gap-1.5" onClick={() => requestAddOption(category.key)}><Plus className="size-4" /> Add</Button></div>
          <div className="max-h-[204px] space-y-2 overflow-y-auto pr-1">{options[category.key].map((option) => {
            const isEditing = editing?.category === category.key && editing.id === option.id
            return <div key={option.id} className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-2 dark:border-[var(--border)]">
              {isEditing ? <Input autoFocus disabled={saving} value={editValue} onChange={(event) => setEditValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") requestSaveEdit(); if (event.key === "Escape") setEditing(null) }} className="h-8 flex-1" /> : <span className="min-w-0 flex-1 truncate text-sm font-medium">{option.label}</span>}
              {category.key === "programs" && (isEditing ? <ProgramGroupTypeChoices value={editProgramType} onChange={setEditProgramType} disabled={saving} /> : <span className="text-xs text-muted-foreground">{option.programGroupTypes?.map(({ label }) => label).join(", ")}</span>)}
              {isEditing ? <><button disabled={saving} type="button" className="rounded-md p-1.5 text-emerald-500 hover:bg-emerald-500/10" onClick={requestSaveEdit} aria-label={`Save ${option.label}`}><Check className="size-4" /></button><button disabled={saving} type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted" onClick={() => setEditing(null)} aria-label="Cancel editing"><X className="size-4" /></button></> : <><button disabled={saving} type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => { setEditing({ category: category.key, id: option.id }); setEditValue(option.label); setEditProgramType(option.programGroupTypes ?? []) }} aria-label={`Edit ${option.label}`}><Pencil className="size-4" /></button><button disabled={saving} type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-red-500/10 hover:text-red-500" onClick={() => setPendingDelete({ category: category.key, option })} aria-label={`Delete ${option.label}`}><Trash2 className="size-4" /></button></>}
            </div>
          })}{options[category.key].length === 0 ? <div className="rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">No options added yet.</div> : null}</div>
        </div>
      </section>
    })}</div>}
  </div></div>
    <AlertDialog open={Boolean(pendingAdd)} onOpenChange={(open) => { if (!open && !saving) setPendingAdd(null) }}>
      <AlertDialogContent className="max-w-md rounded-xl border-slate-200 bg-white text-slate-950 shadow-2xl dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100">
        <AlertDialogHeader>
          <AlertDialogTitle>Add configuration option?</AlertDialogTitle>
          <AlertDialogDescription className="text-slate-600 dark:text-slate-300">
            Add <span className="font-medium text-slate-900 dark:text-slate-100">{pendingAdd?.label}</span>{pendingAdd?.programGroupTypes && ` (${pendingAdd.programGroupTypes.map(({ label }) => label).join(", ")})`} under {pendingAdd ? categoryDetails.find((item) => item.key === pendingAdd.category)?.title : "this category"}? It will become available in the Coordinator Create Group form.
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
                <p><span className="text-muted-foreground">Current:</span> <span className="font-medium text-slate-900 dark:text-slate-100">{pendingEdit?.oldLabel}{pendingEdit?.oldType && ` (${pendingEdit.oldType.map(({ label }) => label).join(", ")})`}</span></p>
                <p className="mt-1"><span className="text-muted-foreground">New:</span> <span className="font-medium text-[var(--brand-primary-fixed)]">{pendingEdit?.newLabel}{pendingEdit?.programGroupTypes && ` (${pendingEdit.programGroupTypes.map(({ label }) => label).join(", ")})`}</span></p>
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
