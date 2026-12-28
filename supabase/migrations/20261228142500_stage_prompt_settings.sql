-- Global Stage Mode direction & affinity prompt overrides editable by settings admins.
create table if not exists public.stage_prompt_settings (
  id smallint primary key check (id = 1),
  direction_rules text not null default '',
  affinity_rule text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.stage_prompt_settings (id, direction_rules, affinity_rule)
values (1, '', '')
on conflict (id) do nothing;

alter table public.stage_prompt_settings enable row level security;
revoke all on public.stage_prompt_settings from public, anon, authenticated;
grant select on public.stage_prompt_settings to authenticated;
grant update (direction_rules, affinity_rule, updated_at) on public.stage_prompt_settings to authenticated;

drop policy if exists stage_prompt_settings_read on public.stage_prompt_settings;
create policy stage_prompt_settings_read on public.stage_prompt_settings
  for select to authenticated using (true);

drop policy if exists stage_prompt_settings_admin_update on public.stage_prompt_settings;
create policy stage_prompt_settings_admin_update on public.stage_prompt_settings
  for update to authenticated
  using ((select public.is_settings_admin()))
  with check ((select public.is_settings_admin()));
