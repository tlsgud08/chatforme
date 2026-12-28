-- Stage Mode: per-work asset/UI configuration, scoped stage main prompt, and per-session display preferences.
create table if not exists public.work_stage_configs (
  work_id uuid primary key references public.works(id) on delete cascade,
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  stage_main_prompt text,
  updated_at timestamptz not null default now()
);

alter table public.work_stage_configs enable row level security;
grant select, insert, update, delete on public.work_stage_configs to authenticated;

drop policy if exists work_stage_configs_select on public.work_stage_configs;
create policy work_stage_configs_select on public.work_stage_configs
  for select to authenticated
  using (
    exists (
      select 1 from public.works w
      where w.id = work_stage_configs.work_id
        and (
          w.creator_id = (select auth.uid())
          or w.visibility in ('public', 'unlisted')
          or public.can_edit_work(w.id)
        )
    )
    or exists (
      select 1 from public.multichat_rooms r
      where r.work_id = work_stage_configs.work_id
    )
  );

drop policy if exists work_stage_configs_write on public.work_stage_configs;
create policy work_stage_configs_write on public.work_stage_configs
  for all to authenticated
  using (public.can_edit_work(work_id))
  with check (public.can_edit_work(work_id));

alter table public.sessions
  add column if not exists stage_mode text check (stage_mode in ('standard', 'stage')),
  add column if not exists stage_cut_mode text check (stage_cut_mode in ('paragraph', 'sentence')),
  add column if not exists stage_breathing_enabled boolean;

create or replace function public.save_work_editor_stage(target_work uuid, previous jsonb, desired jsonb)
returns boolean language plpgsql security invoker set search_path = public as $$
declare
  stored_config jsonb;
  stored_prompt text;
  old_config jsonb := nullif(previous->'stage_config', 'null'::jsonb);
  new_config jsonb := nullif(desired->'stage_config', 'null'::jsonb);
  old_prompt text := previous->>'stage_main_prompt';
  new_prompt text := desired->>'stage_main_prompt';
  has_row boolean := false;
begin
  perform 1 from public.works where id = target_work and public.can_edit_work(target_work) for update;
  if not found then raise exception 'Work is inaccessible' using errcode = '42501'; end if;

  select config, stage_main_prompt, true
    into stored_config, stored_prompt, has_row
    from public.work_stage_configs
    where work_id = target_work
    for update;

  if not has_row then
    stored_config := null;
    stored_prompt := null;
  end if;

  if (stored_config is distinct from old_config or stored_prompt is distinct from old_prompt)
    and (stored_config is distinct from new_config or stored_prompt is distinct from new_prompt)
  then
    raise exception 'Work changed' using errcode = '40001';
  end if;

  perform public.save_work_editor_v2(
    target_work,
    previous - 'stage_config' - 'stage_main_prompt',
    desired - 'stage_config' - 'stage_main_prompt'
  );

  if stored_config is distinct from new_config or stored_prompt is distinct from new_prompt then
    if new_config is null and new_prompt is null then
      delete from public.work_stage_configs where work_id = target_work;
    else
      insert into public.work_stage_configs(work_id, config, stage_main_prompt, updated_at)
      values (target_work, coalesce(new_config, '{}'::jsonb), new_prompt, now())
      on conflict (work_id) do update
        set config = excluded.config,
            stage_main_prompt = excluded.stage_main_prompt,
            updated_at = now();
    end if;
  end if;

  return true;
end $$;

revoke all on function public.save_work_editor_stage(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_work_editor_stage(uuid, jsonb, jsonb) to authenticated;
