"use client"

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { Bell, Megaphone, X } from "lucide-react"
import { announcementNotificationHref, type NotificationSnapshot } from "@/lib/notification-state"
import type { AppNotification } from "@/lib/server-notification-repository"
import { setDashboardProject } from "@/lib/projects"

type Center = {
  snapshot: NotificationSnapshot | null
  connecting: boolean
  openNotification: (item: AppNotification) => void
  markRead: (id?: string) => Promise<void>
  dismissNotifications: (ids: string[]) => Promise<void>
  applyAnnouncementRead: (id: string, read: boolean) => void
}

const Context = createContext<Center | null>(null)

export function useNotificationCenter() {
  return useContext(Context)
}

const timeFormat = new Intl.DateTimeFormat("en-PH", {
  hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila",
})

function Toast({ item, onClose, onOpen }: { item: AppNotification; onClose: () => void; onOpen: () => void }) {
  const dismiss = useRef(onClose)
  const remaining = useRef(5000)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const paused = hovered || focused
  useEffect(() => { dismiss.current = onClose }, [onClose])
  useEffect(() => {
    if (paused) return
    const started = performance.now()
    const fade = window.setTimeout(() => setLeaving(true), Math.max(0, remaining.current - 200))
    const close = window.setTimeout(() => dismiss.current(), remaining.current)
    return () => {
      window.clearTimeout(fade)
      window.clearTimeout(close)
      remaining.current = Math.max(0, remaining.current - (performance.now() - started))
    }
  }, [paused])
  const Icon = item.type === "announcement" ? Megaphone : Bell
  return <div onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}
    className={`pointer-events-auto flex items-start rounded-xl border bg-popover text-popover-foreground shadow-lg transition duration-200 motion-reduce:transition-none ${leaving && !paused ? "translate-x-2 opacity-0" : "motion-safe:animate-in motion-safe:slide-in-from-right-3 motion-safe:fade-in"}`}>
    <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 gap-2.5 rounded-l-xl p-3 text-left hover:bg-accent/50">
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="line-clamp-2 text-sm font-semibold [overflow-wrap:anywhere]">{item.title}</span>
          <time className="shrink-0 text-[10px] text-muted-foreground" dateTime={item.createdAt}>{timeFormat.format(new Date(item.createdAt))}</time>
        </span>
        {item.actorName && <span className="block truncate text-xs font-medium text-muted-foreground">{item.actorName}</span>}
        <span className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{item.message}</span>
      </span>
    </button>
    <button type="button" aria-label="Dismiss notification popup" onClick={onClose} className="m-1.5 grid size-8 shrink-0 place-items-center rounded hover:bg-accent">
      <X className="size-4" aria-hidden="true" />
    </button>
  </div>
}

export function NotificationCenter({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const router = useRouter()
  const [snapshot, setSnapshot] = useState<NotificationSnapshot | null>(null)
  const [connecting, setConnecting] = useState(true)
  const [toasts, setToasts] = useState<AppNotification[]>([])
  const [visible, setVisible] = useState(false)
  const claim = useRef<AbortController | null>(null)
  const [claimCycle, setClaimCycle] = useState(0)
  const retryClaim = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!enabled) return
    const source = new EventSource("/api/notifications/stream")
    let lastStreamUpdate = Date.now()
    let fallback: AbortController | null = null
    let stopped = false

    function receive(next: NotificationSnapshot) {
      setSnapshot(next)
      setConnecting(false)
      const unread = new Set(next.notifications.filter((item) => !item.read).map((item) => item.id))
      setToasts((current) => current.some((item) => !unread.has(item.id))
        ? current.filter((item) => unread.has(item.id)) : current)
    }
    function streamHealthy() {
      lastStreamUpdate = Date.now()
      fallback?.abort()
    }
    source.onmessage = (event) => {
      streamHealthy()
      receive(JSON.parse(event.data) as NotificationSnapshot)
    }
    source.addEventListener("heartbeat", streamHealthy)
    source.onerror = () => setConnecting(false)

    const watchdog = window.setInterval(async () => {
      if (stopped || fallback || Date.now() - lastStreamUpdate < 12_000) return
      const request = new AbortController()
      fallback = request
      try {
        const response = await fetch("/api/notifications", { cache: "no-store", signal: request.signal })
        if (response.ok) {
          const next = await response.json() as NotificationSnapshot
          if (!stopped && !request.signal.aborted) receive(next)
        }
      } catch {
        // The stream reconnects automatically. Keep the most recent successful snapshot.
      } finally {
        if (fallback === request) fallback = null
      }
    }, 6000)
    function closeConnection() {
      stopped = true
      source.close()
      clearInterval(watchdog)
      fallback?.abort()
      claim.current?.abort()
      if (retryClaim.current !== undefined) window.clearTimeout(retryClaim.current)
    }
    source.addEventListener("signed-out", () => {
      closeConnection()
      setSnapshot(null)
      setToasts([])
    })
    source.addEventListener("student-access-restricted", () => {
      closeConnection()
      setSnapshot(null)
      setToasts([])
      window.location.replace("/student-access-restricted")
    })
    return closeConnection
  }, [enabled])

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === "visible")
    document.addEventListener("visibilitychange", onVisibility)
    onVisibility()
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])

  useEffect(() => {
    if (!enabled || !visible || !snapshot || claim.current || retryClaim.current !== undefined || toasts.length >= 3) return
    const candidates = snapshot.pendingPopupIds
      .map((id) => snapshot.notifications.find((item) => item.id === id && !item.read))
      .filter((item): item is AppNotification => Boolean(item))
      .slice(0, 3 - toasts.length)
    if (!candidates.length) return

    const request = new AbortController()
    claim.current = request
    const ids = candidates.map(({ id }) => id)
    void (async () => {
      try {
        const response = await fetch("/api/notifications/popups", {
          method: "POST", signal: request.signal,
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }),
        })
        if (!response.ok) throw new Error("Could not claim pop-ups.")
        const { claimed } = await response.json() as { claimed: string[] }
        if (request.signal.aborted) return
        setSnapshot((current) => current && ({
          ...current, pendingPopupIds: current.pendingPopupIds.filter((id) => !ids.includes(id)),
        }))
        setToasts((current) => [...current, ...candidates.filter(({ id }) => claimed.includes(id))])
      } catch {
        if (!request.signal.aborted) retryClaim.current = window.setTimeout(() => {
          retryClaim.current = undefined
          setClaimCycle((cycle) => cycle + 1)
        }, 4000)
      } finally {
        if (claim.current === request) claim.current = null
      }
    })()
  }, [enabled, visible, snapshot, toasts.length, claimCycle])

  async function mutate(method: "PATCH" | "DELETE", body: object) {
    const result = await fetch("/api/notifications", {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    })
    if (!result.ok) throw new Error("Could not update notifications.")
  }

  async function markRead(id?: string) {
    await mutate("PATCH", id ? { id } : {})
    setToasts((current) => id ? current.filter((item) => item.id !== id) : [])
    setSnapshot((current) => {
      if (!current) return current
      const readCount = current.notifications.filter((item) => item.id === id && !item.read).length
      return { ...current, pendingPopupIds: id ? current.pendingPopupIds.filter((pending) => pending !== id) : [],
        notifications: current.notifications.map((item) => !id || item.id === id ? { ...item, read: true } : item),
        unreadNotifications: id ? Math.max(0, current.unreadNotifications - readCount) : 0 }
    })
  }

  async function dismissNotifications(ids: string[]) {
    for (let start = 0; start < ids.length; start += 100) {
      const batch = new Set(ids.slice(start, start + 100))
      await mutate("DELETE", { ids: [...batch] })
      setToasts((current) => current.filter((toast) => !batch.has(toast.id)))
      setSnapshot((current) => current && ({
        ...current, notifications: current.notifications.filter((item) => !batch.has(item.id)),
        unreadNotifications: Math.max(0, current.unreadNotifications - current.notifications.filter((item) => !item.read && batch.has(item.id)).length),
      }))
    }
  }

  function applyAnnouncementRead(id: string, read: boolean) {
    if (read) setToasts((current) => current.filter((item) => item.href !== announcementNotificationHref(id)))
    setSnapshot((current) => {
      if (!current) return current
      const unread = new Set(current.unreadAnnouncementIds)
      if (read) unread.delete(id)
      else unread.add(id)
      const match = current.notifications.find((item) => item.href === announcementNotificationHref(id))
      const delta = match && match.read !== read ? (read ? -1 : 1) : 0
      return {
        ...current, unreadAnnouncementIds: [...unread],
        notifications: current.notifications.map((item) => item.id === match?.id ? { ...item, read } : item),
        unreadNotifications: Math.max(0, current.unreadNotifications + delta),
      }
    })
  }

  function openNotification(item: AppNotification) {
    setToasts((current) => current.filter((toast) => toast.id !== item.id))
    const destination = new URL(item.href.startsWith("/") && !item.href.startsWith("//") ? item.href : "/dashboard", window.location.origin)
    if (destination.origin !== window.location.origin) return
    if (!item.read) void markRead(item.id).catch(() => {})
    const opensFailedProject = destination.pathname.startsWith("/dashboard/failed-projects/")
    if (item.projectId && !opensFailedProject) {
      setDashboardProject(item.projectId)
      destination.searchParams.set("projectId", item.projectId)
    }
    if (destination.pathname === "/dashboard/announcements" && window.location.pathname === destination.pathname) {
      window.history.replaceState(null, "", destination.href)
      window.dispatchEvent(new Event("hashchange"))
    } else router.push(destination.pathname + destination.search + destination.hash)
  }

  return <Context.Provider value={{ snapshot, connecting, openNotification, markRead, dismissNotifications, applyAnnouncementRead }}>
    {children}
    <div aria-live="polite" className="pointer-events-none fixed inset-x-2 top-[4.5rem] z-[60] flex flex-col gap-2 sm:left-auto sm:right-4 sm:w-96">
      {toasts.slice(0, 3).map((item) => <Toast key={item.id} item={item} onOpen={() => openNotification(item)}
        onClose={() => setToasts((current) => current.filter((toast) => toast.id !== item.id))} />)}
    </div>
  </Context.Provider>
}

