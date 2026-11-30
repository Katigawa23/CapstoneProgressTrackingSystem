import type { PoolClient } from "pg"
import { capstonePhase, isCapstoneProject, journalCalendar, type CapstoneAction, type CapstoneSchedule } from "@/lib/capstone-calendar"
import { getDb } from "@/lib/server-db"

let phaseSchema: Promise<unknown> | undefined

function ensurePhaseSchema() {
  phaseSchema ??= getDb().query(`
    select pg_advisory_xact_lock(817293007);
    create table if not exists capstone_project_phases (
      project_id uuid primary key references projects(id) on delete cascade,
      ended_at timestamptz not null,
      ended_by text not null,
      resumed_at timestamptz,
      resumed_by text,
      check (resumed_at is null or resumed_at >= ended_at)
    );
    alter table capstone_project_phases enable row level security;
  `).catch((error) => {
    phaseSchema = undefined
    throw error
  })
  return phaseSchema
}

type PhaseRow = { project_id: string; ended_at: Date; resumed_at: Date | null }

export async function listCapstoneSchedules(projectIds: string[], db = getDb() as Pick<PoolClient, "query">) {
  if (!projectIds.length) return new Map<string, CapstoneSchedule>()
  await ensurePhaseSchema()
  const { rows } = await db.query<PhaseRow>(
    "select project_id, ended_at, resumed_at from capstone_project_phases where project_id = any($1::uuid[])",
    [projectIds],
  )
  return new Map(rows.map((row) => [row.project_id, {
    endedAt: row.ended_at.toISOString(), resumedAt: row.resumed_at?.toISOString() ?? null,
  }]))
}

export async function withProjectJournalLock<T>(projectId: string, work: (context: {
  client: PoolClient; project: { createdAt: string; projectType: string; program: string; ownerUserId: string }
  schedule: CapstoneSchedule | null; now: number
}) => Promise<T>) {
  await ensurePhaseSchema()
  const client = await getDb().connect()
  try {
    await client.query("begin")
    const { rows: [row] } = await client.query<{
      created_at: Date; project_type: string; program: string; owner_user_id: string
    }>("select created_at, project_type, program, owner_user_id from projects where id=$1 and not is_archived for update", [projectId])
    const result = row ? await work({
      client,
      project: { createdAt: row.created_at.toISOString(), projectType: row.project_type, program: row.program, ownerUserId: row.owner_user_id },
      schedule: isCapstoneProject(row.project_type) ? (await listCapstoneSchedules([projectId], client)).get(projectId) ?? null : null,
      now: (await client.query<{ now: Date }>("select clock_timestamp() as now")).rows[0].now.getTime(),
    }) : null
    await client.query("commit")
    return result
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}

export function updateCapstonePhase(projectId: string, userId: string, action: CapstoneAction) {
  return withProjectJournalLock(projectId, async ({ client, project, schedule, now }) => {
    if (!isCapstoneProject(project.projectType)) return null
    const { rows: [access] } = await client.query<{ assigned: boolean; hasAssignment: boolean }>(`
      select exists (
        select 1 from program_coordinator_assignments a join project_configuration_options o on o.id=a.program_option_id
        where a.faculty_user_id=$1 and o.category='program' and lower(o.label)=lower($2)
      ) as assigned,
      exists (select 1 from program_coordinator_assignments where faculty_user_id=$1) as "hasAssignment"
    `, [userId, project.program])
    if (!access.assigned && !(userId === "tester-coordinator" && !access.hasAssignment && project.ownerUserId === userId)) return null

    const phase = capstonePhase(schedule)
    if (phase !== (action === "end-capstone-1" ? "capstone1" : "break")) return { status: "stale" as const }

    const timestamp = new Date(now).toISOString()
    if (action === "end-capstone-1") {
      await client.query(
        "insert into capstone_project_phases (project_id, ended_at, ended_by) values ($1,$2,$3)",
        [projectId, timestamp, userId],
      )
    } else {
      await client.query(
        "update capstone_project_phases set resumed_at=$2, resumed_by=$3 where project_id=$1",
        [projectId, timestamp, userId],
      )
    }
    const updated = action === "end-capstone-1" ? { endedAt: timestamp, resumedAt: null }
      : { endedAt: schedule!.endedAt, resumedAt: timestamp }
    return {
      status: "updated" as const,
      phase: capstonePhase(updated),
      week: journalCalendar(project.createdAt, updated, now).count,
      ...updated,
    }
  })
}
