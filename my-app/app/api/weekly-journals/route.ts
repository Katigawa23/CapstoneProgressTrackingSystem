import { canAccessProject, canSendJournalFeedback } from "@/lib/server-project-access"
import { NextResponse } from "next/server"
import type { PoolClient } from "pg"

import { requireAuthenticatedUser } from "@/lib/server-auth"
import {
  ensureWeeklyJournalSchema,
  listWeeklyJournalAutoSummaries,
  listWeeklyJournals,
  reviewWeeklyJournal,
  saveWeeklyJournal,
  type WeeklyJournalEntry,
} from "@/lib/server-weekly-journal-repository"
import { capstonePhase, isCapstoneProject, journalCalendar } from "@/lib/capstone-calendar"
import { listCapstoneSchedules, withProjectJournalLock } from "@/lib/server-capstone-phases"
import { listProjects } from "@/lib/server-project-repository"
import { notifyProjectEmailEvent } from "@/lib/server-project-email-events"

export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser()
    const query = new URL(request.url).searchParams
    const projectId = query.get("projectId")?.trim()
    if (!projectId) return NextResponse.json({ error: "projectId is required" }, { status: 400 })
    const project = (await listProjects(user.id)).find(({ id }) => id === projectId)
    if (!project) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
    const schedule = isCapstoneProject(project.projectType) ? (await listCapstoneSchedules([projectId])).get(projectId) ?? null : null
    if (query.get("phaseOnly") === "1") {
      return NextResponse.json({ schedule }, { headers: { "Cache-Control": "no-store" } })
    }
    const [entries, autoSummaries] = await Promise.all([
      listWeeklyJournals(projectId),
      listWeeklyJournalAutoSummaries(projectId, schedule),
    ])
    const isSuperAdminViewer = user.id === "tester-admin"
    const visibleEntries = isSuperAdminViewer
      ? entries.map((entry) => ({
          ...entry,
          weeklyObjectives: "",
          workCompleted: "",
          memberContributions: "",
          challenges: "",
          actionsTaken: "",
          nextWeekPlan: "",
          adviserFeedback: "",
        }))
      : entries
    const visibleAutoSummaries = isSuperAdminViewer
      ? autoSummaries.map((summary) => ({
          ...summary,
          weeklyObjectives: "",
          workCompleted: "",
          memberContributions: "",
          challenges: "",
          actionsTaken: "",
          nextWeekPlan: "",
          completedTasks: [],
          revisionTasks: [],
        }))
      : autoSummaries

    return NextResponse.json({
      entries: visibleEntries,
      autoSummaries: visibleAutoSummaries,
      privacyRestricted: isSuperAdminViewer,
      schedule,
    }, {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (error) {
    console.error("Failed to load weekly journals", error)
    return NextResponse.json({ error: "Failed to load weekly journals" }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireAuthenticatedUser()
    const body = await request.json() as Record<string, unknown>
    const projectId = typeof body.projectId === "string" ? body.projectId : ""
    const weekNumber = Number(body.weekNumber)
    const action = typeof body.action === "string" ? body.action : "save"
    if (!projectId || !Number.isInteger(weekNumber) || weekNumber < 1) {
      return NextResponse.json({ error: "Invalid project or week" }, { status: 400 })
    }
    if (!(await canAccessProject(projectId, user.id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    let mutate: (client: PoolClient) => Promise<WeeklyJournalEntry | null>
    if (action === "save") {
      if (user.role !== "student") {
        return NextResponse.json({ error: "Only students can edit journal entries" }, { status: 403 })
      }
      const text = (key: string) => typeof body[key] === "string" ? String(body[key]).slice(0, 5000) : ""
      mutate = (client) => saveWeeklyJournal(projectId, weekNumber, user.id, {
        weeklyObjectives: text("weeklyObjectives"), workCompleted: text("workCompleted"),
        memberContributions: text("memberContributions"), challenges: text("challenges"),
        actionsTaken: text("actionsTaken"), nextWeekPlan: text("nextWeekPlan"),
      }, false, client)
    } else if (action === "feedback") {
      if (!(await canSendJournalFeedback(projectId, user))) {
        return NextResponse.json({ error: "Only the assigned adviser can review this journal" }, { status: 403 })
      }
      const adviserFeedback = String(body.adviserFeedback ?? "").trim().slice(0, 5000)
      if (!adviserFeedback) {
        return NextResponse.json({ error: "Please write adviser feedback first" }, { status: 400 })
      }
      mutate = (client) => reviewWeeklyJournal(projectId, weekNumber, "feedback", adviserFeedback, user.id, client)
    } else if (action === "approve") {
      if (user.id !== "tester-coordinator") {
        return NextResponse.json({ error: "Only the coordinator can approve journals" }, { status: 403 })
      }
      mutate = (client) => reviewWeeklyJournal(projectId, weekNumber, "approve", String(body.adviserFeedback ?? "").slice(0, 5000), user.id, client)
    } else {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 })
    }

    await ensureWeeklyJournalSchema()
    const outcome = await withProjectJournalLock(projectId, async ({ client, project, schedule, now }) => {
      if (capstonePhase(schedule) === "break") return { status: "paused" } as const
      if (isCapstoneProject(project.projectType) && weekNumber > journalCalendar(project.createdAt, schedule, now).count) {
        return { status: "future" } as const
      }
      return { status: "success", entry: await mutate(client) } as const
    })
    if (outcome?.status === "paused") {
      return NextResponse.json({ error: "Weekly Journal is paused while this group is on break." }, { status: 409 })
    }
    if (outcome?.status === "future") {
      return NextResponse.json({ error: "This journal week has not started yet." }, { status: 409 })
    }
    const entry = outcome?.entry
    if (!entry) {
      return NextResponse.json(
        { error: "Journal entry is unavailable or its status no longer allows this action" },
        { status: 409 }
      )
    }
    if (action === "feedback") {
      await notifyProjectEmailEvent({ projectId, actorUserId: user.id, actorName: user.name,
        type: "journal_adviser_feedback",
        weekNumber, eventId: `${entry.id}:${entry.adviserReviewedAt}` })
    }
    return NextResponse.json({ entry })
  } catch (error) {
    console.error("Failed to update weekly journal", error)
    return NextResponse.json({ error: "Failed to update weekly journal" }, { status: 500 })
  }
}
