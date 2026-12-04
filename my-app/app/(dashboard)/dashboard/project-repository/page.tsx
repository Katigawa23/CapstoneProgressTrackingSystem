import { redirect } from "next/navigation"
import { FinalProjectsView } from "@/components/projects/final-projects-view"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { listFinalProjects } from "@/lib/server-final-materials"

export default async function ProjectRepositoryPage() {
  const user = await readAuthenticatedUser()
  if (user?.role !== "student" && user?.role !== "faculty") redirect("/dashboard")
  const [published, own] = await Promise.all([
    listFinalProjects(user, "published"),
    user.role === "student" ? listFinalProjects(user, "own") : [],
  ])
  return <FinalProjectsView published={published} own={own} viewerId={user.id} />
}
