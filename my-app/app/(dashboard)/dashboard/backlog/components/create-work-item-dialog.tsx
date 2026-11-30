"use client"

import * as React from "react"
import { format } from "date-fns"
import { CalendarIcon, Check, ChevronDown, UserRound } from "lucide-react"

import { getLocalDateString, getTrustedTodayDateString } from "@/lib/trusted-time"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { getResearchCountUnit, type ResearchApproach } from "@/lib/projects"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { hasInvalidTaskTitleCharacters, TASK_SPRINT_NAME_MAX_LENGTH, TASK_TITLE_CHARACTERS_ERROR } from "@/lib/text-validation"
import { PriorityIcon } from "../../components/priority-icon"
import { assigneeOptions, getAssigneeOption } from "../types"

const TASK_DESCRIPTION_MAX_LENGTH = 255

type CreateWorkItemDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  startDate?: Date
  dueDate?: Date
  description: string
  assigneeId?: string | null
  priority?: "Low" | "Medium" | "High"
  chapterNumber?: number | null
  requiresChapter?: boolean
  researchApproach?: ResearchApproach
  supportsResearchTracking?: boolean
  titleError?: string | null
  onTitleChange: (value: string) => void
  onStartDateChange: (value: Date | undefined) => void
  onDueDateChange: (value: Date | undefined) => void
  onDescriptionChange: (value: string) => void
  onAssigneeChange?: (value: string | null) => void
  onPriorityChange?: (value: "Low" | "Medium" | "High") => void
  onChapterChange?: (value: number) => void
  isSubmitting?: boolean
  onAddItem: (researchTarget?: number) => void
  mode?: "task" | "subtask"
}

export function CreateWorkItemDialog({
  open,
  onOpenChange,
  title,
  startDate,
  dueDate,
  description,
  assigneeId = null,
  priority = "Medium",
  chapterNumber = null,
  requiresChapter = true,
  researchApproach,
  supportsResearchTracking,
  titleError = null,
  onTitleChange,
  onStartDateChange,
  onDueDateChange,
  onDescriptionChange,
  onAssigneeChange,
  onPriorityChange,
  onChapterChange,
  isSubmitting = false,
  onAddItem,
  mode = "task",
}: CreateWorkItemDialogProps) {
  const hasInvalidTitle = hasInvalidTaskTitleCharacters(title)
  const displayedTitleError = hasInvalidTitle ? TASK_TITLE_CHARACTERS_ERROR : titleError
  const [startDateOpen, setStartDateOpen] = React.useState(false)
  const [dueDateOpen, setDueDateOpen] = React.useState(false)
  const [trackResearch, setTrackResearch] = React.useState(false)
  const [researchTarget, setResearchTarget] = React.useState("")
  const showResearchOption = supportsResearchTracking === true && mode === "task"
  const researchUnit = getResearchCountUnit(researchApproach)
  const startsResearchCounter = showResearchOption && trackResearch
  const target = Number(researchTarget)
  const validResearchTarget = Number.isInteger(target) && target >= 1 && target <= 1000000

  React.useEffect(() => {
    if (!open) {
      setTrackResearch(false)
      setResearchTarget("")
    }
  }, [open])

  const normalizeDate = (date: Date) => {
    const nextDate = new Date(date)
    nextDate.setHours(0, 0, 0, 0)
    return nextDate
  }

  const isPastDate = (date: Date) => {
    return getLocalDateString(date) < getTrustedTodayDateString()
  }

  const isBeforeStartDate = (date: Date) => {
    if (!startDate) {
      return false
    }

    return normalizeDate(date) < normalizeDate(startDate)
  }

  const isBeforeDate = (date: Date, minimumDate: Date) => {
    return normalizeDate(date) < normalizeDate(minimumDate)
  }

  React.useEffect(() => {
    if (!open) {
      setStartDateOpen(false)
      setDueDateOpen(false)
    }
  }, [open])

  const isSubtaskMode = mode === "subtask"
  const selectedAssignee = getAssigneeOption(assigneeId)
  const normalizedDescription = description.slice(0, TASK_DESCRIPTION_MAX_LENGTH)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md overflow-y-auto rounded-[2px] border-slate-200 bg-white px-3 py-4 text-slate-900 sm:px-5 dark:border-[var(--border)] dark:bg-[var(--background)] dark:text-slate-100">
        <DialogHeader className="border-b border-slate-200 pb-2 dark:border-[var(--border)]">
          <DialogTitle className="font-display text-left tracking-tight text-slate-900 dark:text-slate-100">
            {isSubtaskMode ? "Create new subtask." : "Create new task."}
          </DialogTitle>
        </DialogHeader>

        <div className="min-w-0 space-y-3 py-1">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="title" className="text-slate-900 dark:text-slate-100">
                Title <span className="text-red-500">*</span>
              </Label>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {title.length}/{TASK_SPRINT_NAME_MAX_LENGTH}
              </span>
            </div>
            <Input
              id="title"
              aria-invalid={Boolean(displayedTitleError)}
              aria-describedby={displayedTitleError ? "task-title-error" : undefined}
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
              placeholder="Enter task title"
              maxLength={TASK_SPRINT_NAME_MAX_LENGTH}
              className="h-8 max-w-full rounded-[2px] border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-500 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            {displayedTitleError ? (
              <p id="task-title-error" className="text-xs text-red-500">{displayedTitleError}</p>
            ) : null}
          </div>

          {isSubtaskMode ? null : (
            <>
              {requiresChapter ? <div className="min-w-0 space-y-1">
                <Label className="text-slate-900 dark:text-slate-100">
                  Chapter <span className="text-red-500">*</span>
                </Label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" className="h-8 w-full justify-between rounded-[2px] border-slate-200 bg-white px-3 text-sm font-normal dark:border-[var(--border)] dark:bg-[var(--card)]">
                      <span>{chapterNumber ? `Chapter ${chapterNumber}` : "Select chapter"}</span>
                      <ChevronDown className="h-4 w-4 text-slate-500" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
                    {[1, 2, 3, 4, 5].map((chapter) => (
                      <DropdownMenuItem key={chapter} onSelect={() => onChapterChange?.(chapter)}>
                        <BookOpenIcon chapter={chapter} />
                        <span className="flex-1">Chapter {chapter}</span>
                        <Check className={cn("h-4 w-4", chapterNumber === chapter ? "opacity-100" : "opacity-0")} />
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div> : null}
              <div className="min-w-0 space-y-1">
                <Label className="text-slate-900 dark:text-slate-100">
                  Start date <span className="text-red-500">*</span>
                </Label>
                <Popover open={startDateOpen} onOpenChange={setStartDateOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        "h-8 w-full justify-start rounded-[2px] border-slate-200 bg-white px-3 text-left text-sm font-normal text-slate-900 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100",
                        !startDate && "text-slate-500 dark:text-slate-500"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {startDate ? format(startDate, "PPP") : "Select date"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto border-slate-200 bg-white p-0 dark:border-[var(--border)] dark:bg-[var(--card)]" align="start">
                    <Calendar
                      mode="single"
                      selected={startDate}
                      onSelect={(date) => {
                        onStartDateChange(date)

                        if (date && dueDate && isBeforeDate(dueDate, date)) {
                          onDueDateChange(undefined)
                        }

                        if (!date) {
                          onDueDateChange(undefined)
                          setDueDateOpen(false)
                        }

                        setStartDateOpen(false)
                      }}
                      disabled={isPastDate}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <div className="min-w-0 space-y-1">
                <Label className="text-slate-900 dark:text-slate-100">
                  Due date <span className="text-red-500">*</span>
                </Label>
                <Popover open={dueDateOpen} onOpenChange={setDueDateOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      disabled={!startDate}
                      className={cn(
                        "h-8 w-full justify-start rounded-[2px] border-slate-200 bg-white px-3 text-left text-sm font-normal text-slate-900 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100",
                        !dueDate && "text-slate-500 dark:text-slate-500"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {dueDate
                        ? format(dueDate, "PPP")
                        : startDate
                        ? "Select date"
                        : "Select start date first"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto border-slate-200 bg-white p-0 dark:border-[var(--border)] dark:bg-[var(--card)]" align="start">
                    <Calendar
                      mode="single"
                      selected={dueDate}
                      onSelect={(date) => {
                        onDueDateChange(date)
                        setDueDateOpen(false)
                      }}
                      disabled={(date) => isPastDate(date) || isBeforeStartDate(date)}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <div className="grid min-w-0 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
                <div className="min-w-0 space-y-1">
                  <Label className="text-slate-900 dark:text-slate-100">
                    Assign
                  </Label>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="!h-8 !min-h-8 w-full justify-between rounded-[2px] border-slate-200 bg-white px-2 py-0 text-left text-sm font-normal leading-none text-slate-900 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {selectedAssignee ? (
                            <Avatar name={selectedAssignee.name} userId={selectedAssignee.id} className="h-6 w-6">
                              <AvatarFallback className="text-[9px]">
                                {selectedAssignee.initials ?? "A"}
                              </AvatarFallback>
                            </Avatar>
                          ) : (
                            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white dark:border-[var(--input)] dark:bg-[var(--card)]">
                              <UserRound className="h-3.5 w-3.5 text-slate-500 dark:text-slate-300" />
                            </span>
                          )}
                          <span className="truncate">
                            {selectedAssignee?.name ?? "Unassigned"}
                          </span>
                        </span>
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      className="w-[var(--radix-dropdown-menu-trigger-width)] border-slate-200 bg-white text-slate-700 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-200"
                    >
                      <DropdownMenuItem
                        className={
                          !assigneeId
                            ? "bg-slate-100 text-slate-900 dark:bg-[var(--surface-hover)] dark:text-slate-100"
                            : undefined
                        }
                        onSelect={() => onAssigneeChange?.(null)}
                      >
                        <span className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white dark:border-[var(--input)] dark:bg-[var(--card)]">
                          <UserRound className="h-3.5 w-3.5 text-slate-500 dark:text-slate-300" />
                        </span>
                        <span className="flex-1">Unassigned</span>
                        <Check className={cn("h-4 w-4", !assigneeId ? "opacity-100" : "opacity-0")} />
                      </DropdownMenuItem>
                      {assigneeOptions.map((option) => (
                        <DropdownMenuItem
                          key={option.id}
                          className={
                            assigneeId === option.id
                              ? "bg-slate-100 text-slate-900 dark:bg-[var(--surface-hover)] dark:text-slate-100"
                              : undefined
                          }
                          onSelect={() => onAssigneeChange?.(option.id)}
                        >
                          <Avatar name={option.name} userId={option.id} className="h-7 w-7">
                            <AvatarFallback className="text-[9px]">
                              {option.initials ?? "A"}
                            </AvatarFallback>
                          </Avatar>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{option.name}</span>
                            {option.email ? (
                              <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                                {option.email}
                              </span>
                            ) : null}
                          </span>
                          <Check className={cn("h-4 w-4", assigneeId === option.id ? "opacity-100" : "opacity-0")} />
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div className="min-w-0 space-y-1">
                  <Label className="text-slate-900 dark:text-slate-100">
                    Priority
                  </Label>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="!h-8 !min-h-8 w-full justify-between rounded-[2px] border-slate-200 bg-white px-3 py-0 text-sm font-normal leading-none text-slate-900 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100"
                      >
                        <span className="flex items-center gap-2">
                          <PriorityIcon
                            priority={priority}
                            className={
                              priority === "High"
                                ? "h-3.5 w-3.5 text-red-500"
                                : priority === "Low"
                                ? "h-3.5 w-3.5 text-[var(--brand-primary-fixed)]"
                                : "h-3.5 w-3.5 text-orange-500"
                            }
                          />
                          {priority}
                        </span>
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      className="w-[var(--radix-dropdown-menu-trigger-width)] rounded-[6px] border-slate-200 bg-white p-1 shadow-md dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-200"
                    >
                      {(["Low", "Medium", "High"] as const).map((option) => (
                        <DropdownMenuItem
                          key={option}
                          className={cn(
                            "rounded-[4px] text-sm",
                            priority === option &&
                              "bg-slate-100 text-slate-900 dark:bg-[var(--surface-hover)] dark:text-slate-100"
                          )}
                          onSelect={() => onPriorityChange?.(option)}
                        >
                          <PriorityIcon priority={option} />
                          {option}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            </>
          )}

          <div className="min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="description" className="text-slate-900 dark:text-slate-100">
                Description
              </Label>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {normalizedDescription.length}/{TASK_DESCRIPTION_MAX_LENGTH}
              </span>
            </div>
            <Textarea
              id="description"
              value={normalizedDescription}
              onChange={(event) =>
                onDescriptionChange(event.target.value.slice(0, TASK_DESCRIPTION_MAX_LENGTH))
              }
              placeholder="Write a short description"
              maxLength={TASK_DESCRIPTION_MAX_LENGTH}
              wrap="soft"
              className="min-h-[112px] max-h-[112px] max-w-full resize-none overflow-y-auto break-words rounded-[2px] border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-500 [field-sizing:fixed] [overflow-wrap:anywhere] dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          {showResearchOption ? (
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={trackResearch}
                  disabled={isSubmitting}
                  onChange={(event) => setTrackResearch(event.target.checked)}
                />
                Track research count
              </label>
              {trackResearch ? (
                <div className="space-y-1">
                  <Label htmlFor="task-research-target">Target {researchUnit}</Label>
                  <Input
                    id="task-research-target"
                    type="number"
                    className="[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    min={1}
                    max={1000000}
                    step={1}
                    value={researchTarget}
                    disabled={isSubmitting}
                    onChange={(event) => setResearchTarget(event.target.value)}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-2.5 dark:border-[var(--border)]">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 min-w-24 rounded-[2px] border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-[var(--border)] dark:bg-[var(--card)] dark:text-slate-100"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              style={{
                backgroundColor: "var(--brand-primary-fixed)",
                color: "var(--brand-primary-fixed-foreground)",
              }}
              size="sm"
            className="h-8 min-w-24 rounded-[2px] px-3 text-sm hover:opacity-90"
            onClick={() => onAddItem(startsResearchCounter ? target : undefined)}
            disabled={
              isSubmitting ||
              !title.trim() ||
              hasInvalidTitle ||
              (!isSubtaskMode && (!startDate || !dueDate))
              || (!isSubtaskMode && requiresChapter && !chapterNumber)
              || (startsResearchCounter && !validResearchTarget)
            }
          >
            {isSubmitting
              ? isSubtaskMode
                ? "Creating..."
                : "Adding..."
              : isSubtaskMode
              ? "Add subtask"
              : "Add item"}
          </Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
  )
}

function BookOpenIcon({ chapter }: { chapter: number }) {
  return <span className="flex h-6 w-6 items-center justify-center rounded bg-blue-500/10 text-[10px] font-semibold text-blue-500">{chapter}</span>
}
