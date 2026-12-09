import { getFacultyAccessState } from "@/lib/server-faculty-verification"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { DashboardLayoutShell } from "@/app/(dashboard)/dashboard/layout-shell"
import { getDashboardProjectsData } from "@/app/(dashboard)/dashboard/data"
import { getUserScopedProjectCookieKey, PROJECT_COOKIE_KEY } from "@/lib/projects"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { isAssignedCoordinator } from "@/lib/server-coordinator-assignments"
import { getMicrosoftProfilePhoto } from "@backend/repositories/users-repository"
import { hasAuthorizedStudentAccess } from "@/lib/server-authorized-students"

export default async function CoordinatorLayout({ children }: { children: React.ReactNode }) {
  const [cookieStore, user, initialProjects] = await Promise.all([
    cookies(),
    readAuthenticatedUser(true),
    getDashboardProjectsData(),
  ])

  if (!user) redirect("/")
  if (user.role === "student" && !await hasAuthorizedStudentAccess(user)) redirect("/student-access-restricted")
  if (user.role === "faculty" && (await getFacultyAccessState(user.id)).status !== "approved") redirect("/faculty-verification")
  if (user.id !== "tester-coordinator" && !(await isAssignedCoordinator(user.id))) redirect("/dashboard")

  const selectedProjectId =
    cookieStore.get(getUserScopedProjectCookieKey(PROJECT_COOKIE_KEY, user.id))?.value ?? null
  const initialTeam =
    initialProjects.find((project) => project.id === selectedProjectId) ?? initialProjects[0] ?? null

  return (
    <DashboardLayoutShell
      coordinatorMode
      profilePhoto={await getMicrosoftProfilePhoto(user.id)}
      initialAuthSession={{
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
        tenantId: user.tenantId,
        sessionId: user.sessionId,
        expiresAt: new Date(user.expiresAt).toISOString(),
      }}
      initialProjects={initialProjects}
      initialTeam={initialTeam}
    >
      {children}
    </DashboardLayoutShell>
  )
}
