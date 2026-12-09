"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { coordinatorProgramHref, coordinatorProgramParam } from "@/lib/coordinator-program-context"
import {
  Archive,
  BookOpen,
  ChevronRight,
  LayoutDashboard,
  Map,
  Megaphone,
  FolderCheck,
  Rows3,
  Settings2,
  UserRoundCheck,
  UserCog,
  Users,
} from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuAction,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Separator } from "@/components/ui/separator"
import { CreateProjectDialog } from "@/components/projects/create-project-dialog"
import { ProjectPickerContent } from "@/components/projects/project-picker-content"
import { ProjectSwitcher } from "@/components/projects/project-switcher"
import { isWorkspaceTab, WorkspaceTabsContext } from "@/components/projects/workspace-tabs"
import { getDashboardProjectCollections, type DashboardProject } from "@/lib/projects"
import { useDashboardProjects } from "@/hooks/use-dashboard-projects"
import { canAccessPath, type UserRole } from "@/lib/rbac"
import { cn } from "@/lib/utils"
import { useNotificationCenter } from "@/components/notification-center"
import { AdminAccountDialog } from "@/components/admin-account-dialog"

type NavItem = {
  title: string
  href: string
  icon?: React.ElementType
  imageSrc?: string
  external?: boolean
  children?: NavItem[]
  onSelect?: () => void
}

const projectItems: NavItem[] = [
  {
    title: "Board",
    href: "/dashboard/board",
    icon: LayoutDashboard,
  },
  { title: "Roadmap", href: "/dashboard/roadmap", icon: Map },
  { title: "Backlog", href: "/dashboard/backlog", icon: Rows3},
]

const documentationItems: NavItem[] = [
  { title: "Weekly Journal", href: "/dashboard/journal", icon: BookOpen },
  { title: "Milestones", href: "/dashboard/milestones", icon: FolderCheck },
  { title: "Archive", href: "/dashboard/archive", icon: Archive },
]

const groupItems: NavItem[] = [
  { title: "Members", href: "/dashboard/members", icon: Users },
]

const announcementsItem: NavItem = { title: "Announcements", href: "/dashboard/announcements", icon: Megaphone }

function NavList({ items }: { items: NavItem[] }) {
  const unreadAnnouncements = useNotificationCenter()?.snapshot?.unreadAnnouncementIds.length ?? 0
  const workspace = React.useContext(WorkspaceTabsContext)
  const pathname = usePathname()
  const { isMobile, setOpenMobile } = useSidebar()
  function closeOnSelection(event: React.MouseEvent<HTMLAnchorElement>) {
    if (isMobile && !event.defaultPrevented && event.button === 0 &&
        !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      setOpenMobile(false)
    }
  }

  return (
    <SidebarMenu>
      {[...items].sort((a, b) => a.title.localeCompare(b.title, "en")).map((item) => {
        const active = !item.external && pathname === item.href.split("?")[0]
        const hasActiveChild =
          item.children?.some((child) => pathname === child.href || pathname.startsWith(`${child.href}/`)) ?? false
        const Icon = item.icon
        const imageAlt = `${item.title} logo`

        return (
          <SidebarMenuItem key={item.href}>
            {item.onSelect ? (
              <SidebarMenuButton
                type="button"
                tooltip={item.title}
                aria-haspopup="dialog"
                aria-label={item.title}
                className="rounded-xl px-3 py-2.5 text-slate-600 dark:text-slate-300"
                onClick={() => {
                  if (isMobile) setOpenMobile(false)
                  item.onSelect?.()
                }}
              >
                {Icon ? <Icon className="h-4 w-4" aria-hidden="true" /> : null}
                <span className="group-data-[collapsible=icon]:hidden">{item.title}</span>
              </SidebarMenuButton>
            ) : item.children?.length ? (
              <Collapsible
                defaultOpen={hasActiveChild}
                className="group/collapsible"
              >
                <SidebarMenuButton
                  asChild
                  tooltip={item.title}
                  isActive={active}
                  className="rounded-xl px-3 py-2.5 text-slate-600 hover:text-[var(--brand-primary-fixed)] data-[active=true]:bg-white data-[active=true]:text-[var(--brand-primary-fixed)] data-[active=true]:shadow-sm dark:text-slate-300 dark:hover:text-[var(--brand-link)] dark:data-[active=true]:bg-slate-900 dark:data-[active=true]:text-[var(--brand-link)] group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:gap-0"
                >
                  <Link
                    href={item.href}
                    onClick={closeOnSelection}
                    className="flex items-center gap-2"
                    target={item.external ? "_blank" : undefined}
                    rel={item.external ? "noreferrer noopener" : undefined}
                  >
                    {item.imageSrc ? (
                      <img
                        src={item.imageSrc}
                        alt={imageAlt}
                        className="h-5 w-5 rounded-full object-cover"
                      />
                    ) : Icon ? (
                      <Icon className="h-4 w-4" />
                    ) : null}
                    <span className="group-data-[collapsible=icon]:hidden">{item.title}</span>
                  </Link>
                </SidebarMenuButton>
                <CollapsibleTrigger asChild>
                  <SidebarMenuAction
                    className="text-slate-500 hover:bg-transparent hover:text-[var(--brand-primary-fixed)] dark:text-slate-400 dark:hover:bg-transparent dark:hover:text-[var(--brand-link)] group-data-[collapsible=icon]:hidden"
                    showOnHover={false}
                  >
                    <ChevronRight className="h-4 w-4 shrink-0 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                  </SidebarMenuAction>
                </CollapsibleTrigger>
                <CollapsibleContent className="pt-1">
                  <SidebarMenuSub className="mx-4 mt-1 border-slate-200/90 pl-3 dark:border-slate-800">
                    {item.children.map((child) => {
                      const childActive = pathname === child.href || pathname.startsWith(`${child.href}/`)

                      return (
                        <SidebarMenuSubItem key={child.href}>
                          <SidebarMenuSubButton
                            asChild
                            isActive={childActive}
                            className="h-8 rounded-lg px-3 text-sm font-normal text-slate-600 hover:text-[var(--brand-primary-fixed)] data-[active=true]:bg-white data-[active=true]:text-[var(--brand-primary-fixed)] dark:text-slate-300 dark:hover:text-[var(--brand-link)] dark:data-[active=true]:bg-slate-900 dark:data-[active=true]:text-[var(--brand-link)]"
                          >
                            <Link href={child.href} onClick={closeOnSelection}>
                              <span>{child.title}</span>
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      )
                    })}
                  </SidebarMenuSub>
                </CollapsibleContent>
              </Collapsible>
            ) : (
              <SidebarMenuButton
                asChild
                isActive={active}
                tooltip={item.title}
                className="rounded-xl px-3 py-2.5 text-slate-600 hover:text-[var(--brand-primary-fixed)] data-[active=true]:bg-white data-[active=true]:text-[var(--brand-primary-fixed)] data-[active=true]:shadow-sm dark:text-slate-300 dark:hover:text-[var(--brand-link)] dark:data-[active=true]:bg-slate-900 dark:data-[active=true]:text-[var(--brand-link)] group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:gap-0"
              >
                <Link
                  href={item.href}
                  onClick={closeOnSelection}
                  prefetch={isWorkspaceTab(item.href) || item.href === "/dashboard/system-configuration" ||
                    item.href === "/coordinator/student-management" ? false : undefined}
                  onNavigate={(event) => { if (workspace?.navigate(item.href)) event.preventDefault() }}
                  className="flex items-center gap-2"
                  target={item.external ? "_blank" : undefined}
                  rel={item.external ? "noreferrer noopener" : undefined}
                >
                  {item.imageSrc ? (
                    <img
                      src={item.imageSrc}
                      alt={imageAlt}
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  ) : Icon ? (
                    <Icon className="h-4 w-4" />
                  ) : null}
                  <span className="group-data-[collapsible=icon]:hidden">{item.title}</span>
                  {item.href === "/dashboard/announcements" && unreadAnnouncements > 0 && (
                    <span aria-label={`${unreadAnnouncements} unread announcements`}
                      className="ml-auto rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:right-0 group-data-[collapsible=icon]:top-0">
                      {unreadAnnouncements > 99 ? "99+" : unreadAnnouncements}
                    </span>
                  )}

                </Link>
              </SidebarMenuButton>
            )}
          </SidebarMenuItem>
        )
      })}
    </SidebarMenu>
  )
}

function filterItemsByRole(items: NavItem[], role: UserRole) {
  return items
    .map((item) => ({
      ...item,
      children: item.children?.filter((child) => canAccessPath(role, child.href)),
    }))
    .filter(
      (item) =>
        item.external ||
        canAccessPath(role, item.href) ||
        Boolean(item.children && item.children.length > 0)
    )
}

export function AppSidebar({
  role,
  initialProjects = [],
  initialTeam = null,
  coordinatorMode = false,
  currentUserId,
  createProjectOpen,
  initialCreateProgram,
  setCreateProjectOpen,
}: {
  role: UserRole
  initialProjects?: DashboardProject[]
  initialTeam?: DashboardProject | null
  coordinatorMode?: boolean
  currentUserId?: string | null
  createProjectOpen: boolean
  initialCreateProgram: string
  setCreateProjectOpen: (open: boolean) => void
}) {
  const pathname = usePathname()
  const router = useRouter()
  const { isMobile, setOpenMobile } = useSidebar()
  const {
    adviserOptions,
    adviserOptionsError,
    adviserOptionsLoading,
    adviserSearch,
    createProject,
    createProjectError,
    pendingStudentTransfer,
    confirmStudentTransfer,
    cancelStudentTransfer,
    handleMemberRemove,
    handleMemberSearchChange,
    handleAdviserRemove,
    handleAdviserSelect,
    handleMemberSelect,
    handleProjectTitleChange,
    isCreatingProject,
    memberSearch,
    memberOptions,
    memberOptionsError,
    memberOptionsLoading,
    projectProgram,
    projectSyTerm,
    projectSyTermOther,
    projectTitle,
    projectType,
    projectTypeOther,
    projectYearLevel,
    projects,
    resetCreateProjectForm,
    selectedMembers,
    selectedAdvisers,
    selectProject,
    setAdviserSearch,
    setProjectProgram,
    setProjectSyTerm,
    setProjectSyTermOther,
    setProjectType,
    setProjectTypeOther,
    setProjectYearLevel,
    team,
  } = useDashboardProjects({
    initialProjects,
    initialTeam,
    createProjectOpen,
    initialCreateProgram,
    setCreateProjectOpen,
  })
  const limitRecentProjects = coordinatorMode || role === "faculty" || role === "admin"
  const projectCollections = getDashboardProjectCollections(projects).map((collection) =>
    collection.label === "Recent" && limitRecentProjects
      ? { ...collection, items: collection.items.slice(0, 4) }
      : collection
  )
  const visibleProjectItems = filterItemsByRole(projectItems, role).filter(
    (item) => !coordinatorMode || item.href !== "/dashboard/backlog"
  ).map((item) => coordinatorMode && item.href === "/dashboard/board"
    ? { ...item, href: "/coordinator/board" } : item)
  const isSuperAdmin = currentUserId === "tester-admin"
  const activeCoordinatorProgram = useSearchParams().get(coordinatorProgramParam)
  const [adminAccountOpen, setAdminAccountOpen] = React.useState(false)
  const visibleDocumentationItems = filterItemsByRole(documentationItems, role).filter(
    (item) => !(coordinatorMode || isSuperAdmin) || item.href !== "/dashboard/archive"
  )
  const visibleProjectPickerArchiveItems = filterItemsByRole(
    [{ title: "Archive", href: "/dashboard/projects/archive", icon: Archive }],
    role
  ).filter(() => coordinatorMode && !isSuperAdmin)
  const visibleGroupItems = filterItemsByRole(groupItems, role)
  const isCoordinatorGroupPickerPage = coordinatorMode && (pathname === "/coordinator" || pathname === "/coordinator/student-management" || pathname === "/coordinator/completed-projects")
  const isProjectPickerPage =
    isCoordinatorGroupPickerPage ||
    pathname === "/dashboard/announcements" ||
    pathname === "/dashboard/project-repository" ||
    pathname === "/dashboard" ||
    pathname === "/dashboard/projects" ||
    pathname === "/dashboard/projects/archive" ||
    pathname === "/dashboard/system-configuration" ||
    pathname === "/dashboard/coordinators" ||
    pathname === "/dashboard/faculty-verification"
  const canCreateProjectAccess = coordinatorMode

  return (
    <>
      {isSuperAdmin && adminAccountOpen ? <AdminAccountDialog onClose={() => setAdminAccountOpen(false)} /> : null}
      <CreateProjectDialog
        activeProgram={initialCreateProgram}
        adviserOptions={adviserOptions}
        adviserOptionsError={adviserOptionsError}
        adviserOptionsLoading={adviserOptionsLoading}
        adviserSearch={adviserSearch}
        open={createProjectOpen}
        onOpenChange={(open) => {
          setCreateProjectOpen(open)
          if (!open) {
            resetCreateProjectForm()
          }
        }}
        memberSearch={memberSearch}
        memberOptions={memberOptions}
        memberOptionsError={memberOptionsError}
        memberOptionsLoading={memberOptionsLoading}
        onCreateProject={createProject}
        onAdviserRemove={handleAdviserRemove}
        onAdviserSearchChange={setAdviserSearch}
        onAdviserSelect={handleAdviserSelect}
        onMemberRemove={handleMemberRemove}
        onMemberSearchChange={handleMemberSearchChange}
        onMemberSelect={handleMemberSelect}
        pendingStudentTransfer={pendingStudentTransfer}
        onConfirmStudentTransfer={confirmStudentTransfer}
        onCancelStudentTransfer={cancelStudentTransfer}
        onProjectProgramChange={setProjectProgram}
        onProjectSyTermChange={setProjectSyTerm}
        onProjectSyTermOtherChange={setProjectSyTermOther}
        onProjectTitleChange={handleProjectTitleChange}
        onProjectTypeChange={setProjectType}
        onProjectTypeOtherChange={setProjectTypeOther}
        onProjectYearLevelChange={setProjectYearLevel}
        titleError={createProjectError}
        isSubmitting={isCreatingProject}
        projectProgram={projectProgram}
        projectSyTerm={projectSyTerm}
        projectSyTermOther={projectSyTermOther}
        projectTitle={projectTitle}
        projectType={projectType}
        projectTypeOther={projectTypeOther}
        projectYearLevel={projectYearLevel}
        selectedMembers={selectedMembers}
        selectedAdvisers={selectedAdvisers}
        showAdviserField={coordinatorMode}
        useGroupTerminology={coordinatorMode}
      />

      <Sidebar
        collapsible="icon"
        className="relative top-16 h-[calc(100vh-64px)] shadow-[10px_0_26px_-20px_rgba(15,23,42,0.28)] [--sidebar:#f7fbff] [--sidebar-border:#dbeafe] [--sidebar-accent:#e8f1ff] [--sidebar-accent-foreground:var(--brand-primary-fixed)] [--sidebar-foreground:#334155] dark:shadow-[10px_0_26px_-20px_rgba(0,0,0,0.85)] dark:[--sidebar:var(--background)] dark:[--sidebar-border:#2f2f2f] dark:[--sidebar-accent:var(--surface-hover)] dark:[--sidebar-accent-foreground:#ffffff] dark:[--sidebar-foreground:#e5e5e5]"
      >
        <SidebarHeader className="gap-4 px-3 pt-4 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-1">
          <div className="rounded-xl bg-transparent">
            <ProjectSwitcher
              canCreateProject={canCreateProjectAccess}
              displayName={
                isCoordinatorGroupPickerPage
                  ? "Choose group"
                  : isProjectPickerPage
                    ? "Choose project"
                    : undefined
              }
              onCreateProject={() => {
                if (!canCreateProjectAccess) {
                  return
                }

                setCreateProjectOpen(true)
              }}
              onSelectProject={(projectId) => {
                if (isMobile) setOpenMobile(false)
                selectProject(projectId)
                router.push((coordinatorMode ? "/coordinator/board" : "/dashboard/board") + "?projectId=" + encodeURIComponent(projectId))
              }}
              projects={projects}
              team={team}
            />
          </div>
        </SidebarHeader>

        <SidebarContent className={cn("gap-2", isProjectPickerPage && "flex flex-col")}>
          {isProjectPickerPage ? (
            <>
              <ProjectPickerContent
                collections={projectCollections}
                onSelectProject={(projectId) => {
                  if (isMobile) setOpenMobile(false)
                  selectProject(projectId)
                  router.push((coordinatorMode ? "/coordinator/board" : "/dashboard/board") + "?projectId=" + encodeURIComponent(projectId))
                }}
                projects={projects}
                team={isProjectPickerPage ? null : team}
              />

              {visibleProjectPickerArchiveItems.length > 0 ? (
                <div className="pb-3">
                  <Separator className="bg-[color:rgba(var(--brand-primary-rgb),0.12)] dark:bg-slate-800" />

                  <SidebarGroup>
                    <SidebarGroupLabel className="px-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                      Archive
                    </SidebarGroupLabel>
                    <SidebarGroupContent>
                      <NavList items={visibleProjectPickerArchiveItems} />
                    </SidebarGroupContent>
                  </SidebarGroup>
                </div>
              ) : null}

              {isSuperAdmin ? (
                <div className="pb-3">
                  <Separator className="bg-[color:rgba(var(--brand-primary-rgb),0.12)] dark:bg-slate-800" />
                  <SidebarGroup>
                    <SidebarGroupLabel className="px-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                      Administration
                    </SidebarGroupLabel>
                    <SidebarGroupContent>
                      <NavList
                        items={[
                          {
                            title: "System Configuration",
                            href: "/dashboard/system-configuration",
                            icon: Settings2,
                          },
                          {
                            title: "Faculty Verification",
                            href: "/dashboard/faculty-verification",
                            icon: UserRoundCheck,
                          },
                          {
                            title: "Coordinator Management",
                            href: "/dashboard/coordinators",
                            icon: UserCog,
                          },
                          { title: "Account Settings", href: "/dashboard/admin-account", icon: Settings2, onSelect: () => setAdminAccountOpen(true) },
                          ...(coordinatorMode ? [] : [announcementsItem]),
                        ]}
                      />
                    </SidebarGroupContent>
                  </SidebarGroup>
                </div>
              ) : null}
              {coordinatorMode ? <SidebarGroup>
                <SidebarGroupLabel className="px-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Administration</SidebarGroupLabel>
                <SidebarGroupContent>
                  <NavList items={[
                    { title: "Student Management", href: coordinatorProgramHref("/coordinator/student-management", activeCoordinatorProgram), icon: UserRoundCheck },
                    { title: "Completed Projects", href: "/coordinator/completed-projects", icon: FolderCheck },
                    announcementsItem,
                  ]} />
                </SidebarGroupContent>
              </SidebarGroup> : null}
            </>
          ) : (
            <>
              <SidebarGroup>
                <SidebarGroupLabel className="px-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                  Project
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <NavList items={visibleProjectItems} />
                </SidebarGroupContent>
              </SidebarGroup>

              <Separator className="bg-[color:rgba(var(--brand-primary-rgb),0.12)] dark:bg-slate-800" />

              <SidebarGroup>
                <SidebarGroupLabel className="px-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                  Documentation
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <NavList items={visibleDocumentationItems} />
                </SidebarGroupContent>
              </SidebarGroup>

              <Separator className="bg-[color:rgba(var(--brand-primary-rgb),0.12)] dark:bg-slate-800" />

              <SidebarGroup>
                <SidebarGroupLabel className="px-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                  Groups
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <NavList items={visibleGroupItems} />
                </SidebarGroupContent>
              </SidebarGroup>

            </>
          )}
          {!coordinatorMode && !isSuperAdmin && isProjectPickerPage && (
            <SidebarGroup>
              <SidebarGroupContent>
                <NavList items={[
                  ...(role === "student" || role === "faculty"
                    ? [{ title: "Project Library", href: "/dashboard/project-repository", icon: BookOpen }]
                    : []),
                  announcementsItem,
                ]} />
              </SidebarGroupContent>
            </SidebarGroup>
          )}
        </SidebarContent>

        <SidebarFooter className="hidden px-2 pb-3 pt-0 lg:flex group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-1.5">
          <SidebarTrigger className="h-10 w-full justify-start rounded-xl px-3 text-slate-500 hover:bg-white hover:text-[var(--brand-primary-fixed)] dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-[var(--brand-link)] group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0" />
        </SidebarFooter>

        <SidebarRail />
      </Sidebar>
    </>
  )
}
