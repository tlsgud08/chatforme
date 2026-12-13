begin;

grant delete on public.session_timeline_notes to authenticated;

create policy session_timeline_notes_delete_own on public.session_timeline_notes
  for delete to authenticated using (
    exists (
      select 1 from public.sessions s
      where s.id = session_id and s.user_id = (select auth.uid()) and s.multichat_room_id is null
    )
  );

create function public.delete_session_timeline_note(
  target_session uuid, target_turn integer, expected_note_text text
) returns boolean language sql security invoker set search_path = '' as $$
  with removed as (
    delete from public.session_timeline_notes
    where session_id = target_session and turn_index = target_turn and content = expected_note_text
    returning 1
  )
  select exists (select 1 from removed);
$$;

revoke all on function public.delete_session_timeline_note(uuid, integer, text) from public, anon;
grant execute on function public.delete_session_timeline_note(uuid, integer, text) to authenticated;

notify pgrst, 'reload schema';
commit;
