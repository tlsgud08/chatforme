create table public.chat_wrap_preferences (
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete cascade,
  readable boolean not null,
  unique nulls not distinct (user_id, session_id)
);

create index chat_wrap_preferences_session_idx on public.chat_wrap_preferences (session_id)
  where session_id is not null;

alter table public.chat_wrap_preferences enable row level security;

revoke all on public.chat_wrap_preferences from public, anon, authenticated;
grant select, insert, update, delete on public.chat_wrap_preferences to authenticated;

create policy chat_wrap_preferences_owner on public.chat_wrap_preferences
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid()) and (
      session_id is null or exists (
        select 1 from public.sessions s where s.id = chat_wrap_preferences.session_id
      )
    )
  );
