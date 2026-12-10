export const coordinatorProgramParam = "programId"

export function coordinatorProgramCookie(userId: string) {
  return "tracksphere_coordinator_program_" + encodeURIComponent(userId)
}

export const studentOptionsChangedEvent = "tracksphere:student-options-changed"

export function coordinatorProgramHref(path: string, programId?: string | null) {
  return programId ? `${path}?${new URLSearchParams({ [coordinatorProgramParam]: programId })}` : path
}

export function rememberCoordinatorProgram(userId: string, programId: string) {
  const secure = window.location.protocol === "https:" ? "; Secure" : ""
  document.cookie = `${coordinatorProgramCookie(userId)}=${encodeURIComponent(programId)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
}
