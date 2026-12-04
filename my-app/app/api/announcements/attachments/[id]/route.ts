import { readAuthenticatedUser } from "@/lib/server-auth"
import { getAnnouncementAttachment } from "@/lib/server-announcements"

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await readAuthenticatedUser()
  if (!user) return new Response("Sign in to download.", { status: 401 })
  const { id } = await params
  const file = /^[1-9][0-9]{0,17}$/.test(id) ? await getAnnouncementAttachment(user, id) : null
  if (!file) return new Response("Attachment unavailable.", { status: 404 })
  const filename = file.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "attachment"
  const inline = new URL(request.url).searchParams.get("inline") === "1" &&
    ["image/png", "image/jpeg", "image/webp"].includes(file.type)
  return new Response(new Uint8Array(file.bytes), { headers: {
    "Cache-Control": "private, no-store",
    "Content-Type": file.type,
    "Content-Disposition": (inline ? "inline" : "attachment") + '; filename="' + filename + '"',
    "X-Content-Type-Options": "nosniff",
  } })
}

