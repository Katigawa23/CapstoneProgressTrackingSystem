import { ensureBacklogSchema } from "@backend/repositories/tasks-repository"
import type { PoolClient } from "pg"
import { journalCalendar, type CapstoneSchedule } from "@/lib/capstone-calendar"
import { getDb } from "@/lib/server-db"
import { listResearchProgressEvents } from "@/lib/server-research-progress"

export type WeeklyJournalStatus = "draft" | "submitted" | "approved"

export type WeeklyJournalEntry = {
  id: string
  projectId: string
  weekNumber: number
  weeklyObjectives: string
  workCompleted: string
  memberContributions: string
  challenges: string
  actionsTaken: string
  nextWeekPlan: string
  adviserFeedback: string
  adviserReviewedAt: string | null
  status: WeeklyJournalStatus
  submittedAt: string | null
  approvedAt: string | null
  updatedAt: string
}

export type WeeklyJournalAutoSummary = {
  weekNumber: number
  weeklyObjectives: string
  workCompleted: string
  memberContributions: string
  challenges: string
  actionsTaken: string
  nextWeekPlan: string
  tasksCreated: number
  tasksCompleted: number
  revisions: number
  delayed: number
}

type JournalInput = Omit<
  WeeklyJournalEntry,
  "id" | "projectId" | "weekNumber" | "status" | "submittedAt" | "approvedAt" | "updatedAt" | "adviserFeedback" | "adviserReviewedAt"
>

let schemaReady: Promise<unknown> | null = null

export async function ensureWeeklyJournalSchema() {
  schemaReady ??= getDb().query(`
    create table if not exists weekly_journals (
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references projects(id) on delete cascade,
      week_number integer not null check (week_number > 0),
      weekly_objectives text not null default '',
      work_completed text not null default '',
      member_contributions text not null default '',
      challenges text not null default '',
      actions_taken text not null default '',
      next_week_plan text not null default '',
      student_reflection text not null default '',
      adviser_feedback text not null default '',
      adviser_reviewed_by_user_id text references users(microsoft_user_id) on delete set null,
      adviser_reviewed_at timestamptz,
      status text not null default 'draft' check (status in ('draft', 'submitted', 'revision', 'approved')),
      created_by_user_id text references users(microsoft_user_id) on delete set null,
      submitted_at timestamptz,
      approved_by_user_id text references users(microsoft_user_id) on delete set null,
      approved_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (project_id, week_number)
    );
    create index if not exists weekly_journals_project_idx
      on weekly_journals(project_id, week_number);
    alter table weekly_journals
      add column if not exists adviser_reviewed_by_user_id text references users(microsoft_user_id) on delete set null;
    alter table weekly_journals
      add column if not exists adviser_reviewed_at timestamptz;
    update weekly_journals set status = 'submitted' where status = 'revision';

    create table if not exists task_activity_events (
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references projects(id) on delete cascade,
      backlog_item_id uuid not null references backlog(id) on delete cascade,
      event_type text not null,
      old_value text,
      new_value text,
      occurred_at timestamptz not null default now()
    );
    create index if not exists task_activity_events_project_time_idx
      on task_activity_events(project_id, occurred_at desc);

    create or replace function record_backlog_activity_event()
    returns trigger language plpgsql as $$
    begin
      if tg_op = 'INSERT' then
        insert into task_activity_events(project_id, backlog_item_id, event_type, new_value)
        values (new.project_id, new.id, 'created', new.title);
      else
        if old.status is distinct from new.status then
          insert into task_activity_events(project_id, backlog_item_id, event_type, old_value, new_value)
          values (new.project_id, new.id, 'status', old.status, new.status);
        end if;
        if old.assignee_id is distinct from new.assignee_id then
          insert into task_activity_events(project_id, backlog_item_id, event_type, old_value, new_value)
          values (new.project_id, new.id, 'assignee', old.assignee_id, new.assignee_id);
        end if;
        if old.priority is distinct from new.priority then
          insert into task_activity_events(project_id, backlog_item_id, event_type, old_value, new_value)
          values (new.project_id, new.id, 'priority', old.priority, new.priority);
        end if;
      end if;
      return new;
    end $$;
    do $$ begin
      if not exists (
        select 1 from pg_trigger where tgname = 'backlog_activity_event_trigger'
      ) then
        create trigger backlog_activity_event_trigger
          after insert or update of status, assignee_id, priority on backlog
          for each row execute function record_backlog_activity_event();
      end if;
    end $$;
  `)
  return schemaReady
}

function mapEntry(row: Record<string, unknown>): WeeklyJournalEntry {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    weekNumber: Number(row.week_number),
    weeklyObjectives: String(row.weekly_objectives ?? ""),
    workCompleted: String(row.work_completed ?? ""),
    memberContributions: String(row.member_contributions ?? ""),
    challenges: String(row.challenges ?? ""),
    actionsTaken: String(row.actions_taken ?? ""),
    nextWeekPlan: String(row.next_week_plan ?? ""),
    adviserFeedback: String(row.adviser_feedback ?? ""),
    adviserReviewedAt: row.adviser_reviewed_at ? new Date(String(row.adviser_reviewed_at)).toISOString() : null,
    status: row.status as WeeklyJournalStatus,
    submittedAt: row.submitted_at ? new Date(String(row.submitted_at)).toISOString() : null,
    approvedAt: row.approved_at ? new Date(String(row.approved_at)).toISOString() : null,
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  }
}

export async function listWeeklyJournals(projectId: string) {
  await ensureWeeklyJournalSchema()
  const result = await getDb().query(
    `select * from weekly_journals where project_id = $1 order by week_number`,
    [projectId]
  )
  return result.rows.map(mapEntry)
}

export async function listWeeklyJournalAutoSummaries(projectId: string, schedule: CapstoneSchedule | null = null) {
  const projectResult = await getDb().query<{ created_at: string }>(
    `select created_at from projects where id = $1`, [projectId]
  )
  if (!projectResult.rows[0]) return []

  const today = Date.now()
  const calendar = journalCalendar(projectResult.rows[0].created_at, schedule, today)
  const weekOf = (value: string | null) => value ? calendar.weekAt(new Date(value).getTime()) : 1
  await ensureBacklogSchema()
  await ensureWeeklyJournalSchema()
  const [tasksResult, commentsResult, attachmentsResult, linksResult, eventsResult, researchEvents] = await Promise.all([
    getDb().query(`select b.*, coalesce(assigned.names, 'Unassigned') as assignee_name, assigned.members as assignee_names
      from backlog b left join lateral (
        select string_agg(u.name, ', ' order by u.name) as names, array_agg(u.name order by u.name) as members
        from task_assignees a join users u on u.microsoft_user_id=a.user_id where a.task_id=b.id
      ) assigned on true
      where b.project_id = $1 and b.is_deleted = false`, [projectId]),
    getDb().query(`select c.created_at, c.author, c.body, b.title
      from comments c join backlog b on b.id = c.backlog_item_id
      where b.project_id = $1`, [projectId]),
    getDb().query(`select a.uploaded_at, a.file_name, coalesce(u.name, a.uploaded_by_user_id, 'A member') as actor, b.title
      from attachments a join backlog b on b.id = a.backlog_item_id
      left join users u on u.microsoft_user_id = a.uploaded_by_user_id
      where b.project_id = $1 and a.is_archived = false and a.is_deleted = false`, [projectId]),
    getDb().query(`select w.uploaded_at, coalesce(nullif(w.label, ''), w.url) as label,
      coalesce(u.name, w.uploaded_by_user_id, 'A member') as actor, b.title
      from weblinks w join backlog b on b.id = w.backlog_item_id
      left join users u on u.microsoft_user_id = w.uploaded_by_user_id
      where b.project_id = $1 and w.is_archived = false and w.is_deleted = false`, [projectId]),
    getDb().query(`select e.event_type, e.old_value, e.new_value, e.occurred_at,
      b.id as task_id, b.title, b.parent_id, coalesce(assigned.names, 'Unassigned') as assignee_name, assigned.members as assignee_names
      from task_activity_events e join backlog b on b.id = e.backlog_item_id
      left join lateral (
        select string_agg(u.name, ', ' order by u.name) as names, array_agg(u.name order by u.name) as members
        from task_assignees a join users u on u.microsoft_user_id=a.user_id where a.task_id=b.id
      ) assigned on true
      where e.project_id = $1 and e.event_type <> 'assignee'
      union all
      select 'assignment_' || change.action, coalesce(actor.name, change.actor_id),
        coalesce(member.name, change.user_id), change.occurred_at, b.id, b.title, b.parent_id, null, null
      from task_assignment_activity change join backlog b on b.id=change.task_id
      left join users actor on actor.microsoft_user_id=change.actor_id
      left join users member on member.microsoft_user_id=change.user_id
      where b.project_id=$1 order by occurred_at`, [projectId]),
    listResearchProgressEvents(projectId),
  ])
  type SummaryTextKey = "weeklyObjectives" | "workCompleted" | "memberContributions" |
    "challenges" | "actionsTaken" | "nextWeekPlan" | "completedTasks"
  const summaries = new Map<number, Record<SummaryTextKey, string[]> & {
    revisionTasks: Map<string, { title: string; when?: string }>
    researchUpdates: Map<string, { title: string; target: number; completed: number; difference: number }>
  }>()
  const getWeek = (week: number) => {
    if (!summaries.has(week)) summaries.set(week, {
      weeklyObjectives: [], workCompleted: [], memberContributions: [], challenges: [],
      actionsTaken: [], nextWeekPlan: [], completedTasks: [], revisionTasks: new Map(), researchUpdates: new Map(),
    })
    return summaries.get(week)!
  }
  const currentWeek = calendar.weekAt(today)
  const formatEventDate = (value: string) => new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    timeZone: "Asia/Manila",
  }).format(new Date(value))

  const statusEvents = eventsResult.rows.filter((event) => event.event_type === "status")
  const tasksWithStatusEvents = new Set(statusEvents.map((event) => event.task_id))
  const tasksWithAssignmentEvents = new Set(eventsResult.rows.filter((event) => event.event_type === "assignment_added").map((event) => event.task_id))
  const tasksWithCompletionEvents = new Set(statusEvents.filter((event) => event.new_value === "completed").map((event) => event.task_id))
  for (const row of tasksResult.rows) {
    const createdWeek = weekOf(row.created_at)
    const dueWeek = weekOf(row.due_date ?? row.created_at)
    if (createdWeek !== null) {
      if (row.status !== "completed") {
        getWeek(createdWeek).weeklyObjectives.push(`${row.title} — ${row.priority} priority, due ${row.due_date ? formatEventDate(row.due_date) : "not set"}`)
      }
      getWeek(createdWeek).actionsTaken.push(`Task created: ${row.title} — ${formatEventDate(row.created_at)}`)
      if (!tasksWithAssignmentEvents.has(row.id)) {
        for (const name of row.assignee_names ?? (row.assignee_id ? [row.assignee_name] : [])) {
          getWeek(createdWeek).memberContributions.push(`${name}: assigned to ${row.title}`)
        }
      }
    }
    if (dueWeek !== null && row.status === "completed" && !tasksWithCompletionEvents.has(row.id)) {
      getWeek(dueWeek).workCompleted.push(`${row.title} — ${row.assignee_name}`)
      if (!row.parent_id) getWeek(dueWeek).completedTasks.push(row.title)
    }
    if (currentWeek !== null && row.status === "revision" && !tasksWithStatusEvents.has(row.id)) {
      getWeek(currentWeek).challenges.push(`Revision required: ${row.title}`)
      getWeek(currentWeek).revisionTasks.set(row.id, { title: row.title })
      for (const name of row.assignee_names ?? (row.assignee_id ? [row.assignee_name] : [])) getWeek(currentWeek).memberContributions.push(`${name}: working on revision for ${row.title}`)
    }
    if (currentWeek !== null && row.due_date && new Date(row.due_date).getTime() < today && row.status !== "completed") {
      getWeek(currentWeek).challenges.push(`Delayed task: ${row.title}`)
    }
    if (currentWeek !== null && dueWeek === currentWeek + 1 && row.status !== "completed") getWeek(currentWeek).nextWeekPlan.push(row.title)
  }
  for (const row of eventsResult.rows) {
    const week = weekOf(row.occurred_at)
    if (week === null) continue
    const when = formatEventDate(row.occurred_at)
    if (row.event_type === "status" && row.new_value === "completed") {
      getWeek(week).workCompleted.push(`${row.title} — completed ${when} · Assignees: ${row.assignee_name}`)
      if (!row.parent_id) getWeek(week).completedTasks.push(`${row.title} (${when})`)
    } else if (row.event_type === "status" && row.new_value === "revision") {
      getWeek(week).challenges.push(`Revision required: ${row.title} — ${when}`)
      getWeek(week).revisionTasks.set(row.task_id, { title: row.title, when })
      for (const name of row.assignee_names ?? (row.assignee_name ? [row.assignee_name] : [])) getWeek(week).memberContributions.push(`${name}: assigned to revise ${row.title}`)
    } else if (row.event_type === "assignee") {
      getWeek(week).actionsTaken.push(`${row.title} was reassigned to ${row.assignee_name} — ${when}`)
    } else if (row.event_type === "assignment_added") {
      getWeek(week).memberContributions.push(`${row.new_value}: assigned to ${row.title}`)
      if (row.old_value) getWeek(week).actionsTaken.push(`${row.old_value} assigned ${row.new_value} to ${row.title} — ${when}`)
    } else if (row.event_type === "assignment_removed") {
      getWeek(week).actionsTaken.push(`${row.old_value ?? "A member"} removed ${row.new_value} from ${row.title} — ${when}`)
    } else if (row.event_type === "priority") {
      getWeek(week).actionsTaken.push(`${row.title} priority changed to ${row.new_value} — ${when}`)
    }
  }
  for (const row of commentsResult.rows) {
    const week = weekOf(row.created_at)
    if (week === null) continue
    getWeek(week).actionsTaken.push(`${row.author} commented on ${row.title}: ${String(row.body).slice(0, 160)}`)
  }
  for (const row of attachmentsResult.rows) {
    const week = weekOf(row.uploaded_at)
    if (week === null) continue
    getWeek(week).actionsTaken.push(`${row.actor} uploaded ${row.file_name} to ${row.title}`)
    getWeek(week).memberContributions.push(`${row.actor}: submitted evidence for ${row.title}`)
  }
  for (const row of linksResult.rows) {
    const week = weekOf(row.uploaded_at)
    if (week === null) continue
    getWeek(week).actionsTaken.push(`${row.actor} added ${row.label} to ${row.title}`)
  }
  for (const row of researchEvents) {
    const week = weekOf(row.recorded_at)
    if (week === null) continue
    const updates = getWeek(week).researchUpdates
    const previous = updates.get(row.task_id)
    if (row.difference || previous) {
      updates.set(row.task_id, {
        title: row.title, target: row.target, completed: row.completed,
        difference: (previous?.difference ?? 0) + row.difference,
      })
    }
  }
  const uniqueLines = (lines: string[]) => [...new Set(lines)].map((line) => `• ${line}`).join("\n")
  return [...summaries.entries()].map(([weekNumber, values]) => ({
    weekNumber,
    weeklyObjectives: uniqueLines(values.weeklyObjectives),
    workCompleted: uniqueLines([
      ...values.workCompleted,
      ...Array.from(values.researchUpdates.values(), ({ title, target, completed, difference }) =>
        `${title} — ${difference < 0 ? `count corrected by ${difference}` : `${difference} added`} this week · ${completed}/${target} total`
      ),
    ]),
    memberContributions: uniqueLines(values.memberContributions),
    challenges: uniqueLines(values.challenges),
    actionsTaken: uniqueLines(values.actionsTaken),
    nextWeekPlan: uniqueLines(values.nextWeekPlan),
    completedTasks: [...new Set(values.completedTasks)],
    revisionTasks: [...values.revisionTasks].map(([taskId, revision]) => ({
      ...revision,
      subtasks: tasksResult.rows
        .filter((row) => row.parent_id === taskId && !row.is_archived)
        .sort((a, b) => a.sequence_number - b.sequence_number)
        .map((row) => String(row.title)),
    })),
    tasksCreated: tasksResult.rows.filter((row) => weekOf(row.created_at) === weekNumber).length,
    tasksCompleted: values.workCompleted.length,
    revisions: values.challenges.filter((line) => line.startsWith("Revision required:")).length,
    delayed: values.challenges.filter((line) => line.startsWith("Delayed task:")).length,
  }))
}

export async function saveWeeklyJournal(
  projectId: string,
  weekNumber: number,
  userId: string,
  input: JournalInput,
  submit: boolean,
  db: Pick<PoolClient, "query"> = getDb()
) {
  await ensureWeeklyJournalSchema()
  const status = submit ? "submitted" : "draft"
  const result = await db.query(
    `insert into weekly_journals (
       project_id, week_number, weekly_objectives, work_completed, member_contributions,
       challenges, actions_taken, next_week_plan, status,
       created_by_user_id, submitted_at, updated_at
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,case when $9 = 'submitted' then now() else null end,now())
     on conflict (project_id, week_number) do update set
       weekly_objectives = excluded.weekly_objectives,
       work_completed = excluded.work_completed,
       member_contributions = excluded.member_contributions,
       challenges = excluded.challenges,
       actions_taken = excluded.actions_taken,
       next_week_plan = excluded.next_week_plan,
       status = excluded.status,
       submitted_at = case when excluded.status = 'submitted' then now() else weekly_journals.submitted_at end,
       adviser_reviewed_by_user_id = null,
       adviser_reviewed_at = null,
       approved_at = null, approved_by_user_id = null, updated_at = now()
     where weekly_journals.status = 'draft'
     returning *`,
    [projectId, weekNumber, input.weeklyObjectives, input.workCompleted,
      input.memberContributions, input.challenges, input.actionsTaken,
      input.nextWeekPlan, status, userId]
  )
  return result.rows[0] ? mapEntry(result.rows[0]) : null
}

export async function reviewWeeklyJournal(
  projectId: string,
  weekNumber: number,
  action: "feedback" | "approve",
  feedback: string,
  userId: string,
  db: Pick<PoolClient, "query"> = getDb()
) {
  await ensureWeeklyJournalSchema()
  const status = action === "approve" ? "approved" : null
  const isAdviserReview = action !== "approve"
  if (isAdviserReview) {
    await db.query(
      `insert into weekly_journals (project_id, week_number, status, created_by_user_id, submitted_at)
       values ($1, $2, 'submitted', $3, now())
       on conflict (project_id, week_number) do update set
         status = 'submitted',
         submitted_at = coalesce(weekly_journals.submitted_at, now()),
         updated_at = now()
       where weekly_journals.status = 'draft'`,
      [projectId, weekNumber, userId]
    )
  }
  const result = await db.query(
    `update weekly_journals set
       adviser_feedback = case when $6 then $3 else adviser_feedback end,
       status = coalesce($4, status),
       adviser_reviewed_by_user_id = case when $6 then $5 else adviser_reviewed_by_user_id end,
       adviser_reviewed_at = case when $6 then now() else adviser_reviewed_at end,
       approved_by_user_id = case when $4 = 'approved' then $5 else approved_by_user_id end,
       approved_at = case when $4 = 'approved' then now() else approved_at end,
       updated_at = now()
     where project_id = $1 and week_number = $2
       and (
         ($4 = 'approved' and status = 'submitted' and adviser_reviewed_at is not null) or
         ($4 is null and status = 'submitted' and adviser_reviewed_at is null)
       )
     returning *`,
    [projectId, weekNumber, feedback, status, userId, isAdviserReview]
  )
  return result.rows[0] ? mapEntry(result.rows[0]) : null
}
