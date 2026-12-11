import { canAccessTask } from "@/lib/server-project-access"
import { NextResponse } from "next/server"

import { getBacklogSubmissionAsset } from "@backend/repositories/attachments-repository"
import { requireAuthenticatedUser } from "@/lib/server-auth"
import { isSuperAdminViewer } from "@/lib/server-admin-viewer"

export const runtime = "nodejs"

function getContentDisposition(fileName: string, download: boolean) {
  const safeFileName = fileName.replace(/["\\\r\n]/g, "_")
  const encodedFileName = encodeURIComponent(fileName)

  return `${download ? "attachment" : "inline"}; filename="${safeFileName}"; filename*=UTF-8''${encodedFileName}`
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser()

    if (isSuperAdminViewer(user.id)) {
      return NextResponse.json(
        { error: "Submission content is restricted for the super admin account." },
        { status: 403 }
      )
    }

    const { id } = await params
    if (!(await canAccessTask(id, user.id))) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 })
    }
    const url = new URL(request.url)
    const submissionId = url.searchParams.get("submissionId")?.trim()
    const shouldDownload = url.searchParams.get("download") === "1"

    if (!submissionId) {
      return NextResponse.json(
        { error: "submissionId is required" },
        { status: 400 }
      )
    }

    const asset = await getBacklogSubmissionAsset(id, submissionId, user.id)

    if (!asset) {
      return NextResponse.json(
        { error: "Submission not found" },
        { status: 404 }
      )
    }

    if (!asset.fileData) {
      return NextResponse.redirect(new URL(asset.fileUrl, request.url))
    }

    const data = asset.fileData
    let offset = 0
    const fileBody = new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = data.subarray(offset, offset + 256 * 1024)
        controller.enqueue(chunk)
        offset += chunk.length
        if (offset >= data.length) controller.close()
      },
    })

    return new NextResponse(fileBody, {
      headers: {
        "Content-Type": asset.fileType || "application/octet-stream",
        "Content-Length": String(asset.fileSize),
        "Content-Disposition": getContentDisposition(
          asset.fileName,
          shouldDownload
        ),
        "Cache-Control": "private, no-store",
      },
    })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    const isAuthError = errorMessage === "Unauthorized"

    return NextResponse.json(
      { error: "Failed to load submission file", details: errorMessage },
      { status: isAuthError ? 401 : 500 }
    )
  }
}
