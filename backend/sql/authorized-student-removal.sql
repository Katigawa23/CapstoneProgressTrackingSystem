-- A removed row preserves migration history and can be re-added through Student Management.
begin;
alter table public.authorized_students drop constraint if exists authorized_students_access_status_check;
alter table public.authorized_students add constraint authorized_students_access_status_check
  check (access_status in ('authorized', 'disabled', 'removed'));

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

commit;
