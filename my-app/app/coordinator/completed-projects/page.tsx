import { redirect } from "next/navigation"
import { FinalProjectsView } from "@/components/projects/final-projects-view"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { listFinalProjects } from "@/lib/server-final-materials"

export default async function CompletedProjectsPage() {
  const user = await readAuthenticatedUser()
  if (user?.role !== "faculty") redirect("/dashboard")
  return <FinalProjectsView review={await listFinalProjects(user, "review")} />
}
