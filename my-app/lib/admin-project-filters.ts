export type AdminProjectProgram = { id: string; label: string; types: string[] }

export function projectTypeKey(label: string) {
  return label.trim().toLowerCase()
}

export function availableProjectTypes(programs: AdminProjectProgram[], programId: string) {
  const options = programId ? programs.filter(({ id }) => id === programId) : programs
  const types = new Map<string, string>()
  for (const { types: labels } of options) {
    for (const label of labels) types.set(projectTypeKey(label), label)
  }
  return types
}

export function readAdminProjectFilters(params: URLSearchParams, programs: AdminProjectProgram[]) {
  const requestedProgram = params.get("program")
  const programId = programs.find(({ id }) => id === requestedProgram)?.id ?? ""
  const requestedType = projectTypeKey(params.get("type") ?? "")
  const type = availableProjectTypes(programs, programId).has(requestedType) ? requestedType : ""
  return { programId, type }
}
