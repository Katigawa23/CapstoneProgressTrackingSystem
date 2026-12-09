-- Run after the database backup is verified and all deployed instances use authorized_students.
begin;
do $$
begin
  if to_regclass('public.authorized_students') is null then
    raise exception 'Apply the authorized students migration before legacy cleanup.';
  end if;
  if to_regclass('public.student_profiles') is not null then
    lock table public.student_profiles in access exclusive mode;
    if exists (
      select 1 from public.student_profiles p
      where p.verification_status = 'approved' and not exists (
        select 1 from public.authorized_students s where s.linked_user_id = p.user_id
      )
    ) then raise exception 'Approved students still need to be migrated.'; end if;
  end if;
end;
$$;

delete from public.notifications where dedupe_key like 'verification!_%:student:%' escape '!';
drop table if exists public.student_profiles;
alter table public.users drop column if exists student_profile_required;
commit;
