import { getDb } from "@/lib/server-db"

type Coordinator = { id: string; tenantId: string }

export async function getAuthorizedStudentAccess(user: { id: string; email: string }, allowUnlinked = false) {
  const { rows } = await getDb().query<{ status: "authorized" | "disabled" }>(
    `select access_status as status from public.authorized_students
     where email = $1 and access_status <> 'removed'
       and (linked_user_id = $2 or ($3::boolean and linked_user_id is null))`,
    [user.email.trim().toLowerCase(), user.id, allowUnlinked],
  )
  return rows[0]?.status ?? "unavailable"
}

export async function hasAuthorizedStudentAccess(user: { id: string; email: string }, allowUnlinked = false) {
  return (await getAuthorizedStudentAccess(user, allowUnlinked)) === "authorized"
}

export async function activateAuthorizedStudent(user: { id: string; email: string }) {
  const { rowCount } = await getDb().query(
    `update public.authorized_students set linked_user_id = $2, activated_at = coalesce(activated_at, now())
     where email = $1 and access_status = 'authorized' and (linked_user_id is null or linked_user_id = $2)`,
    [user.email.trim().toLowerCase(), user.id],
  )
  return rowCount === 1
}

export async function getAuthorizedStudentAcademicDetails(userId: string) {
  const { rows } = await getDb().query<{ program: string; yearLevel: string }>(
    `select p.label as program, s.year_level as "yearLevel"
     from public.authorized_students s join public.project_configuration_options p on p.id = s.program_option_id
     where s.linked_user_id = $1 and s.access_status = 'authorized'`, [userId],
  )
  return rows[0] ?? null
}

export type AuthorizedStudent = {
  id: string
  email: string
  programId: string
  program: string
  yearLevel: string
  accessStatus: "authorized" | "disabled"
  activatedAt: string | null
}

export async function listAuthorizedStudents(actor: Coordinator, programId: string) {
  const { rows } = await getDb().query<AuthorizedStudent>(
    `select s.id, s.email, p.id as "programId", p.label as program, s.year_level as "yearLevel",
      s.access_status as "accessStatus", s.activated_at::text as "activatedAt"
     from public.authorized_students s
     join public.project_configuration_options p on p.id = s.program_option_id
     join public.program_coordinator_assignments a on a.program_option_id = p.id
     join public.users u on u.microsoft_user_id = a.faculty_user_id
     where a.faculty_user_id = $1 and u.tenant_id = $2 and u.role = 'faculty'
       and s.program_option_id = $3 and s.access_status <> 'removed'
     order by s.email`, [actor.id, actor.tenantId, programId],
  )
  return rows
}

export async function addAuthorizedStudents(actor: Coordinator, programId: string, yearLevel: string, emails: string[]) {
  const { rows } = await getDb().query<{ saved: boolean }>(
    "select public.tracksphere_add_authorized_students($1, $2, $3, $4, $5) as saved",
    [actor.id, actor.tenantId, programId, yearLevel, emails],
  )
  return rows[0]?.saved === true
}

export async function findExistingStudentEmails(actor: Coordinator, programId: string, emails: string[]) {
  const { rows } = await getDb().query<{ email: string }>(`
    select s.email from public.authorized_students s where s.email = any($4::text[])
    and exists (select 1 from public.program_coordinator_assignments a join public.users u
      on u.microsoft_user_id = a.faculty_user_id
      where a.faculty_user_id = $1 and u.tenant_id = $2 and u.role = 'faculty' and a.program_option_id = $3)
  `, [actor.id, actor.tenantId, programId, emails])
  return new Set(rows.map(({ email }) => email))
}

export async function importNewAuthorizedStudents(actor: Coordinator, programId: string, yearLevel: string, emails: string[]) {
  const { rows: [result] } = await getDb().query<{ allowed: boolean; validYear: boolean; added: number }>(`
    with scope as materialized (
      select a.program_option_id from public.program_coordinator_assignments a
      join public.users u on u.microsoft_user_id = a.faculty_user_id
      join public.project_configuration_options p on p.id = a.program_option_id and p.category = 'program'
      where a.faculty_user_id = $1 and u.tenant_id = $2 and u.role = 'faculty' and a.program_option_id = $3
      for share of a
    ), year as materialized (
      select label from public.project_configuration_options where category = 'year_level' and label = $4
      for share
    ), added as (
      insert into public.authorized_students (email, program_option_id, year_level, added_by_user_id)
      select email, scope.program_option_id, year.label, $1
      from scope cross join year cross join unnest($5::text[]) as entry(email)
      returning id
    )
    select exists(select 1 from scope) as allowed, exists(select 1 from year) as "validYear",
      (select count(*)::int from added) as added
  `, [actor.id, actor.tenantId, programId, yearLevel, emails])
  return result
}

export async function setAuthorizedStudentStatus(actor: Coordinator, programId: string, ids: string[], status: AuthorizedStudent["accessStatus"] | "removed") {
  const { rows } = await getDb().query<{ result: "updated" | "forbidden" | "conflict" }>(
    `with scoped as materialized (
       select s.id from public.authorized_students s
       join public.program_coordinator_assignments a on a.program_option_id = s.program_option_id
       where s.program_option_id = $3 and s.id = any($4::uuid[]) and a.faculty_user_id = $1
       order by s.id for update of s
     )
     select case when (select count(*) from scoped) = cardinality($4::uuid[])
       then public.tracksphere_change_authorized_student_access($1, $2, $4, $5)
       else 'forbidden' end as result`,
    [actor.id, actor.tenantId, programId, ids, status],
  )
  return rows[0].result
}
