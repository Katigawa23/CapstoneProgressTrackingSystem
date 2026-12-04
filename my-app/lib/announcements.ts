export const announcementCategories = [
  "General Announcement", "Important Notice", "Deadline Reminder",
  "Academic Update", "Defense Schedule", "System Maintenance",
] as const

export const announcementRoles = ["student", "adviser", "coordinator", "admin"] as const
export function announcementAudienceRoles(publisher: "Super Admin" | "Coordinator") {
  return announcementRoles.filter((role) => role !== "admin" && (publisher === "Super Admin" || role !== "coordinator"))
}

export const roleLabels: Record<(typeof announcementRoles)[number], string> = {
  student: "Students", adviser: "Advisers", coordinator: "Coordinators", admin: "Super Admins",
}

export type AnnouncementAttachment = { id: string; name: string; type: string }
export type Announcement = {
  id: string; title: string; message: string; author: string; authorRole: string; photo: string | null
  category: string; pinned: boolean; read: boolean; canManage: boolean; publishedAt: string
  updatedAt: string | null; status: "draft" | "scheduled" | "published"
  audienceRoles: string[]; program: string | null; groupId: string | null; links: string[]; attachments: AnnouncementAttachment[]
}

export const attachmentLimit = 700 * 1024
export const attachmentTypes = ["application/pdf", "image/png", "image/jpeg", "image/webp", "text/plain"] as const

export function announcementLink(value: string) {
  try {
    const url = new URL(value.trim())
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

