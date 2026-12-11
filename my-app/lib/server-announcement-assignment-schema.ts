import { getDb } from "@/lib/server-db"

let schemaReady: Promise<unknown> | undefined

export function ensureAnnouncementAssignmentSchema() {
  schemaReady ??= getDb().query(`
    select pg_advisory_xact_lock(178429029);
    alter table public.projects add column if not exists announcement_members_since jsonb not null default '{}',
      add column if not exists announcement_program_since timestamptz;
    alter table public.groups add column if not exists announcement_members_since jsonb not null default '{}';
    create or replace function public.tracksphere_student_announcement_access() returns trigger
    language plpgsql set search_path = pg_catalog as $$
    begin
      if new.access_status = 'authorized' and (old.access_status is distinct from new.access_status
        or old.program_option_id is distinct from new.program_option_id) then
        new.announcement_access_since := statement_timestamp();
      end if;
      return new;
    end $$;
    do $$ begin
      if to_regclass('public.authorized_students') is not null then
        alter table public.authorized_students add column if not exists announcement_access_since timestamptz;
        create or replace trigger tracksphere_student_announcement_access
          before update of access_status, program_option_id on public.authorized_students
          for each row execute function public.tracksphere_student_announcement_access();
      end if;
    end $$;
    create or replace function public.tracksphere_project_announcement_access() returns trigger
    language plpgsql set search_path = pg_catalog as $$
    declare
      next_members text[];
      previous_members text[] := '{}';
      previous_since jsonb := '{}';
      previous_created timestamptz;
    begin
      if tg_table_name = 'projects' then
        next_members := array_append(new.member_user_ids, new.owner_user_id);
        if tg_op = 'UPDATE' then
          previous_members := array_append(old.member_user_ids, old.owner_user_id);
          if old.program is distinct from new.program then new.announcement_program_since := statement_timestamp(); end if;
        end if;
      else
        next_members := array_append(new.member_user_ids, new.adviser_user_id);
        if tg_op = 'UPDATE' then previous_members := array_append(old.member_user_ids, old.adviser_user_id); end if;
      end if;
      if tg_op = 'UPDATE' then
        previous_since := old.announcement_members_since;
        previous_created := old.created_at;
      end if;
      select coalesce(jsonb_object_agg(member, case when member = any(previous_members)
        then coalesce((previous_since->>member)::timestamptz, previous_created)
        else statement_timestamp() end), '{}') into new.announcement_members_since
      from (select distinct member from unnest(next_members) member where member is not null and member <> '') members;
      return new;
    end $$;
    create or replace trigger tracksphere_project_announcement_access
      before insert or update of member_user_ids, owner_user_id, program on public.projects
      for each row execute function public.tracksphere_project_announcement_access();
    create or replace trigger tracksphere_group_announcement_access
      before insert or update of member_user_ids, adviser_user_id on public.groups
      for each row execute function public.tracksphere_project_announcement_access();
    with installed as (
      insert into public.application_migrations(key) values ('announcement_assignment_history_v1')
      on conflict do nothing returning key
    ), projects_backfilled as (
      update public.projects set member_user_ids = member_user_ids where exists (select 1 from installed)
    )
    update public.groups set member_user_ids = member_user_ids where exists (select 1 from installed);
  `).catch((error) => {
    schemaReady = undefined
    throw error
  })
  return schemaReady
}
