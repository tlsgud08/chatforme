begin;

create table public.session_branch_origins (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  parent_session_id uuid references public.sessions(id) on delete set null,
  fork_turn integer not null check (fork_turn >= 0)
);

create table public.session_timeline_notes (
  session_id uuid not null references public.sessions(id) on delete cascade,
  turn_index integer not null check (turn_index >= 0),
  message_id uuid references public.messages(id) on delete set null,
  content text not null check (char_length(content) between 1 and 400),
  primary key (session_id, turn_index)
);
create index session_timeline_notes_message_idx on public.session_timeline_notes(message_id);

alter table public.session_branch_origins enable row level security;
alter table public.session_timeline_notes enable row level security;
revoke all on public.session_branch_origins, public.session_timeline_notes from public, anon, authenticated;
grant select on public.session_branch_origins, public.session_timeline_notes to authenticated;

create policy session_branch_origins_read_own on public.session_branch_origins
  for select to authenticated using (
    exists (select 1 from public.sessions s where s.id = session_id and s.user_id = (select auth.uid()) and s.multichat_room_id is null)
  );
create policy session_timeline_notes_read_own on public.session_timeline_notes
  for select to authenticated using (
    exists (select 1 from public.sessions s where s.id = session_id and s.user_id = (select auth.uid()) and s.multichat_room_id is null)
  );

create or replace function public.branch_session_at_message(
  target_session uuid, target_message uuid, branch_id uuid, expected_version integer
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare owner_id uuid := auth.uid();
  already_created boolean;
  branch_group uuid;
  copied_id uuid;
begin
  if owner_id is null then raise exception 'Session is inaccessible' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('session-branches:' || owner_id::text, 0));

  select exists (select 1 from public.sessions where id = branch_id and user_id = owner_id)
    into already_created;
  copied_id := private.branch_session_at_message_with_archives(target_session, target_message, branch_id, expected_version);
  -- Replaying a successful copy must not recreate its group membership.
  if already_created then return copied_id; end if;

  select group_id into branch_group from public.session_branch_members where session_id = target_session;
  if branch_group is null then
    branch_group := gen_random_uuid();
    insert into public.session_branch_members(session_id, group_id, is_main)
      values (target_session, branch_group, true);
  end if;
  insert into public.session_branch_members(session_id, group_id) values (copied_id, branch_group);
  insert into public.session_branch_origins(session_id, parent_session_id, fork_turn)
    select copied_id, target_session, turn_index from public.messages where id = target_message and session_id = target_session;
  return copied_id;
end $$;

create function public.get_session_timeline(target_session uuid)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with anchor as (
    select s.id, m.group_id from public.sessions s
    left join public.session_branch_members m on m.session_id = s.id
    where s.id = target_session and s.user_id = (select auth.uid()) and s.multichat_room_id is null
  ), member_ids as (
    select id from anchor
    union
    select m.session_id from anchor a join public.session_branch_members m on m.group_id = a.group_id
  ), rooms as (
    select s.id, s.title, m.position, m.is_main, o.parent_session_id, o.fork_turn,
      (select max(turn_index) from public.messages
        where session_id = s.id and not is_hidden and is_active_variant) as last_turn
    from member_ids i join public.sessions s on s.id = i.id
    left join public.session_branch_members m on m.session_id = s.id
    left join public.session_branch_origins o on o.session_id = s.id
    where s.user_id = (select auth.uid()) and s.multichat_room_id is null
  )
  select jsonb_build_object(
    'group_id', (select group_id from anchor),
    'main_id', (select id from rooms order by is_main desc nulls last, position, id limit 1),
    'rooms', coalesce((select jsonb_agg(to_jsonb(r) order by r.position, r.id) from rooms r), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.session_id, n.turn_index)
      from public.session_timeline_notes n join rooms r on r.id = n.session_id
      where n.message_id is not null and exists (select 1 from public.messages m where m.session_id = n.session_id
        and m.turn_index = n.turn_index and not m.is_hidden and m.is_active_variant)), '[]'::jsonb)
  );
$$;

create function public.save_session_timeline_note(target_session uuid, target_turn integer, note_text text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare anchor_id uuid;
begin
  if not exists (select 1 from public.sessions where id = target_session
    and user_id = (select auth.uid()) and multichat_room_id is null) then
    raise exception '채팅방을 찾을 수 없습니다.' using errcode = '42501';
  end if;
  select id into anchor_id from public.messages where session_id = target_session
    and turn_index = target_turn and not is_hidden and is_active_variant
    order by (role = 'user') desc, created_at, id limit 1 for share;
  if anchor_id is null then
    raise exception '해당 턴의 메시지를 찾을 수 없습니다.' using errcode = '22023';
  end if;
  if char_length(coalesce(btrim(note_text), '')) not between 1 and 400 then
    raise exception '메모를 1자 이상 400자 이하로 입력해 주세요.' using errcode = '22023';
  end if;
  insert into public.session_timeline_notes(session_id, turn_index, message_id, content)
    values (target_session, target_turn, anchor_id, btrim(note_text))
    on conflict (session_id, turn_index) do update set message_id = excluded.message_id, content = excluded.content;
end $$;

revoke all on function public.get_session_timeline(uuid), public.save_session_timeline_note(uuid, integer, text) from public, anon;
grant execute on function public.get_session_timeline(uuid), public.save_session_timeline_note(uuid, integer, text) to authenticated;
notify pgrst, 'reload schema';
commit;
