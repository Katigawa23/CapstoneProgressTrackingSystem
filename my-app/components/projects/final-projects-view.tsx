"use client"

import { useState, type FormEvent } from "react"
import { ArrowLeft, ArrowUpRight, BookOpen, ChevronDown, FileText, UserRound, Users } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { finalMaterialStatuses, MAX_FINAL_PDF_BYTES, type FinalProject } from "@/lib/final-materials"
import { refreshDashboardProjects } from "@/lib/projects"

function FinalProjectCard({ project, mode }: { project: FinalProject; mode: "own" | "review" | "published" }) {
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
    <details className="group/project min-w-0 rounded-2xl border border-border bg-card shadow-sm">
      <summary className="flex cursor-pointer list-none items-start gap-3 rounded-2xl p-4 transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:p-5 [&::-webkit-details-marker]:hidden">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary dark:text-cyan-300">
          <BookOpen className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg font-semibold leading-tight [overflow-wrap:anywhere]">{project.title}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-foreground">{project.type}</span>
            <span>{project.year}</span>
            {mode !== "published" && <span className="basis-full sm:basis-auto">{finalMaterialStatuses[project.status]}</span>}
          </span>
        </span>
        <ChevronDown className="mt-1 size-5 shrink-0 text-muted-foreground transition-transform group-open/project:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="space-y-4 border-t border-border p-4 text-sm sm:p-5">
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
        {project.remarks && <p className="whitespace-pre-wrap break-words"><strong>Coordinator remarks</strong><br />{project.remarks}</p>}
        {mode === "own" && (project.status === "missing" || project.status === "returned") && (
          <form onSubmit={save} className="max-w-lg space-y-3">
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
    </details>
  )
}

export function FinalProjectsView({ published = [], own = [], review }: {
  published?: FinalProject[]; own?: FinalProject[]; review?: FinalProject[]
}) {
  const [tab, setTab] = useState<"published" | "own">("published")
  const [query, setQuery] = useState("")
  const [type, setType] = useState("")
  const mode = review ? "review" : tab === "own" && own.length ? "own" : "published"
  const search = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const projects = review ?? (mode === "own" ? own : published.filter((project) => {
    const keywords = [project.title, ...project.members, ...project.advisers].join(" ").toLowerCase()
    return (!type || type === project.type) && search.every((word) => keywords.includes(word))
  }))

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
        <h1 className="font-display text-2xl font-semibold">{review ? "Completed Projects" : "Project Repository"}</h1>
        {!review && own.length > 0 && (
          <nav aria-label="Repository views" className="flex flex-wrap gap-2">
            <Button variant={mode === "published" ? "default" : "outline"} aria-pressed={mode === "published"} onClick={() => setTab("published")}>Published Projects</Button>
            <Button variant={mode === "own" ? "default" : "outline"} aria-pressed={mode === "own"} onClick={() => setTab("own")}>My Group Submissions</Button>
          </nav>
        )}
        {mode === "published" && (
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <Input aria-label="Search published projects" placeholder="Search by title or keyword" value={query} onChange={(event) => setQuery(event.target.value)} />
            <select aria-label="Filter by project type" value={type} onChange={(event) => setType(event.target.value)} className="h-9 rounded-md border border-input bg-card px-3 text-sm">
              <option value="">All project types</option>
              <option value="Thesis">Thesis</option>
              <option value="Capstone">Capstone</option>
            </select>
          </div>
        )}
        <div className="space-y-3">
          {projects.map((project) => <FinalProjectCard key={`${mode}-${project.id}-${project.status}-${project.revision}`} project={project} mode={mode} />)}
          {projects.length === 0 && <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
            {review ? "No completed projects in your assigned groups yet." : "No published projects match your search."}
          </p>}
        </div>
      </div>
    </section>
  )
}
