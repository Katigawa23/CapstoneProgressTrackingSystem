import type { BoardStatus } from "@/lib/task-status-transitions"
import type { SurveySummary } from "@/lib/task-survey"

export type ColumnId = BoardStatus

export type TodoItem = {
  id: string
  displayId: string
  orderIndex: number
  parentId?: string | null
  createdByUserId?: string | null
  createdByName?: string | null
  archivedByUserId?: string | null
  deletedByUserId?: string | null
  title: string
  description: string
  assignee: string
  assigneeIds?: string[]
  assigneeId?: string | null
  startDate: string
  deadline: string
  status: ColumnId
  checked?: boolean
  archived?: boolean
  archivedAt?: string | null
  deleted?: boolean
  deletedAt?: string | null
  comments: number
  links: number
  hasSubmission?: boolean
  surveyEnabled?: boolean
  surveys?: SurveySummary[]
  checklist: string
  priority: "Low" | "Medium" | "High"
}

export type BacklogApiItem = {
  id: string
  sequenceNumber: number
  orderIndex: number
  projectId?: string
  parentId?: string | null
  createdByUserId?: string | null
  createdByName?: string | null
  archivedByUserId?: string | null
  deletedByUserId?: string | null
  title: string
  description: string
  startDate: string | null
  dueDate: string | null
  status: string
  checked: boolean
  assigneeIds?: string[]
  assigneeId?: string | null
  priority?: "Low" | "Medium" | "High"
  archived?: boolean
  archivedAt?: string | null
  deleted?: boolean
  deletedAt?: string | null
  createdAt?: string
  commentCount?: number
  hasSubmission?: boolean
  surveyEnabled?: boolean
  surveys?: SurveySummary[]
}

export type DashboardComment = {
  replyToCommentId?: string | null
  liked?: boolean
  likeCount?: number
  id: string
  backlogItemId: string
  authorUserId?: string | null
  author: string
  body: string
  attachments: string[]
  createdAt: string
}

export type DashboardSubmission = {
  id: string
  backlogItemId: string
  uploadedByUserId?: string | null
  fileName: string
  fileUrl: string
  fileType: string
  fileSize: number
  uploadedAt: string
}

export type DashboardWebLink = {
  id: string
  backlogItemId: string
  uploadedByUserId?: string | null
  url: string
  label: string
  uploadedAt: string
}
