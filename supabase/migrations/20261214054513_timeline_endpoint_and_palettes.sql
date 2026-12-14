begin;

create table public.timeline_color_presets (
  id text primary key check (char_length(id) between 1 and 64),
  label text not null check (char_length(btrim(label)) between 1 and 40),
  hex text not null check (hex ~ '^#[0-9a-fA-F]{6}$'),
  position integer not null default 0,
  enabled boolean not null default true
);

insert into public.timeline_color_presets (id, label, hex, position) values
  ('magenta', '마젠타', '#d640a8', 1),
  ('cyan', '시안', '#008da8', 2),
  ('yellow', '옐로', '#b58200', 3);

alter table public.timeline_color_presets enable row level security;
revoke all on public.timeline_color_presets from public, anon, authenticated;
grant select, insert, update on public.timeline_color_presets to authenticated;
create policy timeline_colors_read on public.timeline_color_presets for select to authenticated using (true);
create policy timeline_colors_admin_insert on public.timeline_color_presets for insert to authenticated
  with check ((select public.is_settings_admin()));
create policy timeline_colors_admin_update on public.timeline_color_presets for update to authenticated
  using ((select public.is_settings_admin())) with check ((select public.is_settings_admin()));

alter table public.session_timeline_notes
  drop constraint session_timeline_notes_content_check,
  drop constraint session_timeline_notes_point_color_check,
  add constraint session_timeline_notes_content_check check (char_length(content) <= 400),
  add constraint session_timeline_notes_point_color_fkey
    foreign key (point_color) references public.timeline_color_presets(id);

create table public.session_timeline_end_colors (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  point_color text not null references public.timeline_color_presets(id)
);
alter table public.session_timeline_end_colors enable row level security;
revoke all on public.session_timeline_end_colors from public, anon, authenticated;
grant select on public.session_timeline_end_colors to authenticated;
create policy timeline_end_colors_read_own on public.session_timeline_end_colors for select to authenticated
  using (exists (select 1 from public.sessions s
    where s.id = session_id and s.user_id = (select auth.uid()) and s.multichat_room_id is null));

create function public.save_session_timeline_end_color(target_session uuid, note_color text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.sessions s
    where s.id = target_session and s.user_id = (select auth.uid()) and s.multichat_room_id is null) then
    raise exception '채팅방을 찾을 수 없습니다.' using errcode = '42501';
  end if;
  if note_color is null then
    delete from public.session_timeline_end_colors where session_id = target_session;
  else
    insert into public.session_timeline_end_colors (session_id, point_color) values (target_session, note_color)
    on conflict (session_id) do update set point_color = excluded.point_color;
  end if;
end $$;

revoke all on function public.save_session_timeline_end_color(uuid, text) from public, anon;
grant execute on function public.save_session_timeline_end_color(uuid, text) to authenticated;

create or replace function public.save_session_timeline_note(target_session uuid, target_turn integer, note_text text)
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
  if char_length(coalesce(btrim(note_text), '')) > 400 then
    raise exception '메모를 400자 이하로 입력해 주세요.' using errcode = '22023';
  end if;
  insert into public.session_timeline_notes(session_id, turn_index, message_id, content)
    values (target_session, target_turn, anchor_id, coalesce(btrim(note_text), ''))
    on conflict (session_id, turn_index) do update set message_id = excluded.message_id, content = excluded.content;
end $$;

create or replace function public.get_session_timeline(target_session uuid)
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
    select s.id, s.title, m.position, m.is_main, o.parent_session_id, o.fork_turn, e.point_color as end_color,
      (select max(turn_index) from public.messages
        where session_id = s.id and not is_hidden and is_active_variant) as last_turn
    from member_ids i join public.sessions s on s.id = i.id
    left join public.session_timeline_end_colors e on e.session_id = s.id
    left join public.session_branch_members m on m.session_id = s.id
    left join public.session_branch_origins o on o.session_id = s.id
      and (o.inferred_group_id is null or o.inferred_group_id = m.group_id)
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

notify pgrst, 'reload schema';
commit;
