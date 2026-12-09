-- Notify the existing authenticated dashboard stream when student access changes.
begin;
create or replace function public.tracksphere_student_access_change()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if old.linked_user_id is not null then
    perform pg_notify('tracksphere_notifications', old.linked_user_id);
  end if;
  if tg_op = 'UPDATE' and new.linked_user_id is distinct from old.linked_user_id and new.linked_user_id is not null then
    perform pg_notify('tracksphere_notifications', new.linked_user_id);
  end if;
  return null;
end;
$$;

revoke all on function public.tracksphere_student_access_change() from public, anon, authenticated, service_role;
create or replace trigger tracksphere_student_access_change
  after update of access_status, email, linked_user_id or delete on public.authorized_students
  for each row execute function public.tracksphere_student_access_change();
commit;