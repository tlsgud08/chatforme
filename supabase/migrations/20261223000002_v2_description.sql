alter table public.works add column detailed_description text not null default '';
-- Reuse the editor's row lock and conflict detection, including retry after a lost response.
create function public.save_work_editor_v2(target_work uuid, previous jsonb, desired jsonb)
returns boolean language plpgsql security invoker set search_path=public as $$
declare
  stored text;
  wanted text := desired->>'detailed_description';
begin
  select detailed_description into stored from public.works
    where id=target_work and public.can_edit_work(target_work) for update;
  if not found then raise exception 'Work is inaccessible' using errcode='42501'; end if;
  if stored is distinct from (previous->>'detailed_description') and stored is distinct from wanted
    then raise exception 'Work changed' using errcode='40001'; end if;
  perform public.save_work_editor_parts(target_work, previous-'detailed_description', desired-'detailed_description');
  if stored is distinct from wanted then
    update public.works set detailed_description=wanted where id=target_work;
    if not found then raise exception 'Work is inaccessible' using errcode='42501'; end if;
  end if;
  return true;
end $$;
revoke all on function public.save_work_editor_v2(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_work_editor_v2(uuid,jsonb,jsonb) to authenticated;
