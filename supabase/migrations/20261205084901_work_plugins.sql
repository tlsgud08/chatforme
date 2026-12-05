begin;
set local lock_timeout = '5s';

alter table public.plugins
  add column work_id uuid references public.works(id) on delete cascade,
  add constraint work_plugin_not_published check (work_id is null or not is_published),
  drop constraint if exists plugins_owner_id_name_key;

create unique index plugins_personal_name_unique
  on public.plugins(owner_id, name) where work_id is null;
create unique index plugins_work_name_unique
  on public.plugins(work_id, name) where work_id is not null;

drop policy plugins_select_own_or_published on public.plugins;
drop policy plugins_insert_own on public.plugins;
drop policy plugins_update_own on public.plugins;
drop policy plugins_delete_own on public.plugins;

create policy plugins_read_scope on public.plugins for select
  using ((work_id is null and (owner_id = auth.uid() or is_published))
    or (auth.uid() is not null and work_id is not null
      and exists (select 1 from public.works w where w.id = plugins.work_id)));
create policy plugins_insert_scope on public.plugins for insert to authenticated
  with check (owner_id = auth.uid() and not is_published
    and (work_id is null or public.can_edit_work(work_id)));
create policy plugins_update_scope on public.plugins for update to authenticated
  using ((work_id is null and owner_id = auth.uid()) or (work_id is not null and public.can_edit_work(work_id)))
  with check ((work_id is null and owner_id = auth.uid()) or (work_id is not null and public.can_edit_work(work_id)));
create policy plugins_delete_scope on public.plugins for delete to authenticated
  using ((work_id is null and owner_id = auth.uid()) or (work_id is not null and public.can_edit_work(work_id)));

create trigger plugins_keep_scope before update of owner_id, work_id on public.plugins
  for each row execute function public.keep_scoped_asset_identity();

alter policy plugin_favorites_insert_own on public.plugin_favorites
  with check (auth.uid() = user_id and exists (
    select 1 from public.plugins p where p.id = plugin_id and p.work_id is null
      and (p.owner_id = auth.uid() or p.is_published)
  ));

commit;
