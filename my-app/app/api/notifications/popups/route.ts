import { NextResponse } from "next/server"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { claimNotificationPopups } from "@/lib/server-notification-repository"
import { ensureAnnouncementAccessSchema } from "@/lib/server-announcements"

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const user = await readAuthenticatedUser()
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 })
  const body = await request.json().catch(() => null)
  const ids: unknown = body?.ids
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 3 ||
      !ids.every((id) => typeof id === "string" && uuid.test(id))) {
    return NextResponse.json({ error: "Invalid notification IDs." }, { status: 400 })
  }
  try {
    await ensureAnnouncementAccessSchema()
    const claimed = await claimNotificationPopups(user.id, ids)
    return NextResponse.json({ claimed }, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    console.error("Could not claim notification pop-ups", error)
    return NextResponse.json({ error: "Could not claim notifications." }, { status: 500 })
  }
}

