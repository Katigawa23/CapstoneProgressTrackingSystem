export const taskAssignmentSchema = `
  select pg_advisory_xact_lock(178429049);
  alter table public.backlog add column if not exists assignee_ids text[],
    add column if not exists assignment_changed_by text;
  create table if not exists public.task_assignees (
    task_id uuid not null references public.backlog(id) on delete cascade,
    user_id text not null references public.users(microsoft_user_id) on delete cascade,
    assigned_at timestamptz not null default statement_timestamp(),
    assigned_by text,
    primary key (task_id, user_id)
  );
  create index if not exists task_assignees_user_idx on public.task_assignees (user_id, task_id);
  create table if not exists public.task_assignment_activity (
    id bigint generated always as identity primary key,
    task_id uuid not null references public.backlog(id) on delete cascade,
    user_id text not null,
    actor_id text,
    action text not null check (action in ('added', 'removed')),
    occurred_at timestamptz not null default clock_timestamp()
  );
  alter table public.task_assignees enable row level security;
  alter table public.task_assignment_activity enable row level security;
  revoke all on public.task_assignees, public.task_assignment_activity from public, anon, authenticated;

  with migrated as (
    update public.backlog set assignee_ids = array_remove(array[assignee_id], null)
    where assignee_ids is null returning id, assignee_id, created_at, created_by_user_id
  ), assigned as (
    insert into public.task_assignees (task_id, user_id, assigned_at, assigned_by)
    select id, assignee_id, created_at, created_by_user_id from migrated where assignee_id is not null
    on conflict do nothing returning task_id, user_id, assigned_at, assigned_by
  )
  insert into public.task_assignment_activity (task_id, user_id, actor_id, action, occurred_at)
  select task_id, user_id, assigned_by, 'added', assigned_at from assigned;

  create or replace function public.tracksphere_task_assignees_sync() returns trigger
  language plpgsql set search_path = pg_catalog, public as $$
  declare previous_ids text[] := '{}';
    current_ids text[];
  begin
    if tg_op = 'UPDATE' then previous_ids := coalesce(old.assignee_ids, '{}'); end if;
    if tg_op = 'UPDATE' and new.assignee_ids is not distinct from old.assignee_ids
      and new.assignee_id is distinct from old.assignee_id then
      if new.assignee_id is null and not exists (select 1 from public.users where microsoft_user_id = old.assignee_id) then
        current_ids := array_remove(previous_ids, old.assignee_id);
      else
        current_ids := array_remove(array[new.assignee_id], null);
      end if;
    else
      current_ids := coalesce(new.assignee_ids, array_remove(array[new.assignee_id], null));
    end if;
    select coalesce(array_agg(id order by position), '{}') into current_ids
    from (select id, min(position) as position from unnest(current_ids) with ordinality as member(id, position)
      where id is not null group by id) members;
    if exists (
      select 1 from unnest(current_ids) member(id) where not (member.id = any(previous_ids))
      and not exists (
        select 1 from public.users u join public.projects p on p.id = new.project_id
        where u.microsoft_user_id = member.id and u.role = 'student'
          and (u.microsoft_user_id = any(p.member_user_ids) or u.microsoft_user_id = p.owner_user_id
            or exists (select 1 from public.groups g where g.project_id = p.id and u.microsoft_user_id = any(g.member_user_ids)))
      )
    ) then raise exception 'Choose student members of this project.' using errcode = '23514', constraint = 'task_assignees_project_members'; end if;
    new.assignee_ids := current_ids;
    new.assignee_id := current_ids[1];
    return new;
  end $$;

  create or replace function public.tracksphere_task_assignees_record() returns trigger
  language plpgsql set search_path = pg_catalog, public as $$
  declare changed_by text := coalesce(new.assignment_changed_by, new.created_by_user_id);
  begin
    with removed as (
      delete from public.task_assignees where task_id = new.id and not (user_id = any(new.assignee_ids))
      returning user_id
    ), added as (
      insert into public.task_assignees (task_id, user_id, assigned_by)
      select new.id, member, changed_by from unnest(new.assignee_ids) member
      on conflict do nothing returning user_id
    )
    insert into public.task_assignment_activity (task_id, user_id, actor_id, action)
    select new.id, user_id, changed_by, 'removed' from removed
    union all select new.id, user_id, changed_by, 'added' from added;
    return null;
  end $$;
  create or replace trigger tracksphere_task_assignees_sync before insert or update of assignee_ids, assignee_id
    on public.backlog for each row execute function public.tracksphere_task_assignees_sync();
  create or replace trigger tracksphere_task_assignees_record after insert or update of assignee_ids, assignee_id
    on public.backlog for each row execute function public.tracksphere_task_assignees_record();
`
