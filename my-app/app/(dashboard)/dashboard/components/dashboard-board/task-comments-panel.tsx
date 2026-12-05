import { useRef, useState } from "react"
import { isCommentImage, readCommentAsset } from "@/lib/comment-assets"
import { Ellipsis, File, ImageIcon, Paperclip, Reply, ThumbsUp, Trash2, X } from "lucide-react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { COMMENT_BODY_MAX_LENGTH } from "@/lib/text-validation"

import { AssigneeCombobox } from "../../backlog/components/assignee-combobox"
import { StatusCombobox } from "../../backlog/components/status-combobox"
import { getAssigneeOption } from "../../backlog/types"
import { PriorityBadge, TaskStatusBadge } from "../task-state-badges"
import type { DashboardComment, DashboardSubmission, TodoItem } from "../../types"
import { formatDeadline, getInitials } from "../../utils"
import { formatCommentTime } from "./utils"

type TaskCommentsPanelProps = {
  selectedTodo: TodoItem
  mobileCommentsOpen?: boolean
  canAccessComments: boolean
  canChangeTaskState: boolean
  canEditAssignee?: boolean
  isSavingTaskStatus?: boolean
  currentUserId?: string | null
  creatorNamesById?: Record<string, string>
  comments: DashboardComment[]
  submissions: DashboardSubmission[]
  isLoadingComments: boolean
  hasCommentsError: boolean
  onRetryComments: () => void
  isSavingComment: boolean
  isEditingComments: boolean
  commentError: string | null
  commentDraft: string
  replyToComment: DashboardComment | null
  commentAssets: string[]
  commentImageInputRef: React.RefObject<HTMLInputElement | null>
  commentFileInputRef: React.RefObject<HTMLInputElement | null>
  onCommentDraftChange: (value: string) => void
  onCommentEditStart: () => void
  onCommentSave: () => void
  onCommentCancel: () => void
  onCommentAssetAttach: (todoId: string, files: FileList | null) => void
  onCommentAssetRemove: (index: number) => void
  onReplyToComment: (comment: DashboardComment) => void
  onEditComment: (comment: DashboardComment) => void
  onDeleteComment: (comment: DashboardComment) => void
  onStatusChange: (todoId: string, nextStatus: TodoItem["status"]) => void
  onAssigneeChange: (todoId: string, assigneeId: string | null) => void
}

function CommentAttachment({
  value,
  submissions = [],
}: {
  value: string
  submissions?: DashboardSubmission[]
}) {
  const asset = readCommentAsset(value)
  const matches = asset ? [] : submissions.filter((submission) => submission.fileName === value)
  const submission = matches.length === 1 ? matches[0] : undefined
  const name = asset?.name ?? value
  const mime = asset?.mime ?? submission?.fileType ?? ""
  const fileClassName = "inline-flex max-w-full items-center gap-2 break-all rounded-lg border px-3 py-1 text-xs"

  if (!asset && !submission) {
    return <span className={fileClassName} title="Original file unavailable. Reattach it by editing the comment.">{name}</span>
  }

  if (isCommentImage(mime)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={asset ? `data:${mime};base64,${asset.data}` : submission?.fileUrl}
        alt={name}
        className="block max-h-64 max-w-full rounded-md object-contain"
      />
    )
  }

  const fileUrl = submission?.fileUrl ?? ""
  return (
    <a
      href={asset ? `data:application/octet-stream;base64,${asset.data}` : `${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1`}
      download={name}
      className={`${fileClassName} hover:underline`}
      aria-label={`Download ${name}`}
    >
      <File className="h-3.5 w-3.5 shrink-0" />
      {name}
    </a>
  )
}

function CommentQuote({ comment, submissions }: {
  comment?: DashboardComment
  submissions: DashboardSubmission[]
}) {
  if (!comment) {
    return <p className="text-xs text-muted-foreground">Original comment unavailable</p>
  }

  return (
    <blockquote className="min-w-0 rounded-md border-l-2 border-primary bg-muted/50 px-3 py-2 text-xs">
      <p className="mb-1 font-medium text-muted-foreground">Replying to comment</p>
      {comment.body ? (
        <p className="whitespace-pre-wrap break-words">{comment.body}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {comment.attachments.map((asset, index) => (
          <CommentAttachment key={index} value={asset} submissions={submissions} />
        ))}
      </div>
    </blockquote>
  )
}

function CommentLike({ comment, taskId }: { comment: DashboardComment; taskId: string }) {
  const [reaction, setReaction] = useState({ liked: comment.liked ?? false, likeCount: comment.likeCount ?? 0 })
  const pending = useRef(false)
  const [likeError, setLikeError] = useState(false)

  async function toggleLike() {
    if (pending.current) return
    pending.current = true
    setLikeError(false)
    try {
      const response = await fetch(`/api/backlog-items/${taskId}/comments`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentId: comment.id, liked: !reaction.liked }),
      })
      if (!response.ok) throw new Error("Could not update the like.")
      setReaction(await response.json())
    } catch {
      setLikeError(true)
    } finally {
      pending.current = false
    }
  }

  return (
    <>
      <button type="button" aria-pressed={reaction.liked} onClick={() => void toggleLike()}
        className={`inline-flex items-center gap-1 text-xs hover:underline ${reaction.liked ? "text-[var(--brand-primary)]" : ""}`}>
        <ThumbsUp className="h-3.5 w-3.5" />
        {reaction.liked ? "Liked" : "Like"}{reaction.likeCount > 0 ? ` (${reaction.likeCount})` : ""}
      </button>
      {likeError ? <span role="alert" className="text-xs text-destructive">Could not update like. Try again.</span> : null}
    </>
  )
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

export function TaskCommentsPanel({
  selectedTodo,
  mobileCommentsOpen = false,
  canAccessComments,
  canChangeTaskState,
  canEditAssignee = false,
  isSavingTaskStatus = false,
  currentUserId = null,
  creatorNamesById = {},
  comments,
  submissions,
  isLoadingComments,
  hasCommentsError,
  onRetryComments,
  isSavingComment,
  isEditingComments,
  commentError,
  commentDraft,
  replyToComment,
  commentAssets,
  commentImageInputRef,
  commentFileInputRef,
  onCommentDraftChange,
  onCommentEditStart,
  onCommentSave,
  onCommentCancel,
  onCommentAssetAttach,
  onCommentAssetRemove,
  onReplyToComment,
  onEditComment,
  onDeleteComment,
  onStatusChange,
  onAssigneeChange,
}: TaskCommentsPanelProps) {
  const selectedAssignee = getAssigneeOption(selectedTodo.assigneeId)
  const normalizedCurrentUserId = currentUserId?.trim() ?? ""
  const createdByUserId = selectedTodo.createdByUserId?.trim() ?? ""
  const createdByLabel = (() => {
    if (selectedTodo.createdByName?.trim()) {
      return selectedTodo.createdByName.trim()
    }
    if (!createdByUserId) {
      return "Not available"
    }

    return creatorNamesById[createdByUserId]?.trim() || "Unknown user"
  })()
  const knownMentionNames = Array.from(
    new Set(
      comments
        .map((comment) => comment.author.trim())
        .filter(Boolean)
        .sort((left, right) => right.length - left.length)
    )
  )
  const taskMeta = [
    { label: "Status", value: selectedTodo.status },
    { label: "Priority", value: selectedTodo.priority },
    {
      label: "Start date",
      value: selectedTodo.startDate
        ? formatDeadline(selectedTodo.startDate)
        : "No start date",
    },
    {
      label: "Due date",
      value: selectedTodo.deadline
        ? formatDeadline(selectedTodo.deadline)
        : "No due date",
    },
    {
      label: "Assignee",
      value: selectedAssignee?.name ?? "Unassigned",
    },
    { label: "Created by", value: createdByLabel },
  ]

  const renderCommentSkeleton = () => (
    <div className="flex gap-3">
      <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-3">
        <div className="space-y-2">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="h-4 w-32" />
        <div className="flex items-center gap-3">
          <Skeleton className="h-3 w-10" />
          <Skeleton className="h-3 w-8" />
        </div>
      </div>
    </div>
  )

  const renderCommentBody = (comment: DashboardComment) => {
    if (!comment.body) {
      return null
    }

    if (knownMentionNames.length === 0) {
      return (
        <span className="whitespace-pre-wrap break-words">{comment.body}</span>
      )
    }

    const mentionPattern = new RegExp(
      `@(?:${knownMentionNames.map(escapeRegExp).join("|")})`,
      "g"
    )
    const segments: Array<{ type: "text" | "mention"; value: string }> = []
    let lastIndex = 0

    for (const match of comment.body.matchAll(mentionPattern)) {
      const mention = match[0]
      const matchIndex = match.index ?? 0

      if (matchIndex > lastIndex) {
        segments.push({
          type: "text",
          value: comment.body.slice(lastIndex, matchIndex),
        })
      }

      segments.push({ type: "mention", value: mention })
      lastIndex = matchIndex + mention.length
    }

    if (lastIndex < comment.body.length) {
      segments.push({
        type: "text",
        value: comment.body.slice(lastIndex),
      })
    }

    if (segments.length === 0) {
      segments.push({ type: "text", value: comment.body })
    }

    return segments.map((segment, index) =>
      segment.type === "mention" ? (
        <span
          key={`${comment.id}-mention-${index}`}
          className="rounded-full bg-[color:rgba(var(--brand-primary-rgb),0.1)] px-2 py-0.5 text-xs font-medium text-[var(--brand-primary-fixed)] dark:bg-[color:rgba(var(--brand-primary-rgb),0.2)] dark:text-[var(--brand-link)]"
        >
          {segment.value}
        </span>
      ) : (
        <span
          key={`${comment.id}-text-${index}`}
          className="whitespace-pre-wrap break-words"
        >
          {segment.value}
        </span>
      )
    )
  }

  return (
    <aside className={`order-first min-w-0 shrink-0 p-4 sm:p-5 lg:order-2 lg:min-h-0 lg:p-6 ${mobileCommentsOpen ? "" : "max-lg:pb-0"}`}>
      <div className={`flex min-w-0 flex-col [overflow-wrap:anywhere] lg:pr-4 ${canAccessComments ? "lg:h-full" : ""}`}>
        <section className={`rounded-[2px] border border-slate-200 bg-slate-50/80 p-2.5 dark:border-[var(--border)] dark:bg-[var(--card)] lg:mb-3 ${mobileCommentsOpen ? "max-lg:hidden" : ""}`}>
          <div className="mb-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Details
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
            {taskMeta.map((item) => (
              <div
                key={item.label}
                className="min-w-0"
              >
                <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  {item.label}
                </p>
                {item.label === "Status" ? (
                  <div className="mt-0.5">
                    {canChangeTaskState ? (
                    <StatusCombobox
                      value={selectedTodo.status}
                      disabled={isSavingTaskStatus}
                      onChange={(value) =>
                        onStatusChange(selectedTodo.id, value as TodoItem["status"])
                      }
                    />
                    ) : <TaskStatusBadge status={selectedTodo.status} />}
                  </div>
                ) : item.label === "Priority" ? (
                  <div className="mt-0.5">
                    <PriorityBadge priority={selectedTodo.priority} />
                  </div>
                ) : item.label === "Assignee" ? (
                  <div className="mt-1">
                    {canEditAssignee && selectedTodo.status !== "completed" ? (
                      <AssigneeCombobox
                        value={selectedTodo.assigneeId}
                        onChange={(assigneeId) => onAssigneeChange(selectedTodo.id, assigneeId)}
                        className="border-slate-200 bg-transparent hover:bg-slate-100 dark:border-[var(--input)] dark:bg-[var(--card)] dark:hover:bg-[var(--surface-hover)]"
                        fallbackClassName="text-[9px]"
                        unassignedIconClassName="text-slate-500 dark:text-slate-300"
                        contentClassName="dark:border-[var(--border)] dark:bg-[var(--card)]"
                      />
                    ) : (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          {selectedAssignee?.initials ? (
                            <Avatar userId={selectedTodo.assigneeId} tabIndex={0} className="h-7 w-7 cursor-default">
                              <AvatarFallback className="text-[9px]">
                                {selectedAssignee.initials}
                              </AvatarFallback>
                            </Avatar>
                          ) : (
                            <div tabIndex={0} className="flex h-7 w-7 cursor-default items-center justify-center rounded-full border border-slate-200 bg-white text-[11px] font-medium text-slate-500 dark:border-[var(--input)] dark:bg-[var(--card)] dark:text-slate-300">
                              -
                            </div>
                          )}
                        </TooltipTrigger>
                        <TooltipContent sideOffset={6}>
                          <p className="text-xs font-medium">{item.value}</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    )}
                  </div>
                ) : item.label === "Created by" ? (
                  <div className="mt-1 flex min-w-0 items-center gap-2">
                    {createdByUserId ? (
                      <Avatar name={item.value} userId={createdByUserId} className="h-7 w-7 shrink-0 cursor-default">
                        <AvatarFallback className="text-[9px]">
                          {getInitials(item.value)}
                        </AvatarFallback>
                      </Avatar>
                    ) : (
                      <div className="flex h-7 w-7 shrink-0 cursor-default items-center justify-center rounded-full border border-slate-200 bg-white text-[11px] font-medium text-slate-500 dark:border-[var(--input)] dark:bg-[var(--card)] dark:text-slate-300">
                        -
                      </div>
                    )}
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <p className="min-w-0 truncate whitespace-nowrap text-xs text-slate-800 dark:text-slate-200">
                            {item.value}
                          </p>
                        </TooltipTrigger>
                        <TooltipContent sideOffset={6}>
                          <p className="text-xs font-medium">{item.value}</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                ) : (
                  <p className="mt-0.5 truncate text-xs text-slate-800 dark:text-slate-200">
                    {item.value}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>

        {canAccessComments ? (
        <section className={`min-h-0 flex flex-1 flex-col overflow-hidden rounded-[2px] border border-slate-200 bg-white p-4 dark:border-[var(--border)] dark:bg-[var(--card)] ${mobileCommentsOpen ? "" : "max-lg:hidden"}`}>
          <div className="mb-4 shrink-0">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Comments
            </h3>
          </div>
          <div className="max-h-80 min-h-0 flex-1 overflow-y-auto pr-1 lg:max-h-none">
              <div className="flex min-h-full flex-col">
              {isLoadingComments ? (
                <div className="space-y-4">
                  {Array.from({ length: 2 }).map((_, index) => (
                    <div key={index}>{renderCommentSkeleton()}</div>
                  ))}
                </div>
              ) : hasCommentsError ? (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <p role="status">Couldn’t load comments.</p>
                  <button
                    type="button"
                    className="rounded px-1 font-medium underline underline-offset-4 focus-visible:outline focus-visible:outline-2"
                    onClick={onRetryComments}
                  >
                    Retry
                  </button>
                </div>
              ) : comments.length > 0 ? (
                <div className="space-y-4">
                {comments.map((comment) => {
                  const canManageComment =
                    Boolean(normalizedCurrentUserId) &&
                    comment.authorUserId === normalizedCurrentUserId

                  return (
                    <div key={comment.id} className="flex gap-3">
                    <Avatar userId={comment.authorUserId} name={comment.author || "Unknown user"} className="h-9 w-9">
                      <AvatarFallback className="text-xs">
                        {getInitials(comment.author || "Unknown User")}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {comment.author}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatCommentTime(comment.createdAt)}
                          </p>
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              disabled={!canManageComment}
                              className="ml-auto rounded-[2px] p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-[var(--surface-hover)] dark:hover:text-slate-200"
                            >
                              <Ellipsis className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-32">
                            <DropdownMenuItem
                              disabled={!canManageComment}
                              onSelect={() => onEditComment(comment)}
                            >
                              Edit
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              disabled={!canManageComment}
                              className="text-red-600 focus:text-red-700 dark:text-red-400 dark:focus:text-red-300"
                              onSelect={() => onDeleteComment(comment)}
                            >
                              <Trash2 className="h-4 w-4" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      {comment.replyToCommentId ? (
                        <CommentQuote
                          comment={comments.find((original) => original.id === comment.replyToCommentId)}
                          submissions={submissions}
                        />
                      ) : null}
                      {comment.body ? (
                        <div className="flex flex-wrap items-center gap-1 text-sm text-slate-700 dark:text-slate-300">
                          {renderCommentBody(comment)}
                        </div>
                      ) : null}
                      {comment.attachments.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {comment.attachments.map((asset, index) => (
                            <CommentAttachment key={index} value={asset} submissions={submissions} />
                          ))}
                        </div>
                      ) : null}
                      <div className="flex items-center gap-3 text-slate-500 dark:text-slate-400">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-xs transition hover:text-slate-700 dark:hover:text-slate-200"
                          onClick={() => onReplyToComment(comment)}
                        >
                          <Reply className="h-3.5 w-3.5" />
                          <span>Reply</span>
                        </button>
                        <CommentLike key={`${comment.id}-${currentUserId}`} comment={comment} taskId={selectedTodo.id} />
                      </div>
                    </div>
                  </div>
                  )
                })}
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center rounded-[2px] border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center dark:border-[var(--border)] dark:bg-[var(--card)]">
                  <p className="text-sm text-slate-500 dark:text-slate-400">No comments yet.</p>
                </div>
              )}
              </div>
          </div>

          <div className="shrink-0 border-t border-slate-200 pt-4 dark:border-[var(--border)]">
            {isEditingComments ? (
              <div className="space-y-2 rounded-[2px] border border-slate-200 bg-white p-3 dark:border-[var(--border)] dark:bg-[var(--card)]">
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 dark:border-[var(--border)]">
                  <button
                    type="button"
                    disabled={isSavingComment}
                    className="inline-flex min-h-7 items-center gap-1.5 rounded-[2px] border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 dark:border-[var(--border)] dark:text-slate-300 dark:hover:bg-[var(--surface-hover)]"
                    onClick={() => commentImageInputRef.current?.click()}
                  >
                    <ImageIcon className="h-3 w-3" />
                    Image
                  </button>
                  <button
                    type="button"
                    disabled={isSavingComment}
                    className="inline-flex min-h-7 items-center gap-1.5 rounded-[2px] border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 dark:border-[var(--border)] dark:text-slate-300 dark:hover:bg-[var(--surface-hover)]"
                    onClick={() => commentFileInputRef.current?.click()}
                  >
                    <Paperclip className="h-3 w-3" />
                    Files
                  </button>
                  <input
                    ref={commentImageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    multiple
                    onChange={(event) => {
                      onCommentAssetAttach(selectedTodo.id, event.target.files)
                      event.target.value = ""
                    }}
                  />
                  <input
                    ref={commentFileInputRef}
                    type="file"
                    className="hidden"
                    multiple
                    onChange={(event) => {
                      onCommentAssetAttach(selectedTodo.id, event.target.files)
                      event.target.value = ""
                    }}
                  />
                </div>
                {replyToComment ? <CommentQuote comment={replyToComment} submissions={submissions} /> : null}
                <Textarea
                  autoFocus
                  disabled={isSavingComment}
                  value={commentDraft}
                  onChange={(event) =>
                    onCommentDraftChange(
                      event.target.value.slice(0, COMMENT_BODY_MAX_LENGTH)
                    )
                  }
                  maxLength={COMMENT_BODY_MAX_LENGTH}
                  placeholder="Add a comment..."
                  className="min-h-10 max-h-24 resize-none overflow-y-auto border-0 px-0 text-sm text-slate-700 shadow-none focus-visible:ring-0 dark:bg-transparent dark:text-slate-200 sm:min-h-12"
                />
                <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Maximum {COMMENT_BODY_MAX_LENGTH} characters</span>
                  <span>
                    {commentDraft.length}/{COMMENT_BODY_MAX_LENGTH}
                  </span>
                </div>
                {commentAssets.length > 0 && (
                  <div className="flex max-h-24 flex-wrap gap-2 overflow-y-auto">
                    {commentAssets.map((asset, index) => {
                      const attachment = readCommentAsset(asset)
                      const isImage = attachment && isCommentImage(attachment.mime)

                      return (
                        <div
                          key={index}
                          className={isImage
                            ? "relative h-16 w-24 shrink-0 rounded-md bg-muted [&>img]:h-full [&>img]:w-full"
                            : "relative flex max-w-full items-center rounded-lg border pr-8 [&>a]:border-0 [&>span]:border-0"}
                        >
                          <CommentAttachment value={asset} />
                          <button
                            type="button"
                            className={`absolute right-1 grid size-6 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 ${isImage ? "top-1 bg-slate-950/85 text-white hover:bg-slate-950" : "hover:bg-muted"}`}
                            aria-label={`Remove ${attachment?.name ?? asset}`}
                            disabled={isSavingComment}
                            onClick={() => onCommentAssetRemove(index)}
                          >
                            <X className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
                {commentError ? <p role="alert" className="text-sm text-destructive">{commentError}</p> : null}
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-8 px-3"
                    disabled={isSavingComment}
                    onClick={onCommentSave}
                  >
                    {isSavingComment ? "Sending..." : "Send"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-8 px-3"
                    disabled={isSavingComment}
                    onClick={onCommentCancel}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="w-full rounded-[2px] border border-slate-200 bg-slate-50 p-3 text-left text-sm text-slate-600 transition hover:border-slate-300 hover:bg-white dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-300 dark:hover:border-[var(--surface-hover)] dark:hover:bg-[var(--surface-hover)]"
                onClick={onCommentEditStart}
              >
                {commentDraft || "Add a comment..."}
              </button>
            )}
          </div>
        </section>
        ) : null}
      </div>
    </aside>
  )
}
