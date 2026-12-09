"use client"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { isSuperAdminViewer } from "@backend/auth/access-control"

import { AppSidebar } from "@/components/app-sidebar"
import { ThemeSwitch } from "@/components/theme-switch"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { WorkspaceTabOutlet, WorkspaceTabsProvider } from "@/components/projects/workspace-tabs"

import { Button } from "@/components/ui/button"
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

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  clearClientAuthSession,
  isClientSessionReplaced,
  markClientSessionReplaced,
  markDashboardSessionBootstrapped,
  readClientAuthSession,
  saveClientAuthSession,
  subscribeToAuthChange,
  type AuthSession,
} from "@/lib/auth-client"
import { type DashboardProject } from "@/lib/projects"
import { RoleProvider } from "@/lib/role-context"
import { canAccessPath, isUserRole, roleLabels, type UserRole } from "@/lib/rbac"
import { NotificationMenu } from "@/components/notification-menu"
import { NotificationCenter } from "@/components/notification-center"

function ProfileMenu({
  photo,
  session,
  pathname,
  disabled = false,
}: {
  photo?: string | null
  session: AuthSession | null
  pathname: string
  disabled?: boolean
}) {
  const [mounted, setMounted] = React.useState(false)
  const [logoutDialogOpen, setLogoutDialogOpen] = React.useState(false)
  const initials = (session?.user.name ?? "")
    .trim()
    .split(/\s+/)
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase() || "KM"

  React.useEffect(() => {
    setMounted(true)
  }, [])

  const handleLogout = React.useCallback(async () => {
    clearClientAuthSession()
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    }).catch(() => undefined)
    window.location.replace("/")
  }, [])

  const avatar = (
    <Avatar className="size-9">
      {photo ? <AvatarImage src={photo} alt="" className="object-cover" /> : null}
      <AvatarFallback className="text-xs tracking-tight">{initials}</AvatarFallback>
    </Avatar>
  )

  if (!mounted) {
    return (
      <Button variant="ghost" className="h-9 w-9 rounded-full p-0" disabled={disabled}>
        {avatar}
      </Button>
    )
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-9 w-9 rounded-full p-0" disabled={disabled} aria-label={session?.user.name ?? "My Account"}>
            {avatar}
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>
            <div className="font-medium">{session?.user.name ?? "My Account"}</div>
            {session?.user.email ? (
              <div className="text-xs font-normal text-muted-foreground">{session.user.email}</div>
            ) : null}
          </DropdownMenuLabel>
          {session?.user.id && !isSuperAdminViewer(session.user.id) ? (
            <DropdownMenuItem asChild>
              <Link href={pathname === "/dashboard/profile" ? pathname : { pathname: "/dashboard/profile", query: { from: pathname } }}>Profile</Link>
            </DropdownMenuItem>
          ) : null}

          <DropdownMenuSeparator />

          <DropdownMenuItem onClick={() => setLogoutDialogOpen(true)}>
            Logout
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={logoutDialogOpen} onOpenChange={setLogoutDialogOpen}>
        <AlertDialogContent className="max-w-sm rounded-[2px] border-slate-200 bg-white text-slate-950 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100">
          <AlertDialogHeader className="place-items-start text-left">
            <AlertDialogTitle>Logout?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-600 dark:text-slate-300">
              Are you sure you want to logout?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm" className="rounded-[2px]">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              size="sm"
              className="rounded-[2px]"
              onClick={() => void handleLogout()}
              style={{
                backgroundColor: "var(--brand-primary-fixed)",
                color: "var(--brand-primary-fixed-foreground)",
              }}
            >
              Logout
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function AccessDenied({ role }: { role: UserRole }) {
  return (
    <div className="rounded-lg border bg-card p-6">
      <h2 className="font-display text-lg font-semibold tracking-tight">Access denied</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        The {roleLabels[role]} role cannot open this page. Go back to the landing page and choose the
        correct role, or update permissions in{" "}
        <code className="rounded bg-muted px-1 py-0.5">lib/rbac.ts</code>.
      </p>
    </div>
  )
}

export const OpenProjectCreationContext = React.createContext<((program?: string) => void) | null>(null)

export function DashboardLayoutClient({
  children,
  initialAuthSession,
  profilePhoto,
  initialProjects,
  initialTeam,
  coordinatorMode = false,
}: {
  children: React.ReactNode
  initialAuthSession: AuthSession | null
  profilePhoto?: string | null
  initialProjects: DashboardProject[]
  initialTeam: DashboardProject | null
  coordinatorMode?: boolean
}) {
  const pathname = usePathname()
  const [session, setSession] = React.useState<AuthSession | null>(initialAuthSession)
  const [authLoading, setAuthLoading] = React.useState(!initialAuthSession)
  const [createProjectOpen, setCreateProjectOpen] = React.useState(false)
  const [initialCreateProgram, setInitialCreateProgram] = React.useState("")
  const openProjectCreation = React.useCallback((program = "") => {
    setInitialCreateProgram(program)
    setCreateProjectOpen(true)
  }, [])
  const activeSessionIdentityRef = React.useRef<string | null>(null)
  const sessionInitializedRef = React.useRef(false)
  React.useEffect(() => {
    const serverSession = initialAuthSession
    if (!sessionInitializedRef.current && serverSession?.user.role === "student" &&
      serverSession.sessionId && readClientAuthSession()?.sessionId !== serverSession.sessionId) {
      saveClientAuthSession(serverSession.user, serverSession.tenantId, serverSession.sessionId)
    }
    const syncSession = () => {
      if (isClientSessionReplaced()) {
        window.location.replace("/?sessionReplaced=1")
        return
      }

      const nextSession = readClientAuthSession()

      if (!nextSession) {
        if (!sessionInitializedRef.current && initialAuthSession) {
          setSession(initialAuthSession)
          markDashboardSessionBootstrapped()
          setAuthLoading(false)
          sessionInitializedRef.current = true
          return
        }

        window.location.replace("/")
        return
      }

      const nextIdentity = nextSession.sessionId ?? `${nextSession.user.id}:${nextSession.expiresAt}`
      if (
        sessionInitializedRef.current &&
        activeSessionIdentityRef.current &&
        activeSessionIdentityRef.current !== nextIdentity
      ) {
        markClientSessionReplaced()
        window.location.replace("/?sessionReplaced=1")
        return
      }

      activeSessionIdentityRef.current = nextIdentity
      sessionInitializedRef.current = true
      setSession(nextSession)
      markDashboardSessionBootstrapped()
      setAuthLoading(false)
    }

    syncSession()
    const unsubscribe = subscribeToAuthChange(syncSession)

    return () => {
      unsubscribe()
    }
  }, [initialAuthSession])

  React.useEffect(() => {
    if (!session?.sessionId) return

    let checking = false
    const verifyServerSession = async () => {
      if (checking) return
      checking = true
      try {
        const response = await fetch("/api/auth/session", {
          credentials: "include",
          cache: "no-store",
        })
        if (response.status === 401) {
          clearClientAuthSession()
          markClientSessionReplaced()
          window.location.replace("/?sessionReplaced=1")
        }
        if (response.status === 403) window.location.replace("/student-access-restricted")
      } catch {
        // A temporary network problem must not sign out a valid session.
      } finally {
        checking = false
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === "visible") void verifyServerSession()
    }
    const intervalId = window.setInterval(() => void verifyServerSession(), 10_000)
    window.addEventListener("focus", verifyServerSession)
    document.addEventListener("visibilitychange", handleVisibility)
    void verifyServerSession()

    return () => {
      window.clearInterval(intervalId)
      window.removeEventListener("focus", verifyServerSession)
      document.removeEventListener("visibilitychange", handleVisibility)
    }
  }, [session?.sessionId])

  const role: UserRole = isUserRole(session?.user.role) ? session.user.role : "student"
  const isProfilePage = pathname === "/dashboard/profile"
  const isFailedProjectPage = pathname.startsWith("/dashboard/failed-projects/")
  const hideWorkspaceSidebar = isProfilePage || isFailedProjectPage
  const isCoordinatorRestrictedPath =
    pathname === "/dashboard/backlog" ||
    pathname.startsWith("/dashboard/backlog/") ||
    pathname === "/dashboard/archive" ||
    pathname.startsWith("/dashboard/archive/")
  const isCoordinatorOnlyPath =
    pathname === "/dashboard/projects/archive" ||
    pathname.startsWith("/dashboard/projects/archive/")
  const hasAccess = coordinatorMode
    ? !isCoordinatorRestrictedPath
    : !isCoordinatorOnlyPath && canAccessPath(role, pathname)

  return (
    <RoleProvider
      role={role}
      coordinatorMode={coordinatorMode}
      taskReadOnly={!session?.user.id || coordinatorMode || isSuperAdminViewer(session.user.id)}
    >
      <SidebarProvider>
        <NotificationCenter key={session?.user.id ?? ""} enabled={Boolean(session?.user.id) && !authLoading}>
        <OpenProjectCreationContext.Provider value={coordinatorMode ? openProjectCreation : null}>
        <header className="fixed inset-x-0 top-0 z-50 flex h-16 items-center border-b bg-background/80 px-2 shadow-sm backdrop-blur-md dark:border-[var(--border)] dark:bg-[var(--background)] dark:shadow-none sm:px-6">
          <div className="flex min-w-0 items-center gap-1 sm:gap-3">
            {!hideWorkspaceSidebar && <SidebarTrigger className="size-10 shrink-0 lg:hidden" />}
            <Link
              href={coordinatorMode ? "/coordinator" : hideWorkspaceSidebar ? "/dashboard" : "/dashboard/board"}
              className="flex items-center font-display text-lg font-extrabold tracking-tight sm:text-2xl"
            >
              <span>
                <span style={{ color: "var(--logo-track)" }}>Track</span>
                <span style={{ color: "var(--logo-sphere)" }}>Sphere</span>
              </span>
            </Link>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <ThemeSwitch iconOnly disabled={authLoading} />

            <NotificationMenu disabled={authLoading} />

            <ProfileMenu photo={session?.user.id === initialAuthSession?.user.id ? profilePhoto : null} session={session} pathname={pathname} disabled={authLoading} />
          </div>
        </header>

        <WorkspaceTabsProvider key={session ? JSON.stringify([session.user.id, session.sessionId ?? session.expiresAt]) : ""} projectId={initialTeam?.id ?? null}>
        {!hideWorkspaceSidebar && <AppSidebar
          role={role}
          currentUserId={session?.user.id}
          initialProjects={initialProjects}
          initialTeam={initialTeam}
          coordinatorMode={coordinatorMode}
          createProjectOpen={coordinatorMode && createProjectOpen}
          initialCreateProgram={initialCreateProgram}
          setCreateProjectOpen={(open) => {
            if (!open) setInitialCreateProgram("")
            setCreateProjectOpen(open)
          }}
        />}

        <SidebarInset className={`min-w-0 bg-gradient-to-br from-slate-50 to-[color:rgba(var(--brand-primary-rgb),0.08)] pt-16 dark:from-background dark:to-background ${hideWorkspaceSidebar ? "min-h-dvh" : "h-dvh overflow-hidden"}`}>
          <div
            className={`flex min-w-0 flex-col px-3 py-4 sm:p-6 xl:px-8 xl:py-6 2xl:px-10 ${
              hideWorkspaceSidebar ? "" : "h-full min-h-0 overflow-y-auto"
            }`}
          >
            {authLoading
              ? null
              : hasAccess
                ? <WorkspaceTabOutlet>{children}</WorkspaceTabOutlet>
                : <AccessDenied role={role} />}
          </div>
        </SidebarInset>
        </WorkspaceTabsProvider>
        </OpenProjectCreationContext.Provider>
        </NotificationCenter>
      </SidebarProvider>
    </RoleProvider>
  )
}
