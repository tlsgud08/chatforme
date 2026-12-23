alter table public.works add column start_with_parts boolean not null default false;
create table public.prompt_part_colors (
  kind text primary key check(kind in ('system','world','character','other')),
  hex text not null check(hex ~ '^#[0-9a-fA-F]{6}$')
);
insert into public.prompt_part_colors values
('system','#a78bfa'),('world','#38bdf8'),('character','#34d399'),('other','#fbbf24');
alter table public.prompt_part_colors enable row level security;
grant select,insert,update on public.prompt_part_colors to authenticated;
create policy read_colors on public.prompt_part_colors for select to authenticated using (true);
create policy add_colors on public.prompt_part_colors for insert to authenticated with check ((select public.is_settings_admin()));
create policy edit_colors on public.prompt_part_colors for update to authenticated using ((select public.is_settings_admin())) with check ((select public.is_settings_admin()));
