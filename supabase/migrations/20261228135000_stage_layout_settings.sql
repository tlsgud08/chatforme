-- Global Stage Mode portrait/mobile layout settings editable by settings admins.
create table if not exists public.stage_layout_settings (
  id smallint primary key check (id = 1),
  portrait_layout jsonb not null default '{}'::jsonb check (jsonb_typeof(portrait_layout) = 'object'),
  updated_at timestamptz not null default now()
);

insert into public.stage_layout_settings (id, portrait_layout)
values (1, '{}'::jsonb)
on conflict (id) do nothing;

alter table public.stage_layout_settings enable row level security;
revoke all on public.stage_layout_settings from public, anon, authenticated;
grant select on public.stage_layout_settings to authenticated;
grant update (portrait_layout, updated_at) on public.stage_layout_settings to authenticated;

drop policy if exists stage_layout_settings_read on public.stage_layout_settings;
create policy stage_layout_settings_read on public.stage_layout_settings
  for select to authenticated using (true);

drop policy if exists stage_layout_settings_admin_update on public.stage_layout_settings;
create policy stage_layout_settings_admin_update on public.stage_layout_settings
  for update to authenticated
  using ((select public.is_settings_admin()))
  with check ((select public.is_settings_admin()));
