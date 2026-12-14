begin;

alter table public.session_timeline_notes
  add column point_color text check (point_color in ('magenta', 'cyan', 'yellow')),
  add column color_next_segment boolean not null default false,
  add constraint session_timeline_notes_segment_requires_color
    check (not color_next_segment or point_color is not null);

create function public.save_session_timeline_note(
  target_session uuid, target_turn integer, note_text text, note_color text, color_next boolean
) returns void language plpgsql security definer set search_path = '' as $$
begin
  -- The existing save checks session ownership and validates the target turn.
  perform public.save_session_timeline_note(target_session, target_turn, note_text);
  update public.session_timeline_notes
  set point_color = note_color,
      color_next_segment = note_color is not null and coalesce(color_next, false)
  where session_id = target_session and turn_index = target_turn;
end $$;

revoke all on function public.save_session_timeline_note(uuid, integer, text, text, boolean) from public, anon;
grant execute on function public.save_session_timeline_note(uuid, integer, text, text, boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
