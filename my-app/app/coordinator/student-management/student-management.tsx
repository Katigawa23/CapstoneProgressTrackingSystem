"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import { ArrowLeft, MoreHorizontal, Plus, Search, Trash2, UserRoundCheck, UserRoundX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { studentFileMaxMb, type StudentImportPreview } from "@/lib/student-email-import"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { AuthorizedStudent } from "@/lib/server-authorized-students"

import { coordinatorProgramHref, rememberCoordinatorProgram, studentOptionsChangedEvent } from "@/lib/coordinator-program-context"

const endpoint = "/api/authorized-students"
const control = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
type AccessChange = AuthorizedStudent["accessStatus"] | "removed"
const actions = { authorized: "Enable access", disabled: "Disable access", removed: "Remove" }

async function request(url: string, method: "POST" | "PATCH", body: object) {
  const response = await fetch(url, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new Error(payload?.error ?? "Could not save changes.")
  }
  return response
}

export function StudentManagement({ userId, program, yearLevels, initialStudents }: {
  userId: string
  program: { id: string; label: string } | null
  yearLevels: string[]
  initialStudents: AuthorizedStudent[]
}) {
  const [students, setStudents] = useState(initialStudents)
  const [search, setSearch] = useState("")
  const [editor, setEditor] = useState<"single" | "bulk" | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const [dialogError, setDialogError] = useState("")
  const [change, setChange] = useState<{ students: AuthorizedStudent[]; status: AccessChange; bulk: boolean } | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [notice, setNotice] = useState("")
  const [method, setMethod] = useState("paste")
  const [pasteEmails, setPasteEmails] = useState("")
  const [fileName, setFileName] = useState("")
  const [preview, setPreview] = useState<StudentImportPreview | null>(null)
  const [readingFile, setReadingFile] = useState(false)
  const [fileError, setFileError] = useState("")
  const uploading = editor === "bulk" && method === "upload"
  const term = search.trim().toLowerCase()
  const visible = students.filter((student) => [student.email, student.program, student.yearLevel]
    .some((value) => value.toLowerCase().includes(term)))
  const selectedIds = new Set(selected)
  const selectedStudents = visible.filter(({ id }) => selectedIds.has(id))
  const enable = selectedStudents.filter(({ accessStatus }) => accessStatus === "disabled")
  const disable = selectedStudents.filter(({ accessStatus }) => accessStatus === "authorized")
  const selectionCount = selectedStudents.length
  const programEndpoint = coordinatorProgramHref(endpoint, program?.id)
  useEffect(() => {
    if (program) rememberCoordinatorProgram(userId, program.id)
  }, [program, userId])

  function confirmChange(studentsToChange: AuthorizedStudent[], status: AccessChange, bulk = false) {
    setDialogError("")
    setNotice("")
    setChange({ students: studentsToChange, status, bulk })
  }

  function clearFile() {
    setFileName("")
    setPreview(null)
    setFileError("")
  }

  async function selectFile(files: FileList | null) {
    if (!files?.length || readingFile || pending) return
    clearFile()
    if (files.length !== 1) {
      setFileError("Choose one Excel or CSV file at a time.")
      return
    }
    const file = files[0]
    setFileName(file.name)
    setReadingFile(true)
    setDialogError("")
    try {
      const { readStudentImportFile } = await import("@/lib/student-import-spreadsheet")
      const rows = await readStudentImportFile(file)
      const response = await request(programEndpoint, "POST", { mode: "preview", rows })
      setPreview(await response.json())
    } catch (cause) {
      setFileError(cause instanceof Error ? cause.message : "Could not read the file.")
    } finally {
      setReadingFile(false)
    }
  }

  async function downloadTemplate() {
    try {
      const { createStudentExcelTemplate } = await import("@/lib/student-import-spreadsheet")
      const bytes = Uint8Array.from(createStudentExcelTemplate())
      const link = document.createElement("a")
      link.href = URL.createObjectURL(new Blob([bytes.buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }))
      link.download = "tracksphere-student-import.xlsx"
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } catch {
      setFileError("Could not download the Excel template.")
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || readingFile || !program || (uploading && !preview?.emails.length)) return
    const form = new FormData(event.currentTarget)
    const text = String(form.get("emails") ?? "").trim()
    const emails = uploading ? preview!.emails : editor === "bulk" ? text.split(/[\s,;]+/).filter(Boolean) : [text]
    setPending(true)
    setDialogError("")
    setError("")
    try {
      const saved = await request(programEndpoint, "POST", {
        emails, yearLevel: form.get("yearLevel"), ...(uploading ? { mode: "file" } : {}),
      })
      if (editor === "bulk") {
        const { added } = await saved.json() as { added: number }
        const skipped = uploading ? preview!.issues.length : 0
        setNotice(`Imported ${added} ${added === 1 ? "student" : "students"}.${skipped ? ` Skipped ${skipped} ${skipped === 1 ? "row" : "rows"}.` : ""}`)
      }
      window.dispatchEvent(new CustomEvent(studentOptionsChangedEvent, { detail: program.id }))
      setEditor(null)
      const response = await fetch(programEndpoint, { cache: "no-store" })
      if (!response.ok) throw new Error("Students were saved. Refresh the page to see the updated list.")
      const result = await response.json() as { students: AuthorizedStudent[] }
      setStudents(result.students)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not add students."
      setDialogError(message)
      setError(message)
    } finally { setPending(false) }
  }

  async function updateAccess() {
    if (!change || pending || !program) return
    const { students: targets, status } = change
    const ids = new Set(targets.map(({ id }) => id))
    const count = ids.size
    setPending(true)
    setDialogError("")
    try {
      await request(programEndpoint, "PATCH", { ids: [...ids], status })
      window.dispatchEvent(new CustomEvent(studentOptionsChangedEvent, { detail: program.id }))
      setStudents((items) => status === "removed"
        ? items.filter((item) => !ids.has(item.id))
        : items.map((item) => ids.has(item.id) ? { ...item, accessStatus: status } : item))
      setSelected((items) => items.filter((id) => !ids.has(id)))
      const studentLabel = count === 1 ? "1 student" : `${count} students`
      setNotice(status === "removed" ? `Removed ${studentLabel} from the authorized list.`
        : `${status === "authorized" ? "Enabled" : "Disabled"} access for ${studentLabel}.`)
      setChange(null)
    } catch (cause) {
      setDialogError(cause instanceof Error ? cause.message : "Could not change student access.")
    } finally { setPending(false) }
  }

  return (
    <section className="mx-auto w-full max-w-6xl space-y-4">
      <Button asChild variant="outline" size="sm">
        <Link href={coordinatorProgramHref("/coordinator", program?.id)}><ArrowLeft aria-hidden="true" /> Back to groups</Link>
      </Button>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Student Management</h1>
          {program && <p className="mt-1 text-sm text-muted-foreground">Manage authorized students under {program.label}.</p>}
        </div>
        {program && <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => {
            setDialogError("")
            setNotice("")
            setMethod("paste")
            setPasteEmails("")
            clearFile()
            setEditor("bulk")
          }} disabled={pending}>Bulk Import</Button>
          <Button onClick={() => { setDialogError(""); setEditor("single") }} disabled={pending}><Plus aria-hidden="true" />Add Student</Button>
        </div>}
      </header>
      {!program && <p className="text-sm text-muted-foreground">Ask the Super Admin to assign you to a program to manage student access.</p>}
      {error && !editor && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      {program && <>
        <p className="text-sm text-muted-foreground">{students.length} {students.length === 1 ? "student" : "students"} in this program</p>
        <div className="relative max-w-sm">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Search authorized students" placeholder="Search email, program, or year" className="pl-9"
            value={search} onChange={(event) => { setSearch(event.target.value); setSelected([]) }} />
        </div>
        {selectionCount > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2">
          <span role="status" className="px-2 text-sm font-medium">{selectionCount} selected</span>
          <Button size="sm" variant="outline" disabled={pending || !enable.length}
            onClick={() => confirmChange(enable, "authorized", true)}>Bulk Enable Access ({enable.length})</Button>
          <Button size="sm" variant="outline" disabled={pending || !disable.length}
            onClick={() => confirmChange(disable, "disabled", true)}>Bulk Disable Access ({disable.length})</Button>
          <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={pending}
            onClick={() => confirmChange(selectedStudents, "removed", true)}>Bulk Remove Accounts ({selectionCount})</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setSelected([])}>Clear Selection</Button>
        </div>}
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table aria-label="Student access" className="w-full text-left text-sm">
            <thead className="border-b bg-muted/40 text-muted-foreground"><tr>
              <th scope="col" className="w-11 px-3 py-2">
                <Checkbox aria-label="Select all shown students" disabled={pending || !visible.length}
                  checked={selectionCount === 0 ? false : selectionCount === visible.length ? true : "indeterminate"}
                  onCheckedChange={(checked) => setSelected(checked === true ? visible.map(({ id }) => id) : [])} />
              </th>
              {["Microsoft email", "Program", "Year level", "Access", "Actions"].map((label) =>
                <th key={label} scope="col" className="px-3 py-2 font-medium">{label}</th>)}
            </tr></thead>
            <tbody className="divide-y">
              {visible.map((student) => <tr key={student.id} className={selectedIds.has(student.id) ? "bg-primary/10" : undefined}>
                <td className="px-3 py-2">
                  <Checkbox aria-label={`Select ${student.email}`} disabled={pending} checked={selectedIds.has(student.id)}
                    onCheckedChange={(checked) => setSelected((items) => checked === true ? [...items, student.id] : items.filter((id) => id !== student.id))} />
                </td>
                <th scope="row" className="break-all px-3 py-2 font-medium">{student.email}</th>
                <td className="px-3 py-2">{student.program}</td>
                <td className="px-3 py-2">{student.yearLevel}</td>
                <td className="px-3 py-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${student.accessStatus === "authorized"
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}>
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    {student.accessStatus === "disabled" ? "Disabled" : student.activatedAt ? "Active" : "Authorized"}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" disabled={pending} aria-label={`Actions for ${student.email}`}>
                        <MoreHorizontal aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {student.accessStatus === "disabled"
                        ? <DropdownMenuItem onSelect={() => confirmChange([student], "authorized")}><UserRoundCheck aria-hidden="true" />Enable Access</DropdownMenuItem>
                        : <DropdownMenuItem onSelect={() => confirmChange([student], "disabled")}><UserRoundX aria-hidden="true" />Disable Access</DropdownMenuItem>}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => confirmChange([student], "removed")}><Trash2 aria-hidden="true" />Remove Account</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>)}
              {!visible.length && <tr><td colSpan={6} className="p-5 text-center text-muted-foreground">
                {students.length === 0 ? "No students added to this program yet." : "No matching students."}
              </td></tr>}
            </tbody>
          </table>
        </div>
      </>}
      <Dialog open={Boolean(editor)} onOpenChange={(open) => { if (!open && !pending && !readingFile) setEditor(null) }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editor === "bulk" ? "Bulk Import" : "Add Student"}</DialogTitle>
            <DialogDescription>Authorize STI Alabang Microsoft accounts for {program?.label}.</DialogDescription>
          </DialogHeader>
          <form onSubmit={add} className="space-y-4">
            <label className="grid gap-1 text-sm">Academic program
              <Input readOnly value={program?.label ?? ""} />
            </label>
            <label className="grid gap-1 text-sm">Year level
              <select required name="yearLevel" className={control} defaultValue="">
                <option value="" disabled>Select year level</option>
                {yearLevels.map((year) => <option key={year}>{year}</option>)}
              </select>
            </label>
            {editor === "bulk" ? <Tabs value={method} onValueChange={(value) => { setMethod(value); setDialogError("") }}>
              <TabsList className="w-full">
                <TabsTrigger value="paste" disabled={pending}>Paste Emails</TabsTrigger>
                <TabsTrigger value="upload" disabled={pending}>Upload Excel</TabsTrigger>
              </TabsList>
              <TabsContent value="upload" className="min-w-0 space-y-3">
                <label className="grid cursor-pointer gap-1 rounded-md border border-dashed p-3 text-center text-sm hover:bg-muted/40 focus-within:ring-2 focus-within:ring-ring"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => { event.preventDefault(); void selectFile(event.dataTransfer.files) }}>
                  <span className="font-medium">Choose a file or drag it here</span>
                  <span className="text-muted-foreground">.xlsx or .csv · {studentFileMaxMb} MB max · Up to 250 students</span>
                  <input type="file" className="sr-only" accept=".xlsx,.csv" disabled={readingFile || pending}
                    onChange={(event) => { void selectFile(event.currentTarget.files); event.currentTarget.value = "" }} />
                </label>
                <Button type="button" size="sm" variant="outline" onClick={() => void downloadTemplate()}>Download Excel Template</Button>
                <p className="text-xs text-muted-foreground">Replace the sample emails with your student list. Keep the Microsoft Email header.</p>
                {fileName && <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 break-all">{fileName}</span>
                  <Button type="button" size="sm" variant="ghost" disabled={readingFile || pending} onClick={clearFile}>Remove File</Button>
                </div>}
                {readingFile && <p role="status" className="text-sm text-muted-foreground">Checking file…</p>}
                {fileError && <p role="alert" className="text-sm text-destructive">{fileError}</p>}
                {preview && <div className="space-y-2 rounded-md border p-3 text-sm">
                  <p className="font-medium">Import preview</p>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-3">
                    {[
                      ["Total student emails", preview.total], ["Valid new emails", preview.emails.length],
                      ["Existing accounts", preview.issues.filter(({ kind }) => kind === "existing").length],
                      ["Duplicate emails", preview.issues.filter(({ kind }) => kind === "duplicate").length],
                      ["Invalid emails", preview.issues.filter(({ kind }) => kind === "invalid").length],
                    ].map(([label, count]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{count}</dd></div>)}
                  </dl>
                  {preview.emails.length > 0 && <details className="border-t pt-2 text-xs">
                    <summary className="cursor-pointer font-medium">View valid new emails</summary>
                    <ul className="mt-2 max-h-28 space-y-1 overflow-y-auto">
                      {preview.emails.map((email) => <li key={email} className="break-all">{email}</li>)}
                    </ul>
                  </details>}
                  {preview.issues.length > 0 && <ul className="max-h-32 space-y-1 overflow-y-auto border-t pt-2 text-xs">
                    {preview.issues.map(({ row, email, kind, message }) => <li key={row} className={`break-all ${kind === "invalid" ? "text-destructive" : "text-muted-foreground"}`}>
                      <span className="font-medium">Row {row}</span> · {email && `${email} · `}{message}
                    </li>)}
                  </ul>}
                </div>}
              </TabsContent>
              <TabsContent value="paste"><label className="grid gap-1 text-sm">Microsoft emails
                <textarea required name="emails" rows={5} maxLength={65_000} className={control} placeholder="Paste up to 250 emails, one per line"
                  value={pasteEmails} onChange={(event) => setPasteEmails(event.target.value)} />
              </label></TabsContent>
            </Tabs> : <label className="grid gap-1 text-sm">Microsoft email
              <Input required name="emails" type="email" maxLength={254} />
            </label>}
            {dialogError && <p role="alert" className="text-sm text-destructive">{dialogError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending || readingFile} onClick={() => setEditor(null)}>Cancel</Button>
              <Button type="submit" disabled={pending || readingFile || (uploading && !preview?.emails.length)}>
                {pending ? "Saving…" : uploading && preview?.emails.length ? `Import ${preview.emails.length} Students` : editor === "bulk" ? "Import Students" : "Add Student"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(change)} onOpenChange={(open) => { if (!open && !pending) setChange(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{change ? `${actions[change.status]}${change.status === "removed" ? (change.bulk ? " accounts" : " account") : ""}?` : "Confirm student access change"}</DialogTitle>
            <DialogDescription>{change && (change.bulk
              ? change.status === "removed"
                ? `Remove ${change.students.length} student account${change.students.length === 1 ? "" : "s"} from the authorized student list? Academic records will be preserved.`
                : `${actions[change.status]} for ${change.students.length} student${change.students.length === 1 ? "" : "s"}?`
              : change.status === "removed"
                ? `Remove ${change.students[0].email} from the authorized list. The student’s account and academic records will be preserved.`
                : change.students[0].email)}</DialogDescription>
          </DialogHeader>
          {dialogError && <p role="alert" className="text-sm text-destructive">{dialogError}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setChange(null)}>Cancel</Button>
            <Button disabled={pending} variant={change?.status === "removed" ? "destructive" : "default"}
              onClick={() => void updateAccess()}>{pending ? "Saving…" : "Confirm"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
