"use client"

import { ProjectSyTerm } from "@/components/projects/project-sy-term"
import { useEffect, useId, useState, type FormEvent } from "react"
import { ArrowLeft, ArrowUpRight, BookOpen, Clock3, FileText, Search, UserRound, Users } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { finalMaterialStatuses, MAX_FINAL_PDF_BYTES, type FinalProject } from "@/lib/final-materials"
import { refreshDashboardProjects } from "@/lib/projects"
import { searchRepository } from "@/lib/repository-search"

type ProjectView = "own" | "review" | "published"

function FinalProjectDetails({ project, mode }: { project: FinalProject; mode: ProjectView }) {
  const router = useRouter()
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const paperUrl = `/api/projects/${project.id}/final-materials`

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = new FormData(event.currentTarget)
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value")
    const file = form.get("paper")
    if (mode === "own" && file instanceof File && file.size > MAX_FINAL_PDF_BYTES) {
      setError("The PDF must be 4 MB or smaller.")
      return
    }
    setError("")
    setSaving(true)
    try {
      const response = await fetch(paperUrl, {
        method: "POST",
        ...(mode === "own" ? { body: form } : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action, remarks: form.get("remarks"), revision: project.revision, confirmed: form.has("confirmed"),
          }),
        }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.error ?? "Could not save the materials. Please try again.")
      }
      if (action === "publish") await refreshDashboardProjects().catch(() => null)
      router.refresh()
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save the materials.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4 text-sm">
      <dl className="grid gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {[
          { label: "Student members", names: project.members, empty: "No members recorded", Icon: Users },
          { label: "Adviser", names: project.advisers, empty: "No adviser recorded", Icon: UserRound },
        ].map(({ label, names, empty, Icon }) => (
          <div key={label} className="min-w-0 rounded-xl border border-border/70 bg-muted/25 p-3">
            <dt className="flex items-center gap-2 font-semibold">
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {label}
            </dt>
            <dd className="mt-2 text-muted-foreground [overflow-wrap:anywhere]">
              {names.length ? (
                <ul className="space-y-1.5">
                  {names.map((name, index) => <li key={index}>{name}</li>)}
                </ul>
              ) : empty}
            </dd>
          </div>
        ))}
      </dl>
      {project.status !== "missing" && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button asChild className="min-h-11">
            <a href={paperUrl} target="_blank" rel="noopener noreferrer">
              <FileText aria-hidden="true" /> View Complete Paper
            </a>
          </Button>
          {project.systemUrl && (
            <Button asChild variant="outline" className="min-h-11">
              <a href={project.systemUrl} target="_blank" rel="noopener noreferrer">
                Open System <ArrowUpRight aria-hidden="true" />
              </a>
            </Button>
          )}
        </div>
      )}
      {project.abstract && <div>
        <h3 className="font-semibold">Abstract</h3>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-muted-foreground">{project.abstract}</p>
      </div>}
      {!!project.keywords?.length && <p className="[overflow-wrap:anywhere]"><strong>Keywords</strong> {project.keywords.join(", ")}</p>}
      {project.remarks && <p className="whitespace-pre-wrap break-words"><strong>Coordinator remarks</strong><br />{project.remarks}</p>}
      {mode === "own" && (project.status === "missing" || project.status === "returned") && (
        <form onSubmit={save} className="max-w-lg space-y-3">
          <label className="block space-y-1">
            <span>Abstract (optional, visible when published)</span>
            <textarea name="abstract" maxLength={3000} rows={4} defaultValue={project.abstract ?? ""} className="block w-full rounded-md border border-input bg-transparent p-2" />
          </label>
          <label className="block space-y-1">
            <span>Keywords (optional, separated by commas)</span>
            <Input name="keywords" maxLength={300} defaultValue={project.keywords?.join(", ")} />
          </label>
          <label className="block space-y-1">
            <span>Complete final paper (PDF, up to 4 MB)</span>
            <Input type="file" name="paper" accept=".pdf,application/pdf" required />
          </label>
          {project.type === "Capstone" && (
            <label className="block space-y-1">
              <span>Deployed system URL</span>
              <Input type="url" name="systemUrl" placeholder="https://example.com" defaultValue={project.systemUrl ?? ""} maxLength={2048} required />
            </label>
          )}
          <Button type="submit" disabled={saving}>{saving ? "Submitting…" : project.status === "returned" ? "Resubmit Final Materials" : "Submit Final Materials"}</Button>
        </form>
      )}
      {mode === "review" && project.status === "pending" && (
        <div className="grid gap-4 border-t pt-4 md:grid-cols-2">
          <form onSubmit={save} className="min-w-0 space-y-3">
            <label className="block space-y-1">
              <span>Coordinator remarks</span>
              <textarea name="remarks" maxLength={4000} required rows={3} className="block w-full rounded-md border border-input bg-transparent p-2" />
            </label>
            <Button type="submit" value="return" variant="outline" disabled={saving}>Return for Revision</Button>
          </form>
          <form onSubmit={save} className="min-w-0 space-y-3">
            <label className="flex items-start gap-2">
              <input type="checkbox" name="confirmed" required className="mt-1" />
              <span>I reviewed the final materials and confirm they may be published.</span>
            </label>
            <Button type="submit" value="publish" disabled={saving}>{saving ? "Saving…" : "Publish to Repository"}</Button>
          </form>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    </div>
  )
}

function ProjectMetadata({ project, showStatus = false }: { project: FinalProject; showStatus?: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-foreground">{project.groupTypeLabel || project.type}</span>
      <span>{project.year}</span>
      {showStatus && <span className="basis-full">{finalMaterialStatuses[project.status]}</span>}
    </span>
  )
}

function FinalProjectCard({ project, mode, excerpt }: {
  project: FinalProject; mode: ProjectView; excerpt: { text: string; highlight: boolean }[]
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="flex h-full min-w-0 flex-col items-start gap-2 rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary dark:text-cyan-300">
            <BookOpen className="size-4" aria-hidden="true" />
          </span>
          <span className="line-clamp-2 w-full min-w-0 font-display text-base font-semibold leading-snug tracking-tight text-foreground [overflow-wrap:anywhere]">
            {project.title}
          </span>
          {excerpt.length > 0 && <span className="line-clamp-3 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            {excerpt.map(({ text, highlight }, index) => highlight
              ? <mark key={index} className="rounded-sm bg-amber-200 px-0.5 text-amber-950 dark:bg-amber-900 dark:text-amber-100">{text}</mark>
              : text)}
          </span>}
          <span className="mt-auto pt-1">
            <ProjectMetadata project={project} showStatus={mode !== "published"} />
            <ProjectSyTerm term={project.syTerm} />
          </span>
        </button>
      </DialogTrigger>
      <DialogContent className={mode === "review" ? "sm:max-w-2xl" : "sm:max-w-xl"}>
        <DialogHeader className="min-w-0 pr-7 text-left">
          <DialogTitle className="leading-snug [overflow-wrap:anywhere]">{project.title}</DialogTitle>
          <DialogDescription asChild>
            <span><ProjectMetadata project={project} showStatus={mode !== "published"} /></span>
          </DialogDescription>
        </DialogHeader>
        <FinalProjectDetails project={project} mode={mode} />
      </DialogContent>
    </Dialog>
  )
}

export function FinalProjectsView({ published = [], own = [], review, viewerId }: {
  published?: FinalProject[]; own?: FinalProject[]; review?: FinalProject[]; viewerId?: string
}) {
  const [tab, setTab] = useState<"published" | "own">("published")
  const [reviewTab, setReviewTab] = useState("final-materials")
  const [query, setQuery] = useState("")
  const [submittedQuery, setSubmittedQuery] = useState("")
  const [type, setType] = useState("")
  const [history, setHistory] = useState<string[]>([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const suggestionsId = useId()
  const historyKey = viewerId ? `tracksphere-repository-search:${viewerId}` : null
  useEffect(() => {
    if (!historyKey) return
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(historyKey) ?? "[]")
      setHistory(Array.isArray(saved) ? saved.filter((value): value is string => typeof value === "string" && value.length <= 240).slice(0, 8) : [])
    } catch {
      setHistory([])
    }
  }, [historyKey])

  const term = query.trim().toLowerCase()
  const additionalTypes = [...new Set(published.map((project) => project.groupTypeLabel || project.type))]
    .filter((label) => label !== "Thesis" && label !== "Capstone")
    .sort((left, right) => left.localeCompare(right))
  const recent = history.filter((value) => value.toLowerCase().includes(term)).slice(0, 4)
  const recentTerms = new Set(recent.map((value) => value.toLowerCase()))
  const related = term.length >= 2 && showSuggestions
    ? searchRepository(published, query, type).flatMap(({ project }) => {
        const title = project.title.toLowerCase()
        if (recentTerms.has(title)) return []
        recentTerms.add(title)
        return [project.title]
      }).slice(0, 5)
    : []
  const suggestions = [...recent.map((value) => ({ value, recent: true })), ...related.map((value) => ({ value, recent: false }))]
  const suggestionsOpen = showSuggestions && suggestions.length > 0
  useEffect(() => {
    if (suggestionsOpen && activeSuggestion >= 0) {
      document.getElementById(`${suggestionsId}-${activeSuggestion}`)?.scrollIntoView({ block: "nearest" })
    }
  }, [activeSuggestion, suggestionsId, suggestionsOpen])

  function submitSearch(value: string) {
    const text = value.trim()
    setQuery(text)
    setSubmittedQuery(text)
    setShowSuggestions(false)
    setActiveSuggestion(-1)
    if (!text) return
    const next = [text, ...history.filter((entry) => entry.toLowerCase() !== text.toLowerCase())].slice(0, 8)
    setHistory(next)
    if (historyKey) {
      try { window.localStorage.setItem(historyKey, JSON.stringify(next)) } catch { /* History still works for this visit. */ }
    }
  }
  const mode = review ? "review" : tab === "own" && own.length ? "own" : "published"
  const reviewProjects = review?.filter((project) => (
    (project.status === "published") === (reviewTab === "published")
  ))
  const results = mode === "published"
    ? searchRepository(published, submittedQuery, type)
    : (reviewProjects ?? own).map((project) => ({ project, excerpt: [] }))
  const reviewEmptyMessage = reviewTab === "published"
    ? "No published projects in your assigned groups yet."
    : "No projects awaiting final materials or review."

  const content = (
    <div className="space-y-4">
      {mode === "published" && (
        <form role="search" onSubmit={(event) => {
          event.preventDefault()
          submitSearch(suggestionsOpen ? suggestions[activeSuggestion]?.value ?? query : query)
        }} className="flex max-w-2xl flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex min-w-0 gap-2 sm:w-80">
            <div className="relative min-w-0 flex-1" onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setShowSuggestions(false)
            }}>
              <Input role="combobox" aria-label="Search published projects" aria-autocomplete="list"
                aria-expanded={suggestionsOpen} aria-controls={suggestionsOpen ? suggestionsId : undefined}
                aria-activedescendant={suggestionsOpen && suggestions[activeSuggestion] ? `${suggestionsId}-${activeSuggestion}` : undefined}
                autoComplete="off" placeholder="Search by title or keyword" maxLength={240} value={query}
                onFocus={() => { setActiveSuggestion(-1); setShowSuggestions(true) }}
                onClick={() => setShowSuggestions(true)}
                onChange={(event) => {
                  const value = event.target.value
                  setQuery(value)
                  if (!value.trim()) setSubmittedQuery("")
                  setActiveSuggestion(-1)
                  setShowSuggestions(true)
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setShowSuggestions(false)
                    setActiveSuggestion(-1)
                  } else if (suggestions.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                    event.preventDefault()
                    setShowSuggestions(true)
                    setActiveSuggestion((index) => event.key === "ArrowDown"
                      ? (index + 1) % suggestions.length
                      : index <= 0 ? suggestions.length - 1 : index - 1)
                  }
                }} />
              {suggestionsOpen && (
                <ul id={suggestionsId} role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md">
                  {suggestions.map(({ value, recent }, index) => {
                    const Icon = recent ? Clock3 : Search
                    return (
                      <li key={value} id={`${suggestionsId}-${index}`} role="option" aria-selected={index === activeSuggestion}>
                        <button type="button" tabIndex={-1} onClick={() => submitSearch(value)}
                          className={`flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent ${index === activeSuggestion ? "bg-accent" : ""}`}>
                          <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="min-w-0 [overflow-wrap:anywhere]">{value}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
            <Button type="submit">Search</Button>
          </div>
          <select aria-label="Filter by project type" value={type} onChange={(event) => setType(event.target.value)} className="h-9 rounded-md border border-input bg-card px-3 text-sm">
            <option value="">All project types</option>
            <option value="Thesis">Thesis</option>
            <option value="Capstone">Capstone</option>
            {additionalTypes.map((label) => <option key={label} value={label}>{label}</option>)}
          </select>
        </form>
      )}
      {results.length ? (
        <div className="grid auto-rows-fr grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {results.map(({ project, excerpt }) => <FinalProjectCard key={`${mode}-${project.id}`} project={project} mode={mode} excerpt={excerpt} />)}
        </div>
      ) : (
        <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
          {review ? reviewEmptyMessage : "No projects found. Try a shorter keyword or check your spelling."}
        </p>
      )}
    </div>
  )

  return (
    <section className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl space-y-5 px-1 pb-8">
        {review && (
          <Button asChild variant="outline" size="sm">
            <Link href="/coordinator">
              <ArrowLeft aria-hidden="true" />
              Back to groups
            </Link>
          </Button>
        )}
        <h1 className="font-display text-2xl font-semibold">{review ? "Completed Projects" : "Project Library"}</h1>
        {review ? (
          <Tabs value={reviewTab} onValueChange={setReviewTab} className="gap-4">
            <TabsList variant="line" aria-label="Completed project views" className="h-auto w-full flex-wrap justify-start gap-4 border-b border-border px-0 sm:gap-6">
              <TabsTrigger value="final-materials" className="min-w-0 flex-none px-1 after:bg-primary">Final Submissions</TabsTrigger>
              <TabsTrigger value="published" className="min-w-0 flex-none px-1 after:bg-primary">Published Projects</TabsTrigger>
            </TabsList>
            <TabsContent value={reviewTab}>{content}</TabsContent>
          </Tabs>
        ) : own.length > 0 ? (
          <Tabs value={mode} onValueChange={(value) => setTab(value === "own" ? "own" : "published")} className="gap-4">
            <TabsList variant="line" aria-label="Repository views" className="w-full justify-start gap-4 border-b border-border px-0 sm:gap-6">
              <TabsTrigger value="published" className="min-w-0 flex-none px-1 after:bg-primary">Published Projects</TabsTrigger>
              <TabsTrigger value="own" className="min-w-0 flex-none whitespace-normal px-1 text-left after:bg-primary">My Group Submissions</TabsTrigger>
            </TabsList>
            <TabsContent value="published">{mode === "published" ? content : null}</TabsContent>
            <TabsContent value="own">{mode === "own" ? content : null}</TabsContent>
          </Tabs>
        ) : content}
      </div>
    </section>
  )
}
