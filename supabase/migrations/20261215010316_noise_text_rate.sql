create table public.noise_text_settings (
  id smallint primary key check (id = 1),
  frames_per_second smallint not null check (frames_per_second between 1 and 60),
  max_length smallint not null check (max_length between 1 and 100)
);

insert into public.noise_text_settings (id, frames_per_second, max_length) values (1, 18, 20);

alter table public.noise_text_settings enable row level security;
revoke all on public.noise_text_settings from public, anon, authenticated;
grant select on public.noise_text_settings to authenticated;
grant update (frames_per_second, max_length) on public.noise_text_settings to authenticated;

create policy noise_text_settings_read on public.noise_text_settings
  for select to authenticated using (true);
create policy noise_text_settings_admin_update on public.noise_text_settings
  for update to authenticated
  using ((select public.is_settings_admin()))
  with check ((select public.is_settings_admin()));
