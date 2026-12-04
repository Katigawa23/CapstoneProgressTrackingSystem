import { getAnnouncementNotificationState, syncAnnouncementNotifications } from "@/lib/server-announcements"
import { countUnreadNotifications, ensureNotificationSchema, listNotifications, listPendingNotificationPopups } from "@/lib/server-notification-repository"
import type { NotificationSnapshot } from "@/lib/notification-state"

export async function getNotificationSnapshot(userId: string, checkDueTasks = true): Promise<NotificationSnapshot> {
  await ensureNotificationSchema()
  await syncAnnouncementNotifications(userId)
  const notifications = await listNotifications(userId, checkDueTasks)
  const [unreadNotifications, pendingPopupIds, announcements] = await Promise.all([
    countUnreadNotifications(userId),
    listPendingNotificationPopups(userId),
    getAnnouncementNotificationState(userId),
  ])
  return { notifications, unreadNotifications, pendingPopupIds, ...announcements }
}

