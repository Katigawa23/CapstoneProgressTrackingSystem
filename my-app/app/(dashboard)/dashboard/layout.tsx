import { getMicrosoftProfilePhoto } from "@backend/repositories/users-repository"
import { STUDENT_ACCESS_COOKIE, readStudentAccessCookie } from "@backend/auth/session"
import { getFacultyAccessState } from "@/lib/server-faculty-verification"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { readAuthenticatedUser } from "@/lib/server-auth"
import {
  getUserScopedProjectCookieKey,
  PROJECT_COOKIE_KEY,
} from "@/lib/projects"

import { DashboardLayoutShell } from "./layout-shell"
import { getDashboardProjectsData } from "./data"
import { isAssignedCoordinator } from "@/lib/server-coordinator-assignments"
import { hasAuthorizedStudentAccess } from "@/lib/server-authorized-students"

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [cookieStore, authenticatedUser, initialProjects] = await Promise.all([
    cookies(),
    readAuthenticatedUser(true),
    getDashboardProjectsData(),
  ])
  if (!authenticatedUser) {
    redirect(readStudentAccessCookie(cookieStore.get(STUDENT_ACCESS_COOKIE)?.value) ? "/student-access-restricted" : "/")
  }
  if (authenticatedUser?.role === "faculty" && (await getFacultyAccessState(authenticatedUser.id)).status !== "approved") redirect("/faculty-verification")
  if (authenticatedUser?.role === "student" && !await hasAuthorizedStudentAccess(authenticatedUser)) redirect("/student-access-restricted")
  const coordinatorMode = authenticatedUser?.id
    ? authenticatedUser.id === "tester-coordinator" || await isAssignedCoordinator(authenticatedUser.id)
    : false
  const selectedProjectId =
    cookieStore.get(
      getUserScopedProjectCookieKey(PROJECT_COOKIE_KEY, authenticatedUser?.id)
    )?.value ?? null
  const initialTeam =
    initialProjects.find((project) => project.id === selectedProjectId) ?? initialProjects[0] ?? null
  const profilePhoto = authenticatedUser ? await getMicrosoftProfilePhoto(authenticatedUser.id) : null

  return (
    <DashboardLayoutShell
      profilePhoto={profilePhoto}
      coordinatorMode={coordinatorMode}
      initialAuthSession={
        authenticatedUser?.id
          ? {
              user: {
                id: authenticatedUser.id,
                name: authenticatedUser.name,
                email: authenticatedUser.email,
                role: authenticatedUser.role,
              },
              tenantId: authenticatedUser.tenantId,
              sessionId: authenticatedUser.sessionId,
              expiresAt: new Date(authenticatedUser.expiresAt).toISOString(),
            }
          : null
      }
      initialProjects={initialProjects}
      initialTeam={initialTeam}
    >
      {children}
    </DashboardLayoutShell>
  )
}
