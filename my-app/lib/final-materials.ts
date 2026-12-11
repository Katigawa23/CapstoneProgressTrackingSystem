import { isCapstoneProject } from "./capstone-calendar"

export const MAX_FINAL_PDF_BYTES = 4 * 1024 * 1024

export function finalProjectType(value: string) {
  if (isCapstoneProject(value)) return "Capstone"
  if (value.trim().toLowerCase() === "thesis") return "Thesis"
  if (value.trim().toLowerCase() === "research") return "Research"
  return value.trim() || null
}

export function parseSystemUrl(value: string) {
  try {
    const url = new URL(value.trim())
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

export const finalMaterialStatuses = {
  missing: "Awaiting Final Materials",
  pending: "Pending Coordinator Review",
  returned: "Returned for Revision",
  published: "Published to Repository",
} as const

export type FinalProject = {
  id: string
  syTerm?: string | null
  title: string
  keywords?: string[]
  abstract?: string | null
  type: string
  groupTypeLabel?: string | null
  year: number
  members: string[]
  advisers: string[]
  status: keyof typeof finalMaterialStatuses
  systemUrl: string | null
  remarks: string | null
  revision: string | null
}
