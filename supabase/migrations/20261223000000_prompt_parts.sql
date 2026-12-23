-- Keep editor names and inactive drafts out of public works queries.
create table public.work_prompt_parts (
  work_id uuid primary key references public.works(id) on delete cascade,
  document jsonb not null check (
    (jsonb_typeof(document->'parts') = 'array' and document->>'mode' in ('parts','legacy')) is true
  )
);
alter table public.work_prompt_parts enable row level security;
grant select,insert,update on public.work_prompt_parts to authenticated;
create policy prompt_editors on public.work_prompt_parts for all to authenticated
  using (public.can_edit_work(work_id)) with check (public.can_edit_work(work_id));

create function public.save_work_editor_parts(target_work uuid, previous jsonb, desired jsonb)
returns boolean language plpgsql security invoker set search_path=public as $$
declare
  stored jsonb;
  old_doc jsonb := nullif(previous->'prompt_parts','null'::jsonb);
  new_doc jsonb := nullif(desired->'prompt_parts','null'::jsonb);
begin
  perform 1 from public.works where id=target_work and public.can_edit_work(target_work) for update;
  if not found then raise exception 'Work is inaccessible' using errcode='42501'; end if;
  select document into stored from public.work_prompt_parts where work_id=target_work for update;
  if stored is distinct from old_doc and
    (stored is distinct from new_doc or public.work_editor_snapshot(target_work) is distinct from (desired-'prompt_parts'))
  then raise exception 'Work changed' using errcode='40001'; end if;

  perform public.save_work_editor(target_work,previous-'prompt_parts',desired-'prompt_parts');
  if stored is distinct from new_doc then
    insert into public.work_prompt_parts(work_id,document) values(target_work,new_doc)
    on conflict(work_id) do update set document=excluded.document;
  end if;
  return true;
end $$;
revoke all on function public.save_work_editor_parts(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_work_editor_parts(uuid,jsonb,jsonb) to authenticated;
