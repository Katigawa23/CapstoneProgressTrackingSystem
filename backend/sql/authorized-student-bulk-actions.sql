begin;

create table if not exists public.authorized_student_activity (
  operation_id uuid not null,
  student_id uuid not null references public.authorized_students(id) on delete restrict,
  actor_user_id text not null,
  program_option_id uuid not null,
  previous_status text not null,
  new_status text not null,
  occurred_at timestamptz not null default now(),
  primary key (operation_id, student_id)
);
alter table public.authorized_student_activity enable row level security;
revoke all on public.authorized_student_activity from public, anon, authenticated, service_role;

create or replace function public.tracksphere_change_authorized_student_access(
  actor text, tenant text, student_ids uuid[], new_status text
) returns text language plpgsql set search_path = pg_catalog, public as $$
declare
  account_count integer;
  eligible_count integer;
  operation uuid := gen_random_uuid();
begin
  if coalesce(cardinality(student_ids), 0) = 0
    or new_status is null or new_status not in ('authorized', 'disabled', 'removed') then
    return 'conflict';
  end if;

  -- Lock both the targeted rows and the coordinator assignments before checking eligibility.
  with scoped as materialized (
    select s.id, s.access_status
    from public.authorized_students s
    join public.program_coordinator_assignments a on a.program_option_id = s.program_option_id
    join public.users u on u.microsoft_user_id = a.faculty_user_id
    where s.id = any(student_ids) and a.faculty_user_id = actor
      and u.role = 'faculty' and u.tenant_id = tenant
    order by s.id
    for update of s for share of a
  )
  select count(*), count(*) filter (where access_status <> 'removed' and access_status <> new_status)
    into account_count, eligible_count from scoped;

  if account_count <> cardinality(student_ids) then return 'forbidden'; end if;
  if eligible_count <> account_count then return 'conflict'; end if;

  insert into public.authorized_student_activity (
    operation_id, student_id, actor_user_id, program_option_id, previous_status, new_status
  )
  select operation, s.id, actor, s.program_option_id, s.access_status, new_status
    from public.authorized_students s where s.id = any(student_ids);

  update public.authorized_students set access_status = new_status where id = any(student_ids);
  return 'updated';
end;
$$;

revoke all on function public.tracksphere_change_authorized_student_access(text, text, uuid[], text)
  from public, anon, authenticated, service_role;

-- Keep older app versions on the same permission and audit path during deployment.
create or replace function public.tracksphere_set_authorized_student_status(
  actor text, tenant text, student_id uuid, new_status text
) returns boolean language sql set search_path = pg_catalog, public as $$
  select public.tracksphere_change_authorized_student_access(actor, tenant, array[student_id], new_status) = 'updated'
$$;

revoke all on function public.tracksphere_set_authorized_student_status(text, text, uuid, text)
  from public, anon, authenticated, service_role;

commit;