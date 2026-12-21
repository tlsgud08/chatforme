-- Delegated operators may edit public and link-visible works; private works
-- require the original owner/co-editor/primary-admin authorization.
create or replace function public.can_edit_work(target_work_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_app_admin()
    or exists (
      select 1 from public.works w
      where w.id = target_work_id and (
        w.creator_id = auth.uid()
        or (w.visibility in ('public', 'unlisted') and public.is_settings_admin())
      )
    )
    or exists (
      select 1 from public.work_editors e
      where e.work_id = target_work_id and e.user_id = auth.uid()
    )
$$;

-- Protect the current visibility from operators who only have delegated access.
-- Explicit collaborators and owners retain their existing rights.
create or replace function public.guard_delegated_work_visibility()
returns trigger language plpgsql set search_path = public, pg_temp
as $$
begin
  if (new.visibility is distinct from old.visibility or new.is_published is distinct from old.is_published)
    and auth.uid() is not null
    and old.creator_id is distinct from auth.uid()
    and not public.is_app_admin()
    and public.is_settings_admin()
    and not exists (
      select 1 from public.work_editors e where e.work_id = old.id and e.user_id = auth.uid()
    )
  then
    raise exception '작품 공개 범위는 제작자 또는 기존 편집 권한을 가진 사용자만 변경할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke all on function public.guard_delegated_work_visibility() from public, anon, authenticated;
drop trigger if exists guard_delegated_work_visibility on public.works;
create trigger guard_delegated_work_visibility before update on public.works
for each row execute function public.guard_delegated_work_visibility();
