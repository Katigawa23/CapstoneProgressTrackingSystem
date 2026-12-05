import { formatTrustedDateTime, getTrustedNowMs } from "@/lib/trusted-time"

export function formatCommentTime(createdAt: string) {
  const createdAtTime = new Date(createdAt).getTime()
  const minutesAgo = Math.max(
    0,
    Math.floor((getTrustedNowMs() - createdAtTime) / (1000 * 60))
  )

  if (minutesAgo < 1) {
    return "now"
  }

  if (minutesAgo === 1) {
    return "1 minute ago"
  }

  if (minutesAgo < 60) {
    return `${minutesAgo} minutes ago`
  }

  const hoursAgo = Math.floor(minutesAgo / 60)
  if (hoursAgo >= 24) {
    const daysAgo = Math.floor(hoursAgo / 24)
    return daysAgo === 1 ? "1 day ago" : `${daysAgo} days ago`
  }

  return hoursAgo === 1 ? "1 hour ago" : `${hoursAgo} hours ago`
}

export function formatSubmissionTime(uploadedAt: string) {
  if (Number.isNaN(new Date(uploadedAt).getTime())) {
    return "Uploaded recently"
  }

  return formatTrustedDateTime(uploadedAt)
}

export function formatSubmissionSize(fileSize: number) {
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    return "Unknown size"
  }

  if (fileSize < 1024) {
    return `${fileSize} B`
  }

  if (fileSize < 1024 * 1024) {
    return `${(fileSize / 1024).toFixed(1)} KB`
  }

  return `${(fileSize / (1024 * 1024)).toFixed(1)} MB`
}
