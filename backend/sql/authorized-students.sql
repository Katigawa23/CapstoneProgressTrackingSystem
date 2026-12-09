-- Run before deploying the authorized-student application.
begin;

create table if not exists public.authorized_students (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(btrim(email)) and length(email) between 3 and 254),
  program_option_id uuid not null references public.project_configuration_options(id) on delete restrict,
  year_level text not null check (length(btrim(year_level)) between 1 and 100),
  access_status text not null default 'authorized' check (access_status in ('authorized', 'disabled', 'removed')),
  linked_user_id text unique references public.users(microsoft_user_id) on delete set null,
  added_by_user_id text references public.users(microsoft_user_id) on delete set null,
  added_at timestamptz not null default now(),
  activated_at timestamptz
);
create index if not exists authorized_students_program_idx on public.authorized_students(program_option_id);
alter table public.authorized_students enable row level security;
revoke all on public.authorized_students from public, anon, authenticated, service_role;

-- Coordinator writes use the current program assignment, including after a coordinator handoff.
create or replace function public.tracksphere_add_authorized_students(
  actor text, tenant text, program_id uuid, student_year text, emails text[]
) returns boolean language plpgsql set search_path = pg_catalog, public as $$
declare affected integer;
begin
  perform 1 from public.program_coordinator_assignments a
    join public.users u on u.microsoft_user_id = a.faculty_user_id
    join public.project_configuration_options p on p.id = a.program_option_id and p.category = 'program'
    where a.program_option_id = program_id and a.faculty_user_id = actor
      and u.role = 'faculty' and u.tenant_id = tenant
    for share of a;
  if not found then return false; end if;
  if not exists (select 1 from public.project_configuration_options
      where category = 'year_level' and label = student_year)
    or coalesce(cardinality(emails), 0) not between 1 and 250
    or exists (select 1 from unnest(emails) as entry(email) where email is null or
      email !~ '^[a-z0-9._%+-]+@alabang\.sti\.edu\.ph$')
  then raise exception 'Invalid authorized student list' using errcode = '22023'; end if;

  insert into public.authorized_students (email, program_option_id, year_level, added_by_user_id)
    select lower(btrim(email)), program_id, student_year, actor from unnest(emails) as entry(email)
    on conflict (email) do update set
      program_option_id = excluded.program_option_id,
      year_level = excluded.year_level,
      added_by_user_id = excluded.added_by_user_id,
      added_at = now(),
      access_status = 'authorized'
    where authorized_students.access_status = 'removed';
  get diagnostics affected = row_count;
  if affected <> cardinality(emails) then
    raise exception 'Student email is already registered' using errcode = '23505';
  end if;
  return true;
end;
$$;

create or replace function public.tracksphere_set_authorized_student_status(
  actor text, tenant text, student_id uuid, new_status text
) returns boolean language plpgsql set search_path = pg_catalog, public as $$
begin
  perform 1 from public.authorized_students s
    join public.program_coordinator_assignments a on a.program_option_id = s.program_option_id
    join public.users u on u.microsoft_user_id = a.faculty_user_id
    where s.id = student_id and a.faculty_user_id = actor and u.role = 'faculty' and u.tenant_id = tenant
    for share of a;
  if not found then return false; end if;

  update public.authorized_students set access_status = new_status
    where id = student_id and access_status <> 'removed';
  return found;
end;
$$;

revoke all on function public.tracksphere_add_authorized_students(text, text, uuid, text, text[]) from public, anon, authenticated, service_role;
revoke all on function public.tracksphere_set_authorized_student_status(text, text, uuid, text) from public, anon, authenticated, service_role;

do $$
begin
  if to_regclass('public.student_profiles') is not null then
    insert into public.authorized_students (
      email, program_option_id, year_level, linked_user_id, added_by_user_id, added_at, activated_at
    )
    select lower(btrim(u.email)), o.id, p.year_level, u.microsoft_user_id,
      reviewer.microsoft_user_id, p.created_at, coalesce(p.reviewed_at, p.updated_at)
    from public.student_profiles p
    join public.users u on u.microsoft_user_id = p.user_id and u.role = 'student'
    join public.project_configuration_options o on o.category = 'program'
      and (o.id = p.program_option_id or (p.program_option_id is null and lower(btrim(o.label)) = lower(btrim(p.program))))
    left join public.users reviewer on reviewer.microsoft_user_id = p.reviewed_by_user_id
    where p.verification_status = 'approved'
    on conflict (email) do nothing;

    if exists (
      select 1 from public.student_profiles p
      where p.verification_status = 'approved' and not exists (
        select 1 from public.authorized_students s where s.linked_user_id = p.user_id
      )
    ) then raise exception 'An approved student could not be migrated. Resolve unmapped programs or conflicting emails before cutover.'; end if;
  end if;
end;
$$;

commit;
