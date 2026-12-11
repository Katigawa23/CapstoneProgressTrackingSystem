import { canAccessTask } from "@/lib/server-project-access"
import { revalidateTag } from "next/cache"
import { randomUUID } from "crypto"

import { NextResponse } from "next/server"

import { requireAuthenticatedUser } from "@/lib/server-auth"
import { rejectCompletedTaskMutation } from "@/lib/server-completed-task"
import {
  isSuperAdminViewer,
  rejectSuperAdminMutation,
} from "@/lib/server-admin-viewer"
import { notifyProjectAdvisers } from "@/lib/server-notification-repository"
import { getDb } from "@/lib/server-db"
import {
  createBacklogSubmission,
  listBacklogSubmissions,
} from "@backend/repositories/attachments-repository"

import { taskAttachmentParts } from "@/lib/server-task-attachment-parts"
import { taskAttachmentError, taskAttachmentPartBytes } from "@/lib/task-attachment-upload"

export const runtime = "nodejs"

function toActiveSubmissionResponse(
  submission: Awaited<ReturnType<typeof listBacklogSubmissions>>[number]
) {
  return {
    id: submission.id,
    backlogItemId: submission.backlogItemId,
    uploadedByUserId: submission.uploadedByUserId,
    fileName: submission.fileName,
    fileUrl: submission.fileUrl,
    fileType: submission.fileType,
    fileSize: submission.fileSize,
    uploadedAt: submission.uploadedAt,
  }
}

function sanitizeFileName(fileName: string) {
  const trimmedName = fileName.trim()

  if (!trimmedName) {
    return "submission"
  }

  return trimmedName
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
}

function hasVideoSignature(bytes: Buffer) {
  const header = bytes.toString("ascii", 0, 16)
  const brand = header.slice(8, 12)
  return (header.slice(4, 8) === "ftyp" && !/^(avif|avis|heic|heix|hevc|hevx|mif1|msf1)$/.test(brand)) ||
    (header.startsWith("RIFF") && header.slice(8, 12) === "AVI ") ||
    header.startsWith("FLV\u0001") || bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
}

function splitFileName(fileName: string) {
  const dotIndex = fileName.lastIndexOf(".")

  if (dotIndex <= 0) {
    return {
      baseName: fileName,
      extension: "",
    }
  }

  return {
    baseName: fileName.slice(0, dotIndex),
    extension: fileName.slice(dotIndex),
  }
}

function createVersionedFileName(fileName: string, usedFileNames: Set<string>) {
  const trimmedName = fileName.trim() || "submission"
  const normalizedName = trimmedName.toLowerCase()

  if (!usedFileNames.has(normalizedName)) {
    usedFileNames.add(normalizedName)
    return trimmedName
  }

  const { baseName, extension } = splitFileName(trimmedName)
  let version = 1

  while (true) {
    const candidate = `${baseName} (${version})${extension}`
    const normalizedCandidate = candidate.toLowerCase()

    if (!usedFileNames.has(normalizedCandidate)) {
      usedFileNames.add(normalizedCandidate)
      return candidate
    }

    version += 1
  }
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser()

    if (isSuperAdminViewer(user.id)) {
      return NextResponse.json({ submissions: [], restricted: true })
    }

    const { id } = await params
    if (!(await canAccessTask(id, user.id))) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 })
    }
    const submissions = await listBacklogSubmissions(id, user.id)

    return NextResponse.json({
      submissions: submissions.map(toActiveSubmissionResponse),
    })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    const isAuthError = errorMessage === "Unauthorized"
    
    console.error(
      `[${new Date().toISOString()}] Failed to load submissions for backlog item:`,
      { error: errorMessage, stack: error instanceof Error ? error.stack : undefined }
    )
    
    return NextResponse.json(
      { 
        error: "Failed to load backlog submissions",
        code: isAuthError ? "UNAUTHORIZED" : "INTERNAL_ERROR"
      },
      { status: isAuthError ? 401 : 500 }
    )
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser()
    const readOnlyResponse = rejectSuperAdminMutation(user.id)
    if (readOnlyResponse) return readOnlyResponse
    if (user.role !== "student") {
      return NextResponse.json(
        { error: "Only students can upload task files." },
        { status: 403 }
      )
    }
    const { id } = await params
    if (!(await canAccessTask(id, user.id))) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 })
    }
    const completionResponse = await rejectCompletedTaskMutation(id)
    if (completionResponse) return completionResponse
    const formData = await request.formData()
    const files = formData.getAll("files").filter((value): value is File => value instanceof File)

    if (files.length === 0) {
      return NextResponse.json({ error: "At least one file is required" }, { status: 400 })
    }

    const fileError = files.map(taskAttachmentError).find(Boolean)
    if (fileError) return NextResponse.json({ error: fileError }, { status: 400 })

    const uploadId = formData.get("uploadId")
    let assembled: Buffer | undefined
    let existingSubmissions: Awaited<ReturnType<typeof listBacklogSubmissions>> | undefined
    if (uploadId !== null) {
      const part = Number(formData.get("part"))
      const size = Number(formData.get("size"))
      const total = Math.ceil(size / taskAttachmentPartBytes)
      const file = files[0]
      const error = taskAttachmentError({ name: file.name, type: file.type, size })
      if (typeof uploadId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(uploadId) ||
          files.length !== 1 || !Number.isSafeInteger(size) || !Number.isSafeInteger(part) || part < 0 || part >= total ||
          file.size !== Math.min(taskAttachmentPartBytes, size - part * taskAttachmentPartBytes) || error) {
        return NextResponse.json({ error: error ?? "Invalid upload part." }, { status: 400 })
      }
      if (part === total - 1) {
        existingSubmissions = await listBacklogSubmissions(id, user.id)
        const existing = existingSubmissions.find((submission) => submission.id === uploadId && submission.uploadedByUserId === user.id)
        if (existing) return NextResponse.json({ submissions: [toActiveSubmissionResponse(existing)] })
      }
      const db = await taskAttachmentParts()
      const scope = [user.id, id, uploadId]
      if (part === 0) await db.query("delete from public.task_attachment_upload_parts where received_at < now() - interval '1 hour'")
      await db.query("insert into public.task_attachment_upload_parts (user_id, task_id, upload_id, part, contents) values ($1, $2, $3, $4, $5) on conflict do nothing", [...scope, part, Buffer.from(await file.arrayBuffer())])
      if (part < total - 1) return NextResponse.json({}, { status: 202 })
      const { rows: [result] } = await db.query<{ contents: Buffer }>(
        "select string_agg(contents, ''::bytea order by part) as contents from public.task_attachment_upload_parts where user_id=$1 and task_id=$2 and upload_id=$3 having count(*)=$4::int and min(part)=0 and max(part)=$4::int-1 and sum(octet_length(contents))=$5",
        [...scope, total, size],
      )
      if (!result) return NextResponse.json({ error: "The upload is incomplete. Select the file and try again." }, { status: 409 })
      assembled = result.contents
    }

    const contents = assembled ? [assembled] : await Promise.all(files.map(async (file) => Buffer.from(await file.arrayBuffer())))
    if (contents.some(hasVideoSignature)) {
      return NextResponse.json({ error: "Video files cannot be uploaded as task attachments." }, { status: 400 })
    }
    existingSubmissions ??= await listBacklogSubmissions(id, user.id)
    const usedFileNames = new Set(
      existingSubmissions.map((submission) => submission.fileName.trim().toLowerCase())
    )

    const submissions = await Promise.all(
      files.map(async (file, index) => {
        const submissionId = typeof uploadId === "string" ? uploadId : randomUUID()
        const versionedFileName = createVersionedFileName(file.name, usedFileNames)
        const safeName = sanitizeFileName(versionedFileName) || "submission"
        const bytes = contents[index]

        return createBacklogSubmission({
          id: submissionId,
          backlogItemId: id,
          fileName: versionedFileName,
          fileUrl: `/api/backlog-items/${id}/submissions/file?submissionId=${encodeURIComponent(submissionId)}&filename=${encodeURIComponent(safeName)}`,
          fileType: file.type || "application/octet-stream",
          fileSize: bytes.length,
          fileData: bytes,
        }, user.id)
      })
    )

    if (submissions.some((submission) => submission === null)) {
      return NextResponse.json(
        { error: "Backlog item not found" },
        { status: 404 }
      )
    }

    const createdSubmissions = submissions.filter(
      (submission): submission is NonNullable<(typeof submissions)[number]> =>
        submission !== null
    )

    if (user.role === "student" && createdSubmissions.length > 0) {
      try {
      const taskResult = await getDb().query<{ project_id: string; title: string }>(
        `select project_id, title from backlog where id = $1 limit 1`,
        [id]
      )
      const task = taskResult.rows[0]

      if (task) {
        const uploadedNames = createdSubmissions.map((submission) => submission.fileName)
        const fileLabel = uploadedNames.length === 1
          ? `the file “${uploadedNames[0]}”`
          : `${uploadedNames.length} files`

        await notifyProjectAdvisers({
          projectId: task.project_id,
          actorUserId: user.id,
          backlogItemId: id,
          taskTitle: task.title,
          actorName: user.name,
          notificationType: "student_file_submitted",
          notificationTitle: "New task file submitted",
          notificationMessage: `${user.name} uploaded ${fileLabel} to “${task.title}”.`,
          dedupeKey: `student-file:${createdSubmissions.map((submission) => submission.id).join(":")}`,
        })
      }
      } catch { console.error("Files saved, but the submission notification could not be created.") }
    }

    if (typeof uploadId === "string") {
      try {
        const db = await taskAttachmentParts()
        await db.query("delete from public.task_attachment_upload_parts where user_id=$1 and task_id=$2 and upload_id=$3", [user.id, id, uploadId])
      } catch { console.error("Could not clear saved task attachment parts.") }
    }
    revalidateTag("backlog-items", "max")

    return NextResponse.json(
      { submissions: createdSubmissions.map(toActiveSubmissionResponse) },
      { status: 201 }
    )
  } catch (error) {
    console.error("Failed to upload backlog submissions", error)
    const errorMessage = error instanceof Error ? error.message : String(error)
    return NextResponse.json(
      {
        error: "Failed to upload backlog submissions",
        details: errorMessage,
      },
      { status: 500 }
    )
  }
}
