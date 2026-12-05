import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { getFailedProjectForRecipient } from "@/lib/server-project-repository"
import { formatTrustedDate } from "@/lib/trusted-time"

const projectIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

export default async function FailedProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await readAuthenticatedUser()
  if (!user) redirect("/")
  const { id } = await params
  if ((user.role !== "student" && user.role !== "faculty") || !projectIdPattern.test(id)) notFound()
  const project = await getFailedProjectForRecipient(id, user.id)
  if (!project) notFound()

  return (
    <section className="mx-auto w-full max-w-2xl space-y-4 pb-6">
      <Button asChild variant="outline" size="sm">
        <Link href="/dashboard"><ArrowLeft aria-hidden="true" /> Back to dashboard</Link>
      </Button>
      <article className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
        <header className="space-y-2">
          <span className="inline-block rounded-md bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive">Failed</span>
          <h1 className="font-display text-xl font-semibold [overflow-wrap:anywhere]">{project.title}</h1>
          <p className="text-sm text-muted-foreground">
            {project.failedAt ? formatTrustedDate(project.failedAt) : ""}
            {project.recordedBy ? ` · Recorded by ${project.recordedBy}` : ""}
          </p>
        </header>
        <div className="space-y-2 border-t pt-4">
          <h2 className="font-semibold">Coordinator remarks</h2>
          <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{project.failureRemarks}</p>
        </div>
      </article>
    </section>
  )
}
