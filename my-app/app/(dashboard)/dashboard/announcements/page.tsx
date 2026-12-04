import { redirect } from "next/navigation"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { getAnnouncementNotificationState, getAnnouncementPublisher, getAnnouncementTargets, listAnnouncements } from "@/lib/server-announcements"
import { AnnouncementFeed } from "./announcement-feed"

export default async function AnnouncementsPage() {
  const user = await readAuthenticatedUser()
  if (!user) redirect("/")
  const publisher = await getAnnouncementPublisher(user)
  const { announcementVersion } = await getAnnouncementNotificationState(user.id)
  const announcements = await listAnnouncements(user, publisher)
  const targets = publisher ? await getAnnouncementTargets(user, publisher) : null
  return <AnnouncementFeed initialAnnouncements={announcements} initialVersion={announcementVersion} publisher={publisher} targets={targets} />
}

