import { getDb } from "@/lib/server-db"
import { ensureCoordinatorAssignmentSchema } from "@/lib/server-coordinator-assignments"
import type { RegisteredMicrosoftUser } from "@backend/repositories/users-repository"

export async function searchCoordinatorStudents(coordinatorId: string, tenantId: string, query: string, program?: string): Promise<RegisteredMicrosoftUser[]> {
  await ensureCoordinatorAssignmentSchema()
  const result = await getDb().query<RegisteredMicrosoftUser>(`
    select distinct u.microsoft_user_id as id, u.name, u.email, u.role,
      u.tenant_id as "tenantId", u.login_at::text as "loginAt"
    from users u join public.authorized_students p on p.linked_user_id=u.microsoft_user_id
    join program_coordinator_assignments a on a.program_option_id=p.program_option_id
    join project_configuration_options o on o.id=a.program_option_id and o.category='program'
    where a.faculty_user_id=$1 and u.tenant_id=$2 and u.role='student'
      and p.access_status='authorized'
      and ($3='' or u.name ilike $4 or u.email ilike $4)
      and ($5::text is null or lower(o.label)=lower($5))
    order by u.name, u.email limit 20`, [coordinatorId, tenantId, query.trim(), `%${query.trim()}%`, program || null])
  return result.rows
}

export async function canAssignStudentsToProgram(coordinatorId: string, tenantId: string, program: string, studentIds: string[]) {
  await ensureCoordinatorAssignmentSchema()
  if (!studentIds.length) return false
  const result = await getDb().query<{ id: string }>(`
    select distinct u.microsoft_user_id as id from users u
    join public.authorized_students p on p.linked_user_id=u.microsoft_user_id
    join project_configuration_options o on o.id=p.program_option_id and o.category='program'
    join program_coordinator_assignments a on a.program_option_id=o.id
    where u.microsoft_user_id=any($4::text[]) and u.tenant_id=$2 and u.role='student'
      and a.faculty_user_id=$1 and lower(o.label)=lower($3)
      and p.access_status='authorized'`,
    [coordinatorId, tenantId, program, studentIds])
  const allowed = new Set(result.rows.map((row) => row.id))
  return studentIds.every((id) => allowed.has(id))
}

export async function listGroupStudentOptions(coordinatorId: string, tenantId: string, programId: string, query: string) {
  const { rows } = await getDb().query(`
    select coalesce(u.microsoft_user_id, 'authorized-student:' || s.id::text) as id,
      s.id as "authorizedStudentId",
      coalesce(nullif(u.name, ''), s.email) as name, s.email, 'student' as role,
      false as "canCreateSprint", s.year_level as "yearLevel",
      case when u.microsoft_user_id is null then 'Authorized' else 'Active' end as "accessLabel",
      u.microsoft_profile_photo as "profilePhoto"
    from public.authorized_students s
    join public.program_coordinator_assignments a on a.program_option_id = s.program_option_id
    join public.users coordinator on coordinator.microsoft_user_id = a.faculty_user_id
    left join public.users u on u.microsoft_user_id = s.linked_user_id and u.tenant_id = $2 and u.role = 'student'
    where a.faculty_user_id = $1 and coordinator.tenant_id = $2 and coordinator.role = 'faculty'
      and s.program_option_id = $3 and s.access_status = 'authorized'
      and (s.linked_user_id is null or u.microsoft_user_id is not null)
      and (strpos(lower(s.email), lower($4)) > 0 or strpos(lower(coalesce(u.name, '')), lower($4)) > 0)
    order by lower(coalesce(nullif(u.name, ''), s.email)), s.id limit 50
  `, [coordinatorId, tenantId, programId, query])
  return rows
}

export async function lockGroupStudentSelections(
  database: Pick<import("pg").PoolClient, "query">,
  coordinatorId: string, tenantId: string, programId: string, label: string, selections: string[],
) {
  const { rows } = await database.query<{ id: string; pendingId: string; name: string }>(`
    select coalesce(u.microsoft_user_id, 'authorized-student:' || s.id::text) as id,
      'authorized-student:' || s.id::text as "pendingId", coalesce(nullif(u.name, ''), s.email) as name
    from public.authorized_students s
    join public.program_coordinator_assignments a on a.program_option_id = s.program_option_id
    join public.project_configuration_options p on p.id = s.program_option_id and p.category = 'program'
    join public.users coordinator on coordinator.microsoft_user_id = a.faculty_user_id
    left join public.users u on u.microsoft_user_id = s.linked_user_id and u.tenant_id = $2 and u.role = 'student'
    where a.faculty_user_id = $1 and coordinator.tenant_id = $2 and coordinator.role = 'faculty'
      and s.program_option_id = $3 and lower(p.label) = lower($4) and s.access_status = 'authorized'
      and (s.linked_user_id is null or u.microsoft_user_id is not null)
      and (u.microsoft_user_id = any($5::text[]) or ('authorized-student:' || s.id::text) = any($5::text[]))
    order by s.id for update of s for share of a
  `, [coordinatorId, tenantId, programId, label, selections])
  const bySelection = new Map(rows.flatMap((row) => [[row.id, row] as const, [row.pendingId, row] as const]))
  const requested = selections.map((id) => bySelection.get(id))
  if (!requested.length || requested.some((row) => !row)) return null
  return new Map(selections.map((id) => [id, bySelection.get(id)!]))
}
