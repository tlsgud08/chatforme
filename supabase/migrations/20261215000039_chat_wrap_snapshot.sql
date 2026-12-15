-- Freeze the account default for each existing/new chat participant.
-- Explicit room preferences always win.
create schema if not exists private;

create or replace function private.snapshot_chat_wrap_preference()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'sessions' then
    insert into public.chat_wrap_preferences (user_id, session_id, readable)
    select participant.user_id, new.id, coalesce(g.readable, true)
    from (
      select new.user_id as user_id
      union
      select m.user_id from public.multichat_members m
      where m.room_id = new.multichat_room_id
    ) participant
    join public.profiles p on p.id = participant.user_id
    left join public.chat_wrap_preferences g
      on g.user_id = participant.user_id and g.session_id is null
    on conflict (user_id, session_id) do nothing;
  elsif tg_table_name = 'multichat_members' then
    insert into public.chat_wrap_preferences (user_id, session_id, readable)
    select new.user_id, s.id, coalesce(g.readable, true)
    from public.sessions s
    join public.profiles p on p.id = new.user_id
    left join public.chat_wrap_preferences g
      on g.user_id = new.user_id and g.session_id is null
    where s.multichat_room_id = new.room_id
    on conflict (user_id, session_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function private.snapshot_chat_wrap_preference() from public, anon, authenticated;

drop trigger if exists snapshot_chat_wrap_session on public.sessions;
create trigger snapshot_chat_wrap_session
after insert or update of multichat_room_id on public.sessions
for each row execute function private.snapshot_chat_wrap_preference();

drop trigger if exists snapshot_chat_wrap_member on public.multichat_members;
create trigger snapshot_chat_wrap_member
after insert on public.multichat_members
for each row execute function private.snapshot_chat_wrap_preference();

-- Preserve the currently effective preference for existing rooms without overrides.
insert into public.chat_wrap_preferences (user_id, session_id, readable)
select participant.user_id, participant.session_id, coalesce(g.readable, true)
from (
  select s.user_id, s.id as session_id from public.sessions s
  union
  select m.user_id, s.id from public.multichat_members m
  join public.sessions s on s.multichat_room_id = m.room_id
) participant
join public.profiles p on p.id = participant.user_id
left join public.chat_wrap_preferences g
  on g.user_id = participant.user_id and g.session_id is null
on conflict (user_id, session_id) do nothing;
