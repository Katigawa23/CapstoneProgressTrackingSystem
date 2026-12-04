"use server"

import { readAuthenticatedUser } from "@/lib/server-auth"
import { announcementCategories, announcementRoles, announcementLink, attachmentLimit, attachmentTypes } from "@/lib/announcements"
import { getAnnouncementPublisher, listAnnouncements, manageAnnouncement, saveAnnouncement, setAnnouncementRead } from "@/lib/server-announcements"
import { ensureNotificationSchema } from "@/lib/server-notification-repository"

const isId = (value: unknown): value is string => typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value)
const groupPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function matchesFileType(bytes: Buffer, type: string) {
  if (type === "application/pdf") return bytes.subarray(0, 5).toString() === "%PDF-"
  if (type === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
  if (type === "image/jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if (type === "image/webp") return bytes.subarray(0,4).toString() === "RIFF" && bytes.subarray(8,12).toString() === "WEBP"
  try { return !/\u0000/.test(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) } catch { return false }
}

export async function submitAnnouncement(form: FormData) {
  try {
    const user = await readAuthenticatedUser()
    const publisher = user && await getAnnouncementPublisher(user)
    if (!user || !publisher) return { error: "You do not have permission to post announcements." }
    const read = (key: string) => {
      const value = form.get(key)
      return typeof value === "string" ? value.trim() : ""
    }
    const title = read("title")
    const message = read("message")
    const category = announcementCategories.find((item) => item === read("category"))
    const roles = [...new Set(form.getAll("roles"))].filter((value): value is string => typeof value === "string")
    const groupId = read("groupId")
    const program = read("program")
    const id = read("id")
    const draft = read("intent") === "draft"
    const links = read("links").split(/\r?\n/).map((item) => item.trim()).filter(Boolean).map(announcementLink)
    if (!title || title.length > 120 || !message || message.length > 4000 || !category) {
      return { error: "Enter a title, message, and valid category. Limits are 120 characters for the title and 4,000 for the message." }
    }
    if ((id && !isId(id)) || (groupId && !groupPattern.test(groupId)) || roles.some((role) => !announcementRoles.some((allowed) => role === allowed))) {
      return { error: "Check the announcement and its intended audience." }
    }
    if (links.length > 5 || links.some((link) => !link || link.length > 1000)) return { error: "Enter up to five valid web links, one per line." }
    const uploads = form.getAll("files").filter((value): value is File => typeof value !== "string" && value.size > 0)
    if (uploads.length > 5 || uploads.reduce((size, file) => size + file.size, 0) > attachmentLimit) {
      return { error: "Attach up to five files, with a combined upload size of 700 KB or less." }
    }
    const files = await Promise.all(uploads.map(async (file) => ({
      name: file.name.slice(0, 180), type: file.type, bytes: Buffer.from(await file.arrayBuffer()),
    })))
    if (files.some((file) => !attachmentTypes.some((type) => type === file.type) || !matchesFileType(file.bytes, file.type))) {
      return { error: "Use a valid PDF, PNG, JPEG, WebP, or plain text file." }
    }
    const saved = await saveAnnouncement(user, publisher, id || null, {
      title, message, category, roles, program: program || null, groupId: groupId || null, links: links.filter((link): link is string => Boolean(link)),
      pinned: read("pinned") === "on", draft, files, removedFiles: form.getAll("removedFiles").filter(isId),
    })
    if (!saved) return { error: "The announcement or audience is outside your current permissions, or its publication state changed." }
    return { announcements: await listAnnouncements(user, publisher) }
  } catch (error) {
    if (error instanceof Error && error.message === "ATTACHMENT_LIMIT") return { error: "An announcement can have up to five files." }
    console.error("Could not save announcement", error)
    return { error: "Could not save the announcement. Refresh the feed before retrying." }
  }
}

export async function changeAnnouncement(id: string, action: string) {
  if (!isId(id)) return { error: "Invalid announcement." }
  try {
    const user = await readAuthenticatedUser()
    if (!user) return { error: "Sign in to continue." }
    const publisher = await getAnnouncementPublisher(user)
    if (action === "read" || action === "unread") {
      await ensureNotificationSchema()
      await setAnnouncementRead(user, id, action === "read")
    } else if (publisher && (action === "delete" || action === "pin" || action === "unpin")) {
      if (!await manageAnnouncement(user, id, action)) return { error: "This announcement is unavailable or outside your permissions." }
    } else return { error: "This action is outside your permissions." }
    return { announcements: await listAnnouncements(user, publisher) }
  } catch (error) {
    console.error("Could not update announcement", error)
    return { error: "Could not update the announcement. Please try again." }
  }
}

export async function saveAnnouncementReadStatus(id: string, read: boolean) {
  if (!isId(id)) return { error: "Invalid announcement." }
  try {
    const user = await readAuthenticatedUser()
    if (!user) return { error: "Sign in to update your read status." }
    if (typeof read !== "boolean") return { error: "Invalid read status." }
    await ensureNotificationSchema()
    await setAnnouncementRead(user, id, read)
    return { ok: true }
  } catch (error) {
    console.error("Could not mark announcement as read", error)
    return { error: "Could not save your read status. Reopen the announcement to retry." }
  }
}

export async function refreshAnnouncementFeed() {
  const user = await readAuthenticatedUser()
  if (!user) return null
  return listAnnouncements(user, await getAnnouncementPublisher(user))
}

