import { isSuperAdminViewer } from "@backend/auth/access-control"
import { getMicrosoftProfilePhotos } from "@backend/repositories/users-repository"
import { ensureCoordinatorAssignmentSchema, isAssignedCoordinator, listAssignedCoordinatorProgramLabels } from "@/lib/server-coordinator-assignments"
import { ensureStudentProfileSchema } from "@/lib/server-student-profile"
import { getDb } from "@/lib/server-db"
import { ensureProjectsSchema } from "@/lib/server-project-repository"
import { ensureNotificationSchema } from "@/lib/server-notification-repository"
import { listProjectConfigurationOptions } from "@/lib/server-project-configuration"
import { announcementAudienceRoles, type Announcement } from "@/lib/announcements"

type Actor = { id: string; name: string; role: string; tenantId: string }
type Publisher = "Super Admin" | "Coordinator"
type AnnouncementInput = {
  title: string; message: string; category: string; roles: string[]; program: string | null; groupId: string | null
  links: string[]; pinned: boolean; draft: boolean
  files: { name: string; type: string; bytes: Buffer }[]; removedFiles: string[]
}

let schemaReady: Promise<unknown> | undefined

function ensureSchema() {
  schemaReady ??= Promise.all([
    ensureCoordinatorAssignmentSchema(), ensureStudentProfileSchema(), ensureProjectsSchema(),
  ]).then(() => getDb().query(`
    select pg_advisory_xact_lock(178429027);
    create table if not exists public.announcements (
      id bigint generated always as identity primary key,
      tenant_id text not null,
      title text not null check (char_length(title) between 1 and 120),
      message text not null check (char_length(message) between 1 and 4000),
      author_id text not null,
      author text not null,
      author_role text not null check (author_role in ('Super Admin', 'Coordinator')),
      published_at timestamptz not null default now()
    );
    alter table public.announcements
      add column if not exists category text not null default 'General Announcement',
      add column if not exists audience_roles text[] not null default '{}',
      add column if not exists program text,
      add column if not exists group_id uuid,
      add column if not exists links text[] not null default '{}',
      add column if not exists pinned boolean not null default false,
      add column if not exists draft boolean not null default false,
      add column if not exists notify boolean not null default false,
      add column if not exists updated_at timestamptz;
    create table if not exists public.announcement_reads (
      announcement_id bigint not null references public.announcements(id) on delete cascade,
      user_id text not null references public.users(microsoft_user_id) on delete cascade,
      primary key (announcement_id, user_id)
    );
    create table if not exists public.announcement_attachments (
      id bigint generated always as identity primary key,
      announcement_id bigint not null references public.announcements(id) on delete cascade,
      name text not null,
      media_type text not null,
      bytes bytea not null
    );
    create index if not exists announcements_tenant_published_idx
      on public.announcements (tenant_id, published_at desc, id desc);
    create index if not exists announcement_attachments_parent_idx
      on public.announcement_attachments (announcement_id);
    alter table public.announcements enable row level security;
    alter table public.announcement_reads enable row level security;
    alter table public.announcement_attachments enable row level security;
    revoke all privileges on public.announcements, public.announcement_reads, public.announcement_attachments from public, anon, authenticated;
    create or replace function public.tracksphere_announcement_change() returns trigger
    language plpgsql set search_path = pg_catalog as $$
    begin
      perform pg_notify('tracksphere_notifications',
        TG_ARGV[1] || coalesce(to_jsonb(new) ->> TG_ARGV[0], to_jsonb(old) ->> TG_ARGV[0]));
      return null;
    end
    $$;
    create or replace trigger tracksphere_announcement_change
      after insert or update or delete on public.announcements
      for each row execute function public.tracksphere_announcement_change('tenant_id', 'tenant:');
    create or replace trigger tracksphere_announcement_read_change
      after insert or delete on public.announcement_reads
      for each row execute function public.tracksphere_announcement_change('user_id', '');
  `)).catch((error) => {
    schemaReady = undefined
    throw error
  })
  return schemaReady
}

export async function getAnnouncementPublisher(actor: Actor): Promise<Publisher | null> {
  if (actor.role === "admin" && isSuperAdminViewer(actor.id)) return "Super Admin"
  if (actor.role === "faculty" && await isAssignedCoordinator(actor.id)) return "Coordinator"
  if (process.env.NODE_ENV === "production" && actor.id.startsWith("tester-")) return null
  if (actor.role === "admin") return "Super Admin"
  if (actor.role === "faculty" && actor.id === "tester-coordinator") return "Coordinator"
  return null
}

// All feed, attachment, read-state and notification queries use the same audience rules.
function visibleTo(viewer: string) {
  return `(
    not a.draft and a.published_at <= now()
    and (cardinality(a.audience_roles) = 0 or ${viewer}.audience_role = any(a.audience_roles))
    and (
      (a.group_id is not null and exists (
        select 1 from projects p left join groups g on g.project_id = p.id
        where p.id = a.group_id and not p.is_archived
          and (${viewer}.user_id = any(p.member_user_ids) or ${viewer}.user_id = any(g.member_user_ids)
            or ${viewer}.user_id = g.adviser_user_id or ${viewer}.user_id = p.owner_user_id)
      ))
      or (a.group_id is null and (
        a.program is null
        or exists (
          select 1 from student_profiles sp left join project_configuration_options o on o.id = sp.program_option_id
          where sp.user_id = ${viewer}.user_id and lower(coalesce(o.label, sp.program)) = a.program
        )
        or exists (
          select 1 from projects p join groups g on g.project_id = p.id
          where lower(p.program) = a.program and not p.is_archived and g.adviser_user_id = ${viewer}.user_id
        )
        or exists (
          select 1 from program_coordinator_assignments ca join project_configuration_options o on o.id = ca.program_option_id
          where ca.faculty_user_id = ${viewer}.user_id and lower(o.label) = a.program
        )
      ))
    )
  )`
}

const notificationViewers = `
  select u.microsoft_user_id as user_id, u.tenant_id, case
    when u.role = 'admin' then 'admin'
    when u.role = 'student' then 'student'
    when u.microsoft_user_id = 'tester-coordinator' or exists (
      select 1 from program_coordinator_assignments ca where ca.faculty_user_id = u.microsoft_user_id
    ) then 'coordinator'
    else 'adviser'
  end as audience_role
  from users u`
const viewerQuery = `(${notificationViewers} where u.microsoft_user_id = $1) v`

export async function listAnnouncements(actor: Actor, publisher: Publisher | null) {
  await ensureSchema()
  const { rows } = await getDb().query<Omit<Announcement, "photo" | "publishedAt" | "updatedAt"> & {
    authorId: string; publishedAt: Date; updatedAt: Date | null
  }>(`
    select a.id::text, a.title, a.message, a.author, a.author_id as "authorId", a.author_role as "authorRole",
      a.category, a.pinned, a.published_at as "publishedAt", a.updated_at as "updatedAt",
      a.audience_roles as "audienceRoles", a.program, a.group_id as "groupId", a.links,
      a.author_id = v.user_id and $2::boolean as "canManage",
      (r.user_id is not null or a.author_id = v.user_id) as read,
      case when a.draft then 'draft' when a.published_at > now() then 'scheduled' else 'published' end as status,
      coalesce((select json_agg(json_build_object('id', f.id::text, 'name', f.name, 'type', f.media_type) order by f.id)
        from public.announcement_attachments f where f.announcement_id = a.id), '[]'::json) as attachments
    from public.announcements a join ${viewerQuery} on a.tenant_id = v.tenant_id
    left join public.announcement_reads r on r.announcement_id = a.id and r.user_id = v.user_id
    where ${visibleTo("v")} or (a.author_id = v.user_id and $2)
    order by a.pinned desc, a.published_at desc, a.id desc
  `, [actor.id, Boolean(publisher)])
  const photos = await getMicrosoftProfilePhotos([...new Set(rows.map(({ authorId }) => authorId))])
  return rows.map(({ authorId, publishedAt, updatedAt, ...announcement }): Announcement => ({
    ...announcement, photo: photos.get(authorId) ?? null,
    publishedAt: publishedAt.toISOString(), updatedAt: updatedAt?.toISOString() ?? null,
  }))
}

export async function getAnnouncementTargets(actor: Actor, publisher: Publisher) {
  if (publisher === "Super Admin") {
    const options = await listProjectConfigurationOptions()
    return { programs: options.filter(({ category }) => category === "program").map(({ label }) => label), groups: [] }
  }
  const programs = await listAssignedCoordinatorProgramLabels(actor.id)
  const { rows: groups } = await getDb().query<{ id: string; title: string }>(`
    select p.id, p.project_name as title from projects p
    join users u on u.microsoft_user_id = p.owner_user_id and u.tenant_id = $3
    where not p.is_archived and (lower(p.program) = any($2::text[])
      or ($1 = 'tester-coordinator' and p.owner_user_id = $1))
    order by p.project_name
  `, [actor.id, programs.map((label) => label.toLowerCase()), actor.tenantId])
  return { programs, groups }
}

export async function saveAnnouncement(actor: Actor, publisher: Publisher, id: string | null, input: AnnouncementInput) {
  const allowedRoles = announcementAudienceRoles(publisher)
  if (input.roles.some((role) => !allowedRoles.some((allowed) => allowed === role))) return false
  const roles = input.roles.length ? input.roles : allowedRoles
  await ensureSchema()
  const targets = await getAnnouncementTargets(actor, publisher)
  const coordinatorProgram = input.program
    ? targets.programs.find((label) => label.toLowerCase() === input.program?.toLowerCase())
    : targets.programs.length === 1 ? targets.programs[0] : undefined
  if (publisher === "Coordinator" && (input.groupId
    ? !targets.groups.some((group) => group.id === input.groupId)
    : !coordinatorProgram)) return false
  if (publisher === "Super Admin" && (input.groupId || (input.program && !targets.programs.includes(input.program)))) return false
  const program = publisher === "Super Admin" ? input.program : input.groupId ? null : coordinatorProgram
  if (!input.draft) await ensureNotificationSchema()
  const db = await getDb().connect()
  try {
    await db.query("begin")
    const values = [actor.tenantId, actor.id, actor.name, publisher, input.title, input.message,
      input.category, roles, program?.toLowerCase() ?? null, input.groupId, input.links,
      input.pinned, input.draft]
    let savedId: string | undefined
    if (id) {
      const updated = await db.query<{ id: string }>(`
        update public.announcements set author=$3, author_role=$4, title=$5, message=$6, category=$7,
          audience_roles=$8, program=$9, group_id=$10, links=$11, pinned=$12, draft=$13, notify=true,
          published_at=case when not draft and published_at <= now() then published_at
            else now() end, updated_at=now()
        where tenant_id=$1 and author_id=$2 and id=$14
          and (draft or published_at > now() or not $13)
        returning id::text
      `, [...values, id])
      savedId = updated.rows[0]?.id
    } else {
      const created = await db.query<{ id: string }>(`
        insert into public.announcements (tenant_id,author_id,author,author_role,title,message,category,
          audience_roles,program,group_id,links,pinned,draft,published_at,notify)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now(),true)
        returning id::text
      `, values)
      savedId = created.rows[0]?.id
    }
    if (!savedId) { await db.query("rollback"); return false }
    await db.query("delete from public.announcement_attachments where announcement_id=$1 and id=any($2::bigint[])", [savedId, input.removedFiles])
    const existing = await db.query<{ count: number }>("select count(*)::int as count from public.announcement_attachments where announcement_id=$1", [savedId])
    if (existing.rows[0].count + input.files.length > 5) throw new Error("ATTACHMENT_LIMIT")
    for (const file of input.files) {
      await db.query("insert into public.announcement_attachments (announcement_id,name,media_type,bytes) values ($1,$2,$3,$4)", [savedId, file.name, file.type, file.bytes])
    }
    if (!input.draft) {
      await db.query(notificationInsert(`(${notificationViewers}) v`, "and a.id=$1"), [savedId])
    }
    await db.query("commit")
    return true
  } catch (error) {
    await db.query("rollback")
    throw error
  } finally { db.release() }
}

export async function manageAnnouncement(actor: Actor, id: string, action: "delete" | "pin" | "unpin") {
  await ensureSchema()
  const query = action === "delete" ? "delete from public.announcements" : "update public.announcements set pinned=$4"
  const { rowCount } = await getDb().query(`${query} where id=$1 and tenant_id=$2 and author_id=$3`,
    action === "delete" ? [id, actor.tenantId, actor.id] : [id, actor.tenantId, actor.id, action === "pin"])
  return Boolean(rowCount)
}

export async function setAnnouncementRead(actor: Actor, id: string, read: boolean) {
  await ensureSchema()
  const eligible = `select a.id, v.user_id from public.announcements a
    join ${viewerQuery} on a.tenant_id=v.tenant_id
    where a.id=$2 and a.author_id<>v.user_id and ${visibleTo("v")}`
  const { rowCount } = await getDb().query(
    `with allowed as (${eligible}), saved as (
      ${read ? `insert into public.announcement_reads select * from allowed on conflict do nothing`
      : `delete from public.announcement_reads r using allowed
          where r.announcement_id=allowed.id and r.user_id=allowed.user_id`}
    )
    update public.notifications n set is_read=$3, read_at=case when $3 then now() end
    from allowed where n.recipient_user_id=allowed.user_id
      and n.dedupe_key='announcement:' || allowed.id || ':' || allowed.user_id
      and n.dismissed_at is null and n.is_read is distinct from $3`,
    [actor.id, id, read],
  )
  return Boolean(rowCount)
}

export async function getAnnouncementNotificationState(userId: string) {
  await ensureSchema()
  const { rows } = await getDb().query<{ unreadAnnouncementIds: string[]; announcementVersion: string }>(`
    select coalesce(array_agg(a.id::text order by a.id) filter (where a.author_id<>v.user_id and r.user_id is null), '{}') as "unreadAnnouncementIds",
      md5(coalesce(string_agg(a.id || ':' || coalesce(a.updated_at, a.published_at) || ':' || a.pinned, ',' order by a.id), '')) as "announcementVersion"
    from public.announcements a join ${viewerQuery} on a.tenant_id=v.tenant_id
    left join public.announcement_reads r on r.announcement_id=a.id and r.user_id=v.user_id
    where ${visibleTo("v")}
  `, [userId])
  return rows[0]
}

export async function getAnnouncementAttachment(actor: Actor, id: string) {
  await ensureSchema()
  const publisher = await getAnnouncementPublisher(actor)
  const { rows } = await getDb().query<{ name: string; type: string; bytes: Buffer }>(`
    select f.name, f.media_type as type, f.bytes
    from public.announcement_attachments f join public.announcements a on a.id=f.announcement_id
    join ${viewerQuery} on a.tenant_id=v.tenant_id
    where f.id=$2 and (${visibleTo("v")} or (a.author_id=v.user_id and $3::boolean))
  `, [actor.id, id, Boolean(publisher)])
  return rows[0] ?? null
}

function notificationInsert(viewers: string, scope = "") {
  return `
    insert into notifications (recipient_user_id, actor_user_id, type, title, message, href, dedupe_key, created_at, is_read, read_at)
    select v.user_id, sender.microsoft_user_id, 'announcement', 'New announcement', 'View the announcement in TrackSphere.',
      '/dashboard/announcements#announcement-' || a.id,
      'announcement:' || a.id || ':' || v.user_id, a.published_at, r.user_id is not null,
      case when r.user_id is not null then now() end
    from public.announcements a join ${viewers} on a.tenant_id=v.tenant_id
    left join public.users sender on sender.microsoft_user_id=a.author_id
    left join public.announcement_reads r on r.announcement_id=a.id and r.user_id=v.user_id
    where a.notify and a.author_id<>v.user_id and ${visibleTo("v")} ${scope}
    on conflict (dedupe_key) do nothing
  `
}

export async function syncAnnouncementNotifications(userId: string) {
  await ensureSchema()
  await getDb().query(notificationInsert(viewerQuery), [userId])
}

