export const announcementViewers = `
  select u.microsoft_user_id as user_id, u.tenant_id,
    case when u.role = 'admin' then 'admin'
      when u.role = 'student' then 'student'
      when u.microsoft_user_id = 'tester-coordinator' or coordinator.assigned_at is not null then 'coordinator'
      else 'adviser' end as audience_role,
    case when u.role = 'admin' then '-infinity'::timestamptz
      when u.role = 'student' then coalesce(student.announcement_access_since, student.added_at)
      when u.role in ('faculty', 'adviser') and u.faculty_verification_status = 'approved'
        then greatest(coalesce(u.faculty_reviewed_at, '-infinity'::timestamptz), coordinator.assigned_at)
    end as access_since,
    case when u.role = 'student' then student.added_at
      when u.role in ('faculty', 'adviser') and u.faculty_verification_status = 'approved'
        then u.faculty_reviewed_at end as recorded_approval,
    student.id as student_id
  from users u
  left join public.authorized_students student on student.linked_user_id = u.microsoft_user_id
    and student.access_status = 'authorized' and u.role = 'student'
  left join lateral (
    select min(assigned_at) as assigned_at from program_coordinator_assignments
    where faculty_user_id = u.microsoft_user_id and u.role in ('faculty', 'adviser')
  ) coordinator on true`

export const announcementViewer = `(${announcementViewers} where u.microsoft_user_id = $1) v`

export const announcementVisible = `(
  not a.draft and a.published_at <= now() and a.published_at >= v.access_since
  and (cardinality(a.audience_roles) = 0 or v.audience_role = any(a.audience_roles))
  and (
    (a.group_id is not null and exists (
      select 1 from projects p left join groups g on g.project_id = p.id
      where p.id = a.group_id and not p.is_archived and (
        a.published_at >= (p.announcement_members_since->>v.user_id)::timestamptz
        or a.published_at >= (g.announcement_members_since->>v.user_id)::timestamptz
        or a.published_at >= (p.announcement_members_since->>('authorized-student:' || v.student_id::text))::timestamptz
        or a.published_at >= (g.announcement_members_since->>('authorized-student:' || v.student_id::text))::timestamptz
      )
    ))
    or (a.group_id is null and (
      a.program is null
      or exists (
        select 1 from public.authorized_students s join project_configuration_options o on o.id = s.program_option_id
        where s.id = v.student_id and lower(o.label) = a.program
      )
      or exists (
        select 1 from projects p join groups g on g.project_id = p.id
        where lower(p.program) = a.program and not p.is_archived and g.adviser_user_id = v.user_id
          and a.published_at >= greatest((g.announcement_members_since->>v.user_id)::timestamptz, p.announcement_program_since)
          and g.announcement_members_since ? v.user_id
      )
      or exists (
        select 1 from program_coordinator_assignments ca join project_configuration_options o on o.id = ca.program_option_id
        where ca.faculty_user_id = v.user_id and lower(o.label) = a.program and a.published_at >= ca.assigned_at
      )
    ))
  )
)`

export const notificationAnnouncementMatch = `n.dedupe_key = 'announcement:' || a.id || ':' || v.user_id
  and a.tenant_id = v.tenant_id`

export const eligibleNotification = `exists (
  select 1 from ${announcementViewer}
  where n.created_at >= v.access_since and (
    n.type <> 'announcement' or exists (
      select 1 from public.announcements a where ${notificationAnnouncementMatch} and ${announcementVisible}
    )
  )
)`
