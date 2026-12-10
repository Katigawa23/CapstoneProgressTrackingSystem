"use client"

import { fetchClientJson } from "@/lib/client-data-cache"
import { studentOptionsChangedEvent } from "@/lib/coordinator-program-context"

import * as React from "react"

import { readClientAuthSession, type AuthenticatedUser } from "@/lib/auth-client"
import type { ResearchApproach } from "@/lib/projects"
import {
  cacheDashboardProjects,
  createDashboardProject,
  getDashboardProjects,
  getDashboardProject,
  getSelectedDashboardProjectId,
  OTHER_PROJECT_OPTION,
  PROJECT_CHANGE_EVENT,
  PROJECTS_CHANGE_EVENT,
  setDashboardProject,
  type DashboardProject,
} from "@/lib/projects"
import { validateDisplayName } from "@/lib/text-validation"

export type ProjectMemberOption = {
  id: string
  email: string
  name: string
  role: string
  canCreateSprint: boolean
  authorizedStudentId?: string
  yearLevel?: string
  accessLabel?: "Authorized" | "Active"
  profilePhoto?: string | null
}

function normalizeMemberIdentity(value: string) {
  return value.trim().toLowerCase()
}

function isCurrentUserMemberOption(
  member: ProjectMemberOption,
  currentUser: AuthenticatedUser | null | undefined
) {
  if (!currentUser) {
    return false
  }

  const currentUserId = normalizeMemberIdentity(currentUser.id)
  const currentUserEmail = normalizeMemberIdentity(currentUser.email)
  const memberId = normalizeMemberIdentity(member.id)
  const memberEmail = normalizeMemberIdentity(member.email)

  return (
    (currentUserId.length > 0 && memberId === currentUserId) ||
    (currentUserEmail.length > 0 && memberEmail === currentUserEmail)
  )
}

function canViewMemberOption(
  member: ProjectMemberOption,
  currentUser: AuthenticatedUser | null | undefined
) {
  if (currentUser?.role !== "faculty") {
    return true
  }

  return member.role === "student"
}

export function useDashboardProjects({
  initialProjects = [],
  initialTeam = null,
  createProjectOpen,
  initialCreateProgram = "",
  setCreateProjectOpen,
}: {
  initialProjects?: DashboardProject[]
  initialTeam?: DashboardProject | null
  createProjectOpen: boolean
  initialCreateProgram?: string
  setCreateProjectOpen: (open: boolean) => void
}) {
  const [projects, setProjects] = React.useState<DashboardProject[]>(initialProjects)
  const [team, setTeam] = React.useState<DashboardProject | null>(initialTeam)
  const [projectTitle, setProjectTitle] = React.useState("")
  const [projectProgram, setProjectProgram] = React.useState("")
  const [manualYearLevel, setProjectYearLevel] = React.useState("")
  const [projectSyTerm, setProjectSyTerm] = React.useState("")
  const [projectSyTermOther, setProjectSyTermOther] = React.useState("")
  const [projectType, setProjectType] = React.useState("")
  const [projectTypeOther, setProjectTypeOther] = React.useState("")
  const projectYearLevel = manualYearLevel
  const [memberSearch, setMemberSearch] = React.useState("")
  const [studentProgram, setStudentProgram] = React.useState<{ id: string; label: string } | null>(null)
  const [memberOptionsProgram, setMemberOptionsProgram] = React.useState("")
  const [studentOptionsVersion, setStudentOptionsVersion] = React.useState(0)
  const [memberOptions, setMemberOptions] = React.useState<ProjectMemberOption[]>([])
  const [memberOptionsLoading, setMemberOptionsLoading] = React.useState(false)
  const [memberOptionsError, setMemberOptionsError] = React.useState(false)
  const [selectedMembers, setSelectedMembers] = React.useState<ProjectMemberOption[]>([])
  const [transferMemberUserIds, setTransferMemberUserIds] = React.useState<Set<string>>(
    () => new Set()
  )
  const [pendingStudentTransfer, setPendingStudentTransfer] = React.useState<{
    member: ProjectMemberOption
    groupName: string
  } | null>(null)
  const [adviserSearch, setAdviserSearch] = React.useState("")
  const [adviserOptions, setAdviserOptions] = React.useState<ProjectMemberOption[]>([])
  const [adviserOptionsLoading, setAdviserOptionsLoading] = React.useState(false)
  const [adviserOptionsError, setAdviserOptionsError] = React.useState(false)
  const [selectedAdvisers, setSelectedAdvisers] = React.useState<ProjectMemberOption[]>([])
  const [isCreatingProject, setIsCreatingProject] = React.useState(false)
  const [createProjectError, setCreateProjectError] = React.useState<string | null>(null)
  const latestMemberRequestId = React.useRef(0)
  const latestAdviserRequestId = React.useRef(0)

  const syncProjectState = React.useCallback(() => {
    const savedProjectId = getSelectedDashboardProjectId()
    setProjects(getDashboardProjects())
    setTeam(getDashboardProject(savedProjectId) ?? null)
  }, [])

  React.useEffect(() => {
    cacheDashboardProjects(initialProjects)
    const cachedProjects = getDashboardProjects()
    const savedProjectId = getSelectedDashboardProjectId()
    setProjects(cachedProjects)
    setTeam(
      cachedProjects.find((project) => project.id === savedProjectId) ??
        initialTeam ??
        cachedProjects[0] ??
        null
    )

    window.addEventListener("storage", syncProjectState)
    window.addEventListener(PROJECT_CHANGE_EVENT, syncProjectState)
    window.addEventListener(PROJECTS_CHANGE_EVENT, syncProjectState)

    return () => {
      window.removeEventListener("storage", syncProjectState)
      window.removeEventListener(PROJECT_CHANGE_EVENT, syncProjectState)
      window.removeEventListener(PROJECTS_CHANGE_EVENT, syncProjectState)
    }
  }, [initialProjects, initialTeam, syncProjectState])

  const resetCreateProjectForm = React.useCallback(() => {
    setProjectTitle("")
    setProjectProgram("")
    setProjectYearLevel("")
    setProjectSyTerm("")
    setProjectSyTermOther("")
    setProjectType("")
    setProjectTypeOther("")
    setMemberSearch("")
    setMemberOptions([])
    setMemberOptionsError(false)
    setSelectedMembers([])
    setTransferMemberUserIds(new Set())
    setPendingStudentTransfer(null)
    setAdviserSearch("")
    setAdviserOptions([])
    setAdviserOptionsError(false)
    setSelectedAdvisers([])
    setCreateProjectError(null)
  }, [])

  React.useEffect(() => {
    if (createProjectOpen && initialCreateProgram) setProjectProgram(initialCreateProgram)
  }, [createProjectOpen, initialCreateProgram])

  React.useEffect(() => {
    if (!createProjectOpen || !projectProgram) return
    let active = true
    void fetchClientJson<{ options?: { id: string; category: string; label: string }[] }>("/api/project-configuration", 10_000)
      .then(({ options }) => {
        if (active) setStudentProgram(options?.find(({ category, label }) => category === "program" && label === projectProgram) ?? null)
      })
      .catch(() => { if (active) setMemberOptionsError(true) })
    return () => { active = false }
  }, [createProjectOpen, projectProgram])

  const studentProgramId = studentProgram?.label === projectProgram ? studentProgram.id : undefined
  React.useEffect(() => {
    if (!createProjectOpen || !studentProgramId) return
    const refresh = (event: Event) => {
      if ((event as CustomEvent<string>).detail === studentProgramId) setStudentOptionsVersion((value) => value + 1)
    }
    window.addEventListener(studentOptionsChangedEvent, refresh)
    return () => window.removeEventListener(studentOptionsChangedEvent, refresh)
  }, [createProjectOpen, studentProgramId])

  React.useEffect(() => {
    if (!createProjectOpen || !studentProgramId) {
      return
    }

    const controller = new AbortController()
    const requestId = latestMemberRequestId.current + 1
    latestMemberRequestId.current = requestId
    const timeoutId = window.setTimeout(async () => {
      try {
        setMemberOptionsLoading(true)
        setMemberOptionsError(false)

        const data = await fetchClientJson<{ users?: ProjectMemberOption[] }>(
          `/api/authorized-students/options?programId=${encodeURIComponent(studentProgramId)}&q=${encodeURIComponent(memberSearch.trim())}`, 0
        )
        if (controller.signal.aborted || latestMemberRequestId.current !== requestId) {
          return
        }

        const currentUser = readClientAuthSession()?.user ?? null
        setMemberOptionsProgram(studentProgramId)
        setMemberOptions(
          Array.isArray(data.users)
            ? data.users.filter(
                (member) =>
                  !isCurrentUserMemberOption(member, currentUser) &&
                  canViewMemberOption(member, currentUser)
              )
            : []
        )
      } catch {
        if (controller.signal.aborted) {
          return
        }

        if (latestMemberRequestId.current === requestId) {
          setMemberOptions([])
          setMemberOptionsError(true)
        }
      } finally {
        if (latestMemberRequestId.current === requestId) {
          setMemberOptionsLoading(false)
        }
      }
    }, memberSearch.trim() ? 180 : 0)

    return () => {
      controller.abort()
      window.clearTimeout(timeoutId)
    }
  }, [createProjectOpen, memberSearch, studentProgramId, studentOptionsVersion])

  React.useEffect(() => {
    if (!createProjectOpen) return

    const controller = new AbortController()
    const requestId = latestAdviserRequestId.current + 1
    latestAdviserRequestId.current = requestId
    const timeoutId = window.setTimeout(async () => {
      try {
        setAdviserOptionsLoading(true)
        setAdviserOptionsError(false)
        const data = await fetchClientJson<{ users?: ProjectMemberOption[] }>(
          `/api/registered-users?role=faculty&q=${encodeURIComponent(adviserSearch.trim())}`, 5000
        )
        if (controller.signal.aborted || latestAdviserRequestId.current !== requestId) return

        setAdviserOptions(
          Array.isArray(data.users)
            ? data.users.filter((user) => user.role === "faculty" || user.role === "adviser")
            : []
        )
      } catch {
        if (!controller.signal.aborted) {
          if (latestAdviserRequestId.current === requestId) {
            setAdviserOptions([])
            setAdviserOptionsError(true)
          }
        }
      } finally {
        if (latestAdviserRequestId.current === requestId) setAdviserOptionsLoading(false)
      }
    }, adviserSearch.trim() ? 180 : 0)

    return () => {
      controller.abort()
      window.clearTimeout(timeoutId)
    }
  }, [adviserSearch, createProjectOpen])

  const handleAdviserSelect = React.useCallback((adviser: ProjectMemberOption) => {
    setSelectedAdvisers([adviser])
    setAdviserSearch("")
  }, [])

  const handleAdviserRemove = React.useCallback((adviserId: string) => {
    setSelectedAdvisers((current) => current.filter((item) => item.id !== adviserId))
  }, [])

  const handleMemberSearchChange = React.useCallback((value: string) => {
    setMemberSearch(value)
  }, [])

  const handleMemberSelect = React.useCallback((member: ProjectMemberOption) => {
    const currentUser = readClientAuthSession()?.user

    if (
      isCurrentUserMemberOption(member, currentUser) ||
      !canViewMemberOption(member, currentUser)
    ) {
      setMemberSearch("")
      return
    }

    const currentGroup = projects.find((project) =>
      !project.completedAt && project.memberUserIds.some((memberUserId) => memberUserId === member.id)
    )

    if (currentGroup) {
      setPendingStudentTransfer({ member, groupName: currentGroup.name })
      setMemberSearch("")
      return
    }

    setSelectedMembers((currentMembers) => {
      if (currentMembers.some((currentMember) => currentMember.authorizedStudentId && member.authorizedStudentId
        ? currentMember.authorizedStudentId === member.authorizedStudentId : currentMember.id === member.id)) {
        return currentMembers
      }

      return [
        ...currentMembers,
        member,
      ]
    })
    setMemberSearch("")
  }, [projects])

  const confirmStudentTransfer = React.useCallback(() => {
    if (!pendingStudentTransfer) return

    const { member } = pendingStudentTransfer
    setTransferMemberUserIds((current) => new Set(current).add(member.id))
    setSelectedMembers((current) =>
      current.some((selected) => selected.id === member.id) ? current : [...current, member]
    )
    setPendingStudentTransfer(null)
  }, [pendingStudentTransfer])

  const cancelStudentTransfer = React.useCallback(() => {
    setPendingStudentTransfer(null)
  }, [])

  const handleMemberRemove = React.useCallback((memberId: string) => {
    setSelectedMembers((currentMembers) =>
      currentMembers.filter((member) => member.id !== memberId)
    )
    setTransferMemberUserIds((current) => {
      const next = new Set(current)
      next.delete(memberId)
      return next
    })
  }, [])

  const handleProjectTitleChange = React.useCallback((value: string) => {
    setCreateProjectError(null)
    setProjectTitle(value)
  }, [])

  const selectProject = React.useCallback(
    (projectId: string) => {
      const nextProject = projects.find((project) => project.id === projectId) ?? null
      setDashboardProject(projectId)
      setTeam(nextProject)
      return nextProject
    },
    [projects]
  )

  const createProject = React.useCallback(async (researchApproach?: ResearchApproach, effectiveYearLevel?: string, groupType?: string) => {
    if (isCreatingProject) {
      return null
    }

    const title = projectTitle.trim()
    const program = projectProgram.trim()
    const syTerm =
      (projectSyTerm === OTHER_PROJECT_OPTION ? projectSyTermOther : projectSyTerm).trim()
    const resolvedProjectType =
      (groupType ?? (projectType === OTHER_PROJECT_OPTION ? projectTypeOther : projectType)).trim()
    const yearLevel = (effectiveYearLevel ?? projectYearLevel).trim()
    const memberNames = selectedMembers
      .filter((member) => member.role === "student")
      .map((member) => member.name.trim())
      .filter(Boolean)
    const adviserNames = [...selectedMembers, ...selectedAdvisers]
      .filter((member) => member.role === "faculty" || member.role === "adviser")
      .map((member) => member.name.trim())
      .filter(Boolean)
    const memberUserIds = selectedMembers
      .filter((member) => member.role === "student")
      .map((member) => member.id.trim())
      .filter(Boolean)
    const memberAccess = [...selectedMembers, ...selectedAdvisers]
      .map((member) => ({
        userId: member.id.trim(),
        role: member.role,
        canCreateSprint: false,
      }))
      .filter((member) => member.userId)

    if (!title || !program || !yearLevel || !syTerm || !resolvedProjectType || memberNames.length === 0) {
      setCreateProjectError("Complete the required group fields and select at least one student.")
      return null
    }

    const titleValidationError = validateDisplayName(title, "Project title")

    if (titleValidationError) {
      setCreateProjectError(titleValidationError)
      return null
    }

    let nextProject: DashboardProject

    try {
      setIsCreatingProject(true)
      setCreateProjectError(null)
      nextProject = await createDashboardProject({
        name: title,
        members: memberNames,
        advisers: adviserNames,
        memberUserIds,
        memberAccess,
        transferMemberUserIds: [...transferMemberUserIds],
        program,
        programId: studentProgramId,
        yearLevel,
        syTerm,
        projectType: resolvedProjectType,
        researchApproach,
      })
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to create project"
      setCreateProjectError(message)
      return null
    } finally {
      setIsCreatingProject(false)
    }

    setDashboardProject(nextProject.id)
    const transferredMemberNames = new Set(
      selectedMembers
        .filter((member) => transferMemberUserIds.has(member.id))
        .map((member) => member.name)
    )
    const nextProjects = [
      nextProject,
      ...getDashboardProjects()
        .filter((project) => project.id !== nextProject.id)
        .map((project) => project.completedAt ? project : ({
          ...project,
          memberUserIds: project.memberUserIds.filter(
            (memberUserId) => !transferMemberUserIds.has(memberUserId)
          ),
          sprintCreatorUserIds: project.sprintCreatorUserIds.filter(
            (memberUserId) => !transferMemberUserIds.has(memberUserId)
          ),
          members: project.members.filter(
            (memberName) => !transferredMemberNames.has(memberName)
          ),
        })),
    ]

    cacheDashboardProjects(nextProjects)
    setProjects(nextProjects)
    setTeam(nextProject)
    setCreateProjectOpen(false)
    resetCreateProjectForm()

    return nextProject
  }, [
    isCreatingProject,
    projectProgram,
    projectSyTerm,
    projectSyTermOther,
    projectTitle,
    projectType,
    projectTypeOther,
    projectYearLevel,
    resetCreateProjectForm,
    selectedAdvisers,
    selectedMembers,
    setCreateProjectOpen,
    transferMemberUserIds,
  ])

  return {
    adviserOptions,
    adviserOptionsError,
    adviserOptionsLoading,
    adviserSearch,
    createProject,
    createProjectOpen,
    createProjectError,
    pendingStudentTransfer,
    confirmStudentTransfer,
    cancelStudentTransfer,
    isCreatingProject,
    handleMemberSearchChange,
    handleAdviserRemove,
    handleAdviserSelect,
    handleMemberRemove,
    handleMemberSelect,
    handleProjectTitleChange,
    memberSearch,
    memberOptions: memberOptionsProgram === studentProgramId ? memberOptions : [],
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
    setCreateProjectOpen,
    setAdviserSearch,
    setProjectProgram: (program: string) => {
      if (program === projectProgram) return
      latestMemberRequestId.current++
      setProjectType("")
      setProjectProgram(program)
      setMemberOptions([])
      setMemberOptionsError(false)
      setMemberSearch("")
      setSelectedMembers([])
      setTransferMemberUserIds(new Set())
      setPendingStudentTransfer(null)
    },
    setProjectSyTerm,
    setProjectSyTermOther,
    setProjectType,
    setProjectTypeOther,
    setProjectYearLevel,
    team,
  }
}
