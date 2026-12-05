"use client"

import { useRef, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { announcementCategories, announcementAudienceRoles, roleLabels, attachmentTypes, type Announcement } from "@/lib/announcements"
import { submitAnnouncement } from "./actions"

export function AnnouncementBody({ message }: { message: string }) {
  return <div className="space-y-1 text-sm leading-relaxed [overflow-wrap:anywhere]">
    {message.split("\n").map((line, index) => <p key={index} className="min-h-2 whitespace-pre-wrap">
      {line.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).map((part, i) =>
        part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong>
          : part.startsWith("_") && part.endsWith("_") ? <em key={i}>{part.slice(1, -1)}</em> : part)}
    </p>)}
  </div>
}

export function AnnouncementForm({ item, publisher, targets, onClose, onSaved }: {
  item?: Announcement
  publisher: "Super Admin" | "Coordinator"
  targets: { programs: string[]; groups: { id: string; title: string }[] }
  onClose: () => void
  onSaved: (items: Announcement[], notice: string) => void
}) {
  const form = useRef<HTMLFormElement>(null)
  const [message, setMessage] = useState(item?.message ?? "")
  const [groupId, setGroupId] = useState(item?.groupId ?? "")
  const [program, setProgram] = useState(() =>
    targets.programs.find((label) => label.toLowerCase() === item?.program) ?? "",
  )
  const [preview, setPreview] = useState<{ title: string; category: string; files: string[]; links: string[] } | null>(null)
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const published = item?.status === "published"
  const isCoordinator = publisher === "Coordinator"
  const canTargetCourse = targets.programs.length > 0
  const needsCourseSelection = isCoordinator && targets.programs.length > 1 && !groupId

  function validateAudience() {
    if (needsCourseSelection && !program) {
      setError("Select an assigned course for this announcement.")
      document.getElementById("announcement-course")?.focus()
      return false
    }
    if (!isCoordinator || canTargetCourse || groupId) return true
    setError("Select a group for this announcement.")
    document.getElementById("announcement-group")?.focus()
    return false
  }

  function showPreview() {
    if (!form.current?.reportValidity() || !validateAudience()) return
    const data = new FormData(form.current)
    const removed = data.getAll("removedFiles")
    setPreview({
      title: String(data.get("title")),
      category: String(data.get("category")),
      files: [...(item?.attachments ?? []).filter((file) => !removed.includes(file.id)).map((file) => file.name),
        ...data.getAll("files").flatMap((file) => typeof file !== "string" && file.size ? [file.name] : [])],
      links: String(data.get("links") ?? "").split(/\r?\n/).map((link) => link.trim()).filter(Boolean),
    })
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !validateAudience()) return
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const data = new FormData(event.currentTarget)
    data.set("intent", button?.value ?? "publish")
    data.set("groupId", isCoordinator ? groupId : "")
    data.set("program", publisher === "Super Admin" || needsCourseSelection ? program : "")
    setPending(true)
    setError("")
    try {
      const result = await submitAnnouncement(data)
      if (result.announcements) {
        onSaved(result.announcements, button?.value === "draft" ? "Draft saved." : published ? "Changes saved." : "Announcement published.")
      } else setError(result.error ?? "Could not save the announcement.")
    } catch {
      setError("Could not reach TrackSphere. Check your connection and try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <div className="shrink-0 space-y-1 border-b px-4 py-4 pr-12 sm:px-6 sm:pr-12">
          <DialogTitle className="leading-snug">{item ? "Edit announcement" : "Create announcement"}</DialogTitle>
          <DialogDescription>{preview ? "Review the announcement before publishing." : "Write a message and choose who should receive it."}</DialogDescription>
        </div>
        <form ref={form} onSubmit={save} className={preview ? "hidden" : "flex min-h-0 min-w-0 flex-col"}>
          <div className="min-h-0 min-w-0 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
            <input type="hidden" name="id" value={item?.id ?? ""} />
            <label className="grid gap-1 text-sm"><span>Title <span aria-hidden="true" className="text-destructive">*</span></span><Input name="title" defaultValue={item?.title} maxLength={120} required /></label>
            <label className="grid gap-1 text-sm"><span>Category <span aria-hidden="true" className="text-destructive">*</span></span>
              <select name="category" required defaultValue={item?.category} className="h-9 w-full min-w-0 truncate rounded-md border bg-background px-2">
                {announcementCategories.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>
            <div className="space-y-2">
              <label htmlFor="announcement-message" className="text-sm">Message <span aria-hidden="true" className="text-destructive">*</span></label>
              <Textarea id="announcement-message" name="message" value={message}
                onChange={(event) => setMessage(event.target.value)} required maxLength={4000} rows={5} />
            </div>
            <fieldset className="min-w-0 space-y-2 rounded-md border p-3 text-sm">
              <legend className="px-1 font-medium">Audience <span aria-hidden="true" className="text-destructive">*</span></legend>
              {isCoordinator && targets.programs.length === 1 && (
                <p>Assigned course <span className="font-medium">{targets.programs[0]}</span></p>
              )}
              {needsCourseSelection && <div className="grid min-w-0 gap-1">
                <label htmlFor="announcement-course">Assigned course <span aria-hidden="true" className="text-destructive">*</span></label>
                <Select value={program} onValueChange={(value) => { setProgram(value); setError("") }}>
                  <SelectTrigger id="announcement-course" aria-required="true" className="w-full min-w-0">
                    <SelectValue placeholder="Select an assigned course" />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    {targets.programs.map((label) => <SelectItem key={label} value={label}>{label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>}
              {publisher === "Super Admin" && <div className="grid min-w-0 gap-1">
                <label htmlFor="announcement-course">Course / Program</label>
                <Select value={program || "all-programs"} onValueChange={(value) => setProgram(value === "all-programs" ? "" : value)}>
                  <SelectTrigger id="announcement-course" className="w-full min-w-0 [&_[data-slot=select-value]]:min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start" collisionPadding={12}
                    className="w-[var(--radix-select-trigger-width)] min-w-0">
                    <SelectItem value="all-programs">All courses / programs</SelectItem>
                    {targets.programs.map((label) => <SelectItem key={label} value={label}
                      className="min-w-0 [&>span:last-child]:min-w-0">
                      <span className="block min-w-0 truncate" title={label}>{label}</span>
                    </SelectItem>)}
                  </SelectContent>
                </Select>
              </div>}
              {isCoordinator && <div className="grid min-w-0 gap-1">
                <label htmlFor="announcement-group">Group <span aria-hidden="true" className="text-destructive">*</span></label>
                <Select value={groupId || (canTargetCourse ? "all-groups" : "")}
                  onValueChange={(value) => { setGroupId(value === "all-groups" ? "" : value); setError("") }}>
                  <SelectTrigger id="announcement-group" aria-required="true" className="w-full min-w-0 [&_[data-slot=select-value]]:min-w-0">
                    <SelectValue placeholder="Select a group" />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start" collisionPadding={12}
                    className="max-h-[min(14rem,var(--radix-select-content-available-height))] w-[var(--radix-select-trigger-width)] min-w-0 [&_[data-radix-select-viewport]]:[scrollbar-width:thin]! [&_[data-radix-select-viewport]]:[scrollbar-color:var(--muted-foreground)_transparent] [&_[data-radix-select-viewport]::-webkit-scrollbar]:block! [&_[data-radix-select-viewport]::-webkit-scrollbar]:w-2 [&_[data-radix-select-viewport]::-webkit-scrollbar-thumb]:rounded-full [&_[data-radix-select-viewport]::-webkit-scrollbar-thumb]:bg-muted-foreground">
                    {canTargetCourse && <SelectItem value="all-groups">All groups</SelectItem>}
                    {targets.groups.map((group) => <SelectItem key={group.id} value={group.id}
                      className="min-w-0 [&>span:last-child]:min-w-0">
                      <span className="block min-w-0 truncate" title={group.title}>{group.title}</span>
                    </SelectItem>)}
                  </SelectContent>
                </Select>
              </div>}
              <p className="text-muted-foreground">Leave all boxes unchecked to include every role listed below in the selected audience.</p>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {announcementAudienceRoles(publisher).map((role) => <label key={role} className="flex items-center gap-2">
                  <input type="checkbox" name="roles" value={role} defaultChecked={item?.audienceRoles.includes(role)} />{roleLabels[role]}
                </label>)}
              </div>
            </fieldset>
            <label className="grid gap-1 text-sm">Links <Textarea name="links" rows={2} defaultValue={item?.links.join("\n")} placeholder="One URL per line" /></label>
            <div className="space-y-2 text-sm">
              <label className="grid gap-1">Attachments
                <Input type="file" name="files" multiple accept={attachmentTypes.join(",")} className="min-w-0 truncate" />
              </label>
              <p className="text-xs text-muted-foreground">PDF, PNG, JPEG, WebP or TXT. Up to five attachments and 700 KB per upload.</p>
              {item?.attachments.map((file) => <label key={file.id} className="flex items-center gap-2 [overflow-wrap:anywhere]">
                <input type="checkbox" name="removedFiles" value={file.id} /> Remove {file.name}
              </label>)}
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="pinned" defaultChecked={item?.pinned} /> Pin announcement</label>
          </div>
          <div className="shrink-0 space-y-2 border-t bg-background px-4 py-3 sm:px-6">
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              {!published && <Button type="submit" value="draft" disabled={pending} variant="outline">Save as Draft</Button>}
              <Button type="button" onClick={showPreview} disabled={pending} variant="outline">Preview</Button>
              <Button type="submit" value="publish" disabled={pending}>{pending ? "Saving…" : published ? "Save changes" : "Publish"}</Button>
            </div>
          </div>
        </form>
        {preview && <div className="min-h-0 min-w-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          <article className="space-y-2 rounded-lg border bg-card p-4 [overflow-wrap:anywhere]">
            <p className="text-xs text-muted-foreground">{preview.category}</p>
            <h2 className="font-semibold">{preview.title}</h2>
            <AnnouncementBody message={message} />
            {[...preview.files, ...preview.links].map((value, i) => <p key={i} className="text-sm text-muted-foreground">{value}</p>)}
          </article>
          <Button variant="outline" onClick={() => setPreview(null)}>Back to editor</Button>
        </div>}
      </DialogContent>
    </Dialog>
  )
}

