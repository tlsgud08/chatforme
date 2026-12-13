begin;

create function public.branch_session_at_message(
  target_session uuid, target_message uuid, branch_id uuid, expected_version integer, branch_title text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  name text := nullif(btrim(branch_title, E' \t\r\n'), '');
  already_created boolean;
  copied_id uuid;
begin
  if owner_id is null then
    raise exception 'Session is inaccessible' using errcode = '42501';
  end if;
  if name is null then
    return public.branch_session_at_message(target_session, target_message, branch_id, expected_version);
  end if;
  if char_length(name) > 60 then
    raise exception '새 시간선 이름을 60자 이하로 입력해 주세요.' using errcode = '22023';
  end if;

  -- Serialize with the original branch operation so a retry only returns the existing room.
  perform pg_advisory_xact_lock(hashtextextended('session-branches:' || owner_id::text, 0));
  select exists (select 1 from public.sessions s where s.id = branch_id and s.user_id = owner_id)
    into already_created;
  copied_id := public.branch_session_at_message(target_session, target_message, branch_id, expected_version);
  if not already_created then
    update public.sessions s set title = name where s.id = copied_id and s.user_id = owner_id;
    if not found then
      raise exception '새 시간선 이름을 저장하지 못했습니다.' using errcode = '42501';
    end if;
  end if;
  return copied_id;
end $$;

revoke all on function public.branch_session_at_message(uuid, uuid, uuid, integer, text) from public, anon;
grant execute on function public.branch_session_at_message(uuid, uuid, uuid, integer, text) to authenticated;

notify pgrst, 'reload schema';
commit;
