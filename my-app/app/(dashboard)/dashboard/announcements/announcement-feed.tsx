"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, FileText, Link2, MoreHorizontal, Pin, Plus } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { announcementCategories, type Announcement } from "@/lib/announcements"
import { changeAnnouncement, refreshAnnouncementFeed, saveAnnouncementReadStatus } from "./actions"
import { useNotificationCenter } from "@/components/notification-center"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { AnnouncementBody, AnnouncementForm } from "./announcement-form"

const dateFormat = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" })

const compactDate = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" })

type AnnouncementActionsProps = {
  item: Announcement; busy: boolean; onEdit: () => void; onAction: (action: string) => void
}

function AnnouncementActions({ item, busy, onEdit, onAction }: AnnouncementActionsProps) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button type="button" size="icon" variant="ghost" disabled={busy}
        aria-label={`Manage announcement: ${item.title}`} className="size-8"><MoreHorizontal /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onAction(item.pinned ? "unpin" : "pin")}>{item.pinned ? "Unpin" : "Pin"}</DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onSelect={() => onAction("delete")}>Delete</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}

function AnnouncementCard({ item, onOpen, ...actions }: AnnouncementActionsProps & { onOpen: () => void }) {
  const preview = item.message.replace(/\*\*([^*]+)\*\*|_([^_]+)_/g, "$1$2").replace(/\s+/g, " ").trim()
  return (
    <div className="relative">
      <button id={`announcement-${item.id}`} type="button" onClick={onOpen}
        className={`flex w-full min-w-0 scroll-mt-4 flex-col rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:border-primary/45 hover:bg-accent/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${item.canManage ? "pr-14" : ""}`}>
        <span className="flex w-full items-center gap-2 text-xs text-muted-foreground">
          <span className="truncate rounded border px-1.5 py-0.5">{item.category}</span>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            {item.pinned && <Pin className="size-3.5" aria-label="Pinned" />}
            {item.status === "published" && !item.read && (
              <span className="size-2.5 rounded-full bg-red-600 dark:bg-red-500" role="img" aria-label="Unread" />
            )}
          </span>
        </span>
        <span className="mt-2 line-clamp-2 break-words text-sm font-semibold leading-5">{item.title}</span>
        <span className="mt-1 line-clamp-2 break-words text-xs leading-5 text-muted-foreground">{preview}</span>
        <span className="mt-2 flex w-full min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span className="block truncate">{item.author} · {item.authorRole}</span>
          <span className="block truncate">{item.status === "draft" ? "Draft" : <>
            {item.status === "scheduled" && "Scheduled · "}
            <time dateTime={item.publishedAt}>{compactDate.format(new Date(item.publishedAt))}</time>
          </>}</span>
        </span>
      </button>
      {item.canManage && <div className="absolute right-2 top-2">
        <AnnouncementActions item={item} {...actions} />
      </div>}
    </div>
  )
}

function AnnouncementDetails({ item, busy, onClose, onEdit, onAction, onMarkUnread }: {
  item: Announcement; busy: boolean; onClose: () => void; onEdit: () => void; onAction: (action: string) => void
  onMarkUnread?: () => void
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          const card = document.getElementById(`announcement-${item.id}`)
          const target = card ?? document.getElementById("announcement-read-filter")
          if (target) { event.preventDefault(); target.focus({ preventScroll: true }) }
        }}>
        <header className="shrink-0 space-y-3 border-b p-4 pr-12 sm:p-5 sm:pr-12">
          <DialogTitle className="break-words leading-snug">{item.title}</DialogTitle>
          <div className="flex items-center gap-3">
            <Avatar className="size-9 shrink-0">
              <AvatarImage src={item.photo ?? undefined} alt="" />
              <AvatarFallback>{item.author.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 break-words text-sm">
              <p className="font-semibold">{item.author} <span className="font-normal text-muted-foreground">· {item.authorRole}</span></p>
              <DialogDescription className="text-xs">
                {item.status === "draft" ? "Draft" : <>{item.status === "scheduled" && "Scheduled · "}
                  <time dateTime={item.publishedAt}>{dateFormat.format(new Date(item.publishedAt))}</time></>}
                {item.updatedAt && <> · Edited <time dateTime={item.updatedAt}>{dateFormat.format(new Date(item.updatedAt))}</time></>}
              </DialogDescription>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded border px-2 py-0.5">{item.category}</span>
            {item.pinned && <span className="inline-flex items-center gap-1"><Pin className="size-3" />Pinned</span>}
            {item.canManage && <div className="ml-auto">
              <AnnouncementActions item={item} busy={busy} onEdit={onEdit} onAction={onAction} />
            </div>}
          </div>
        </header>
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
          <AnnouncementBody message={item.message} />
          {(item.links.length > 0 || item.attachments.length > 0) && (
            <ul className="space-y-2">
              {item.attachments.map((file) => {
                const url = `/api/announcements/attachments/${file.id}`
                return <li key={file.id} className="min-w-0 space-y-1">
                  {file.type.startsWith("image/") && (
                    // eslint-disable-next-line @next/next/no-img-element -- Private, same-origin files require the viewer's session cookie.
                    <img src={url + "?inline=1"} alt={file.name} loading="lazy" className="max-h-60 max-w-full rounded-md border object-contain" />
                  )}
                  <a className="inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs [overflow-wrap:anywhere] hover:bg-accent" href={url}>
                    <FileText className="size-3.5 shrink-0" />{file.name}
                  </a>
                </li>
              })}
              {item.links.map((link, i) => <li key={i} className="min-w-0">
                <a className="inline-flex max-w-full items-center gap-1.5 text-sm text-primary underline underline-offset-2 [overflow-wrap:anywhere]" href={link} target="_blank" rel="noopener noreferrer">
                  <Link2 className="size-4 shrink-0" />{link}
                </a>
              </li>)}
            </ul>
          )}
        </div>
        {onMarkUnread && <footer className="shrink-0 border-t px-4 py-2 sm:px-5">
          <Button variant="ghost" size="sm" disabled={busy} onClick={onMarkUnread}>Mark as unread</Button>
        </footer>}
      </DialogContent>
    </Dialog>
  )
}
export function AnnouncementFeed({ initialAnnouncements, initialVersion, publisher, targets }: {
  initialAnnouncements: Announcement[]
  initialVersion: string
  publisher: "Super Admin" | "Coordinator" | null
  targets: { programs: string[]; groups: { id: string; title: string }[] } | null
}) {
  const center = useNotificationCenter()
  const version = center?.snapshot?.announcementVersion
  const lastVersion = useRef(initialVersion)
  const [items, setItems] = useState(initialAnnouncements)
  const [editor, setEditor] = useState<Announcement | "new" | null>(null)
  const [deleteItem, setDeleteItem] = useState<Announcement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState("")
  const [date, setDate] = useState("")
  const [readFilter, setReadFilter] = useState("")
  const [openedId, setOpenedId] = useState<string | null>(null)
  const [readOverrides, setReadOverrides] = useState<Map<string, boolean>>(() => new Map())
  const [savingRead, setSavingRead] = useState(false)
  const pendingReads = useRef(new Set<string>())
  const [tab, setTab] = useState<"published" | "unpublished">("published")
  const unreadIds = center?.snapshot ? new Set(center.snapshot.unreadAnnouncementIds) : null
  const isRead = (item: Announcement) => {
    const override = readOverrides.get(item.id)
    if (override !== undefined && (pendingReads.current.has(item.id) || !unreadIds)) return override
    if (item.status === "published" && unreadIds) return !unreadIds.has(item.id)
    return override ?? item.read
  }
  const unread = items.filter((item) => item.status === "published" && !isRead(item)).length
  const opened = items.find((item) => item.id === openedId)
  const query = search.trim().toLowerCase()
  const threshold = date ? Date.now() - Number(date) * 86400000 : 0
  const results = items.filter((item) => (item.status === "published") === (tab === "published")
    && (!category || item.category === category)
    && (tab !== "published" || !readFilter || isRead(item) === (readFilter === "read"))
    && (!threshold || Date.parse(item.publishedAt) >= threshold)
    && (!query || [item.title, item.message, item.author].some((value) => value.toLowerCase().includes(query))))

  useEffect(() => {
    if (!version || lastVersion.current === version) return
    let current = true
    void refreshAnnouncementFeed().then((next) => {
      if (!current || !next) return
      lastVersion.current = version
      setItems(next)
    }).catch(() => {})
    return () => { current = false }
  }, [version])

  useEffect(() => {
    function openLinkedAnnouncement() {
      const matched = /^#announcement-(\d+)$/.exec(window.location.hash)
      if (matched) setOpenedId(matched[1])
    }
    openLinkedAnnouncement()
    window.addEventListener("hashchange", openLinkedAnnouncement)
    return () => window.removeEventListener("hashchange", openLinkedAnnouncement)
  }, [])

  async function updateRead(item: Announcement, read: boolean) {
    if (item.status !== "published" || isRead(item) === read || pendingReads.current.has(item.id)) return
    const previous = readOverrides.get(item.id)
    pendingReads.current.add(item.id)
    setSavingRead(true)
    setReadOverrides((current) => new Map(current).set(item.id, read))
    let errorMessage: string | undefined
    try {
      errorMessage = (await saveAnnouncementReadStatus(item.id, read)).error
      if (!errorMessage) center?.applyAnnouncementRead(item.id, read)
    } catch {
      errorMessage = "Could not save your read status. Reopen the announcement to retry."
    } finally {
      pendingReads.current.delete(item.id)
      setSavingRead(pendingReads.current.size > 0)
    }
    if (errorMessage) {
      setReadOverrides((current) => {
        const next = new Map(current)
        if (previous === undefined) next.delete(item.id)
        else next.set(item.id, previous)
        return next
      })
      setError(errorMessage)
    }
  }

  const markOpened = useEffectEvent((item: Announcement) => { void updateRead(item, true) })
  useEffect(() => {
    if (opened) markOpened(opened)
  }, [opened])

  function closeDetails() {
    setOpenedId(null)
    if (/^#announcement-\d+$/.test(window.location.hash)) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search)
    }
  }

  async function run(item: Announcement, action: string) {
    if (action === "delete") { setDeleteItem(item); return }
    await update(item, action)
  }

  async function update(item: Announcement, action: string) {
    setBusy(true)
    setError("")
    setNotice("")
    try {
      const result = await changeAnnouncement(item.id, action)
      if (result.announcements) {
        setItems(result.announcements)
        if (action === "delete") setNotice("Announcement deleted.")
      } else setError(result.error ?? "Could not update the announcement.")
    } catch { setError("Could not reach TrackSphere. Please try again.") }
    finally { setBusy(false) }
  }

  return (
    <section className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-4 px-1 pb-7">
        <Button asChild variant="outline" size="sm">
          <Link href={publisher === "Coordinator" ? "/coordinator" : "/dashboard"}>
            <ArrowLeft aria-hidden="true" />
            Back to dashboard
          </Link>
        </Button>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold">Announcements</h1>
            <p className="mt-1 text-sm text-muted-foreground">Stay updated with important notices, deadlines, and academic updates.</p>
          </div>
          {publisher && <Button onClick={() => setEditor("new")}><Plus />Create Announcement</Button>}
        </header>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
            aria-label="Search announcements" placeholder="Search announcements" className="w-full sm:w-64" />
          <select className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm" aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All categories</option>
            {announcementCategories.map((value) => <option key={value}>{value}</option>)}
          </select>
          <select className="h-9 rounded-md border bg-background px-2 text-sm" aria-label="Filter by date" value={date} onChange={(event) => setDate(event.target.value)}>
            <option value="">Any date</option><option value="7">Past 7 days</option><option value="30">Past 30 days</option>
          </select>
          {tab === "published" && <select id="announcement-read-filter" className="h-9 rounded-md border bg-background px-2 text-sm"
            aria-label="Filter by read status" value={readFilter} onChange={(event) => setReadFilter(event.target.value)}>
            <option value="">All statuses</option><option value="unread">Unread</option><option value="read">Read</option>
          </select>}
          <span className="px-1 text-sm text-muted-foreground" aria-live="polite">{unread} unread</span>
        </div>
        {publisher && <div className="flex gap-2 border-b pb-2" aria-label="Announcement views">
          <Button variant={tab === "published" ? "secondary" : "ghost"} aria-pressed={tab === "published"} onClick={() => setTab("published")}>Published</Button>
          <Button variant={tab === "unpublished" ? "secondary" : "ghost"} aria-pressed={tab === "unpublished"} onClick={() => setTab("unpublished")}>Drafts and Scheduled</Button>
        </div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        {results.length ? <div className="space-y-2">
          {results.map((item) => <AnnouncementCard key={item.id} item={{ ...item, read: isRead(item) }}
            busy={busy} onEdit={() => setEditor(item)} onAction={(action) => void run(item, action)} onOpen={() => {
            setOpenedId(item.id); void updateRead(item, true)
          }} />)}
        </div> : <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          {query || category || date || (tab === "published" && readFilter) ? "No announcements match your filters." : tab === "published" ? "No announcements yet." : "No drafts or scheduled announcements."}
        </p>}
      </div>
      {opened && <AnnouncementDetails item={opened} busy={busy || savingRead} onClose={closeDetails}
        onMarkUnread={opened.status === "published" && !opened.canManage && isRead(opened) ? () => {
          closeDetails(); void updateRead(opened, false)
        } : undefined} onEdit={() => {
        closeDetails(); setEditor(opened)
      }} onAction={(action) => {
        if (action === "delete") closeDetails()
        void run(opened, action)
      }} />}
      {editor && publisher && targets && <AnnouncementForm item={editor === "new" ? undefined : editor} publisher={publisher} targets={targets}
        onClose={() => setEditor(null)} onSaved={(next, message) => {
          setItems(next); setNotice(message); setError(""); setEditor(null)
          setTab(message === "Draft saved." ? "unpublished" : "published")
        }} />}
      <AlertDialog open={Boolean(deleteItem)} onOpenChange={(open) => { if (!open) setDeleteItem(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete announcement?</AlertDialogTitle>
            <AlertDialogDescription>{deleteItem?.title} will be removed from the feed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (deleteItem) void update(deleteItem, "delete"); setDeleteItem(null) }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

