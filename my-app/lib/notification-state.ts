import type { AppNotification } from "./server-notification-repository"

export type NotificationSnapshot = {
  notifications: AppNotification[]
  pendingPopupIds: string[]
  unreadNotifications: number
  unreadAnnouncementIds: string[]
  announcementVersion: string
}

export const announcementNotificationHref = (id: string) => "/dashboard/announcements#announcement-" + id

