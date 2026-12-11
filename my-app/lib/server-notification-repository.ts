import { eligibleNotification } from "@/lib/announcement-access-sql"
import { getDb } from "@/lib/server-db"
import { ensureBacklogSchema } from "@backend/repositories/tasks-repository"
import { ensureProjectsSchema } from "@/lib/server-project-repository"
import { emailNotificationTypes, getEmailDeliveryEnvironment, getTaskEmailConfiguration, notificationEmailSchema, processPendingTaskEmails } from "@/lib/server-notification-email"

export type AppNotification = {
  id: string
  type: string
  title: string
  message: string
  actorName: string | null
  projectId: string | null
  href: string
  read: boolean
  createdAt: string
}

let schemaReady: Promise<unknown> | null = null

export async function ensureNotificationSchema() {
  schemaReady ??= ensureProjectsSchema().then(ensureBacklogSchema).then(() => getDb().query(`
    select pg_advisory_xact_lock(178429038);
    create table if not exists notifications (
      id uuid primary key default gen_random_uuid(),
      recipient_user_id text not null references users(microsoft_user_id) on delete cascade,
      actor_user_id text references users(microsoft_user_id) on delete set null,
      project_id uuid references projects(id) on delete cascade,
      backlog_item_id uuid references backlog(id) on delete cascade,
      type text not null,
      title text not null,
      message text not null default '',
      href text not null default '/dashboard',
      dedupe_key text unique,
      is_read boolean not null default false,
      read_at timestamptz,
      created_at timestamptz not null default now()
    );
    alter table notifications add column if not exists dismissed_at timestamptz;
    alter table notifications add column if not exists popup_shown_at timestamptz;
    alter table public.notifications enable row level security;
    revoke all privileges on public.notifications from public, anon, authenticated;
    create index if not exists notifications_recipient_created_idx
      on notifications(recipient_user_id, created_at desc);
    create index if not exists notifications_pending_popup_idx
      on notifications(recipient_user_id, created_at, id)
      where popup_shown_at is null and dismissed_at is null and not is_read;
    create or replace function public.tracksphere_notification_change() returns trigger
    language plpgsql set search_path = pg_catalog as $$
    begin
      perform pg_notify('tracksphere_notifications', coalesce(to_jsonb(new) ->> TG_ARGV[0], to_jsonb(old) ->> TG_ARGV[0]));
      return null;
    end
    $$;
    create or replace trigger tracksphere_notification_change
      after insert or update or delete on public.notifications
      for each row execute function public.tracksphere_notification_change('recipient_user_id');
    ${notificationEmailSchema}
  `)).catch((error) => { schemaReady = null; throw error })
  await schemaReady
}

const ensureSchema = ensureNotificationSchema

export async function createNotification(input: {
  recipientUserId: string | null | undefined
  actorUserId?: string | null
  projectId?: string | null
  backlogItemId?: string | null
  type: string
  title: string
  message: string
  href?: string
  dedupeKey?: string | null
  notifyActor?: boolean
}) {
  if (!input.recipientUserId || (!input.notifyActor && input.recipientUserId === input.actorUserId)) return
  try {
    await ensureSchema()
    const queued = await getDb().query<{ notification_id: string }>(
      `with inserted as (insert into notifications (
         recipient_user_id, actor_user_id, project_id, backlog_item_id,
         type, title, message, href, dedupe_key
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       on conflict (dedupe_key) do nothing returning id)
       insert into notification_email_deliveries(notification_id, delivery_environment)
       select id, $11 from inserted where $10::boolean
       on conflict (notification_id) do nothing returning notification_id`,
      [input.recipientUserId, input.actorUserId ?? null, input.projectId ?? null,
        input.backlogItemId ?? null, input.type, input.title, input.message,
        input.href ?? "/dashboard", input.dedupeKey ?? null, emailNotificationTypes.has(input.type), getEmailDeliveryEnvironment()]
    )
    const configuration = getTaskEmailConfiguration()
    if (queued.rows.length && configuration.enabled && !configuration.missing.length) {
      // Complete this delivery while the request is alive. The durable queue retains failures.
      try { await processPendingTaskEmails(1, queued.rows[0].notification_id) }
      catch { console.error("Task email worker failed; queued deliveries are retained.") }
    } else if (queued.rows.length) {
      console.warn("Notification email queued without delivery", {
        environment: getEmailDeliveryEnvironment(), enabled: configuration.enabled,
        missing: configuration.missing,
      })
    }
  } catch (error) {
    console.error("Failed to create notification", error)
  }
}

export async function notifyProjectAdvisers(input: {
  projectId: string
  actorUserId: string
  backlogItemId: string
  taskTitle: string
  actorName: string
  notificationType?: string
  notificationTitle?: string
  notificationMessage?: string
  dedupeKey?: string
}) {
  try {
    await ensureSchema()
    const recipients = await getDb().query<{ user_id: string }>(
    `select distinct user_id from (
       select g.adviser_user_id as user_id
       from groups g where g.project_id = $1 and g.adviser_user_id is not null
       union
       select u.microsoft_user_id
       from projects p
       join users u on u.name = any(p.project_adviser)
       where p.id = $1 and lower(u.role) in ('faculty', 'adviser')
     ) advisers where user_id is not null`,
    [input.projectId]
  )
    await Promise.all(recipients.rows.map(({ user_id }) => createNotification({
      recipientUserId: user_id,
      actorUserId: input.actorUserId,
      projectId: input.projectId,
      backlogItemId: input.backlogItemId,
      type: input.notificationType ?? "student_work_submitted",
      title: input.notificationTitle ?? "Student task ready for review",
      message: input.notificationMessage ?? `${input.actorName} submitted work for “${input.taskTitle}”.`,
      href: `/dashboard/board?taskId=${encodeURIComponent(input.backlogItemId)}`,
      dedupeKey: input.dedupeKey
        ? `${input.dedupeKey}:${user_id}`
        : `student-work:${input.backlogItemId}:${user_id}`,
    })))
  } catch (error) {
    console.error("Failed to notify project advisers", error)
  }
}

async function createDueNotifications(userId: string) {
  await ensureSchema()
  await getDb().query(
    `insert into notifications (
       recipient_user_id, project_id, backlog_item_id, type, title, message, href, dedupe_key, created_at
     )
     select $1, b.project_id, b.id,
       case when b.due_date::date > (now() at time zone 'Asia/Manila')::date then 'task_due_soon' else 'task_due' end,
       case when b.due_date::date > (now() at time zone 'Asia/Manila')::date then 'Task due tomorrow' else 'Task due date reached' end,
       'Check the deadline for “' || b.title || '”.', '/dashboard/board?taskId=' || b.id::text,
       reminder.key || ':' || $1,
       now()
     from backlog b
     cross join lateral (select
       case when b.due_date::date > (now() at time zone 'Asia/Manila')::date then 'task-due-soon:' else 'task-due:' end
       || b.id::text || ':' || b.due_date::text as key) reminder
     where $1 = any(b.assignee_ids) and b.due_date is not null
       and b.due_date::date <= (now() at time zone 'Asia/Manila')::date + 1
       and b.status <> 'completed' and b.is_archived = false and b.is_deleted = false
       and not exists (select 1 from notifications n where n.recipient_user_id=$1 and n.dedupe_key=reminder.key)
     on conflict (dedupe_key) do nothing`,
    [userId]
  )
}

export async function listNotifications(userId: string, checkDueTasks = true) {
  if (checkDueTasks) await createDueNotifications(userId)
  const result = await getDb().query<{
    id: string; type: string; title: string; message: string; actor_name: string | null
    project_id: string | null; href: string
    is_read: boolean; created_at: string
  }>(
    `select n.id, n.type, n.project_id,
       case when n.type = 'journal_adviser_feedback' and n.project_id is not null
         then n.title || ' — ' || coalesce(
           (select nullif(g.group_name, '') from groups g where g.project_id = n.project_id limit 1),
           (select p.project_name from projects p where p.id = n.project_id limit 1),
           'Unknown group'
         )
         else n.title
       end as title,
       n.message, actor.name as actor_name, n.href,
       n.is_read, n.created_at
     from notifications n
     left join users actor on actor.microsoft_user_id = n.actor_user_id
     where n.recipient_user_id = $1 and n.dismissed_at is null and ${eligibleNotification} and (
       n.type = 'project_failed' or not n.is_read or n.id in (
         select n.id from notifications n where recipient_user_id=$1 and dismissed_at is null and is_read and type <> 'project_failed' and ${eligibleNotification}
         order by created_at desc,id desc limit 50
       )
     )
     order by n.created_at desc, n.id desc`,
    [userId]
  )
  return result.rows.map((row) => ({
    id: row.id, type: row.type, title: row.title, message: row.message,
    actorName: row.actor_name,
    projectId: row.project_id,
    href: row.href, read: row.is_read,
    createdAt: new Date(row.created_at).toISOString(),
  })) satisfies AppNotification[]
}

export async function listPendingNotificationPopups(userId: string) {
  const { rows } = await getDb().query<{ id: string }>(`
    select id from public.notifications n
    where recipient_user_id=$1 and dismissed_at is null and not is_read and popup_shown_at is null
      and ${eligibleNotification}
    order by created_at, id limit 12
  `, [userId])
  return rows.map(({ id }) => id)
}

export async function claimNotificationPopups(userId: string, ids: string[]) {
  await ensureSchema()
  const { rows } = await getDb().query<{ id: string }>(`
    update public.notifications n set popup_shown_at=now()
    where recipient_user_id=$1 and id=any($2::uuid[]) and dismissed_at is null and not is_read
      and popup_shown_at is null and ${eligibleNotification} returning id
  `, [userId, ids])
  return rows.map(({ id }) => id)
}

export async function countUnreadNotifications(userId: string) {
  const { rows } = await getDb().query<{ count: number }>(
    `select count(*)::int as count from notifications n
     where recipient_user_id=$1 and dismissed_at is null and not is_read and ${eligibleNotification}`,
    [userId],
  )
  return rows[0].count
}

export async function markNotificationRead(userId: string, id?: string) {
  await ensureSchema()
  await getDb().query(
    `update notifications n set is_read = true, read_at = now()
     where recipient_user_id = $1 and is_read = false and ${eligibleNotification}
       and ($2::text is null or id::text = $2)`,
    [userId, id ?? null]
  )
}

export async function deleteNotifications(userId: string, ids: string[]) {
  await ensureSchema()
  await getDb().query(
    `update notifications n set dismissed_at = now() where recipient_user_id = $1 and id::text = any($2::text[])
     and dismissed_at is null and ${eligibleNotification}`,
    [userId, ids]
  )
}
