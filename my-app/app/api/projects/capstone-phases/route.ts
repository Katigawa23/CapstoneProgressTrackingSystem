import { NextResponse } from "next/server"
import { capstonePhase, isCapstoneProject, journalCalendar } from "@/lib/capstone-calendar"
import { readAuthenticatedUser } from "@/lib/server-auth"
import { listCapstoneSchedules, updateCapstonePhase } from "@/lib/server-capstone-phases"
import { listAssignedCoordinatorProgramLabels } from "@/lib/server-coordinator-assignments"
import { listProjects } from "@/lib/server-project-repository"

const noStore = { headers: { "Cache-Control": "private, no-store" } }

async function coordinatorGroups() {
  const user = await readAuthenticatedUser()
  if (user?.role !== "faculty") return null
  const programs = (await listAssignedCoordinatorProgramLabels(user.id)).map((label) => label.toLowerCase())
  if (!programs.length && user.id !== "tester-coordinator") return null
  const groups = (await listProjects(user.id)).filter((group) => isCapstoneProject(group.projectType) &&
    (programs.length ? programs.includes(group.program.toLowerCase()) : group.ownerUserId === user.id))
  return { user, groups }
}

export async function GET() {
  try {
    const context = await coordinatorGroups()
    if (!context) return NextResponse.json({ error: "Only coordinators can manage Capstone phases." }, { status: 403 })
    const schedules = await listCapstoneSchedules(context.groups.map(({ id }) => id))
    const now = Date.now()
    const phases = context.groups.map(({ id, createdAt }) => {
      const schedule = schedules.get(id) ?? null
      return { id, phase: capstonePhase(schedule), week: journalCalendar(createdAt, schedule, now).count, ...schedule }
    })
    return NextResponse.json({ phases }, noStore)
  } catch (error) {
    console.error("Failed to load Capstone phases", error)
    return NextResponse.json({ error: "Could not load Capstone phases." }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin")
    const fetchSite = request.headers.get("sec-fetch-site")
    if (!origin || (fetchSite ? fetchSite !== "same-origin" : origin !== new URL(request.url).origin)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 })
    }
    const context = await coordinatorGroups()
    if (!context) return NextResponse.json({ error: "Only coordinators can manage Capstone phases." }, { status: 403 })
    const { action, ids } = await request.json().catch(() => null) ?? {}
    if ((action !== "end-capstone-1" && action !== "start-capstone-2") ||
        !Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== "string")) {
      return NextResponse.json({ error: "Choose groups and a Capstone phase action." }, { status: 400 })
    }
    const eligible = new Set(context.groups.map(({ id }) => id))
    const updated = []
    const skipped: string[] = []
    for (const id of new Set<string>(ids)) {
      if (!eligible.has(id)) {
        skipped.push(id)
        continue
      }
      try {
        const result = await updateCapstonePhase(id, context.user.id, action)
        if (result?.status === "updated") updated.push({ id, ...result })
        else skipped.push(id)
      } catch (error) {
        console.error("Failed to update Capstone phase", id, error)
        skipped.push(id)
      }
    }
    return NextResponse.json({ updated, skipped }, noStore)
  } catch (error) {
    console.error("Failed to manage Capstone phases", error)
    return NextResponse.json({ error: "Could not change Capstone phases." }, { status: 500 })
  }
}
