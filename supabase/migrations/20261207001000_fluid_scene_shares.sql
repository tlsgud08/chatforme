create or replace function scene_sharing.prepare(p_session uuid, p_start integer, p_end integer, p_hide boolean)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  scene jsonb;
  scene_title text;
  scene_thumbnail text;
  has_streaming boolean;
  has_end_turn boolean;
  messages jsonb;
begin
  if auth.uid() is null or p_hide is null or p_start is null or p_end is null
    or p_start < 0 or p_end < p_start or p_end::bigint - p_start >= 20 then
    raise exception 'SCENE_INVALID_RANGE';
  end if;

  select coalesce(nullif(btrim(left(s.title, 100)), ''), nullif(btrim(left(w.title, 100)), ''), '공유 장면'),
    case when w.thumbnail_url like 'https://%' then w.thumbnail_url else null end
  into scene_title, scene_thumbnail
  from public.sessions s left join public.works w on w.id = s.work_id
    and (w.creator_id = auth.uid() or w.visibility in ('public', 'unlisted'))
  where s.id = p_session and s.user_id = auth.uid() and s.multichat_room_id is null;
  if not found then raise exception 'SCENE_NOT_FOUND'; end if;

  -- Match the chat's displayed turn labels even when an earlier turn was deleted.
  -- Resolve only color fields the sharing user may see. Never embed theme
  -- prompts, IDs, message IDs or dialogue outside the selected range.
  with room as (
    select * from public.sessions where id = p_session and user_id = auth.uid()
  ), catalog as materialized (
    select t.id, t.name, t.work_id, t.work_shared,
      coalesce(t.dark_colors, t.light_colors) as colors
    from room s
    join public.works w on (w.id = s.work_id or
      (s.work_combination_enabled and w.id = any(s.combined_work_ids)))
      and (w.creator_id = auth.uid() or w.visibility in ('public','unlisted'))
    join public.themes t on t.work_id = w.id and (t.work_shared or t.owner_id = auth.uid())
    where not coalesce(t.day_night_enabled,false)
  ), numbered as (
    select id, turn_index, role, created_at, content, generation_status,
      row_number() over (order by turn_index, case when role = 'user' then 0 else 1 end, created_at, id) as sequence,
      count(*) filter (where role = 'user') over (
        order by turn_index, case when role = 'user' then 0 else 1 end, created_at, id
        rows unbounded preceding
      ) as display_turn
    from public.messages
    where session_id = p_session and turn_index >= 0
      and role in ('user', 'assistant') and is_hidden is not true and is_active_variant is not false
  ), changes as (
    select n.sequence, last_valid.colors
    from numbered n
    cross join lateral (
      select matched.colors
      from regexp_matches(n.content, '\{\{theme::([^{}]+)\}\}', 'g') with ordinality as tag(parts, pos)
      left join lateral (
        select (array_agg(c.colors))[1] as colors
        from catalog c
        where (
          btrim(tag.parts[1]) in (c.name, 'id:' || c.id::text) or
          (not exists (select 1 from catalog exact where btrim(tag.parts[1]) in (exact.name, 'id:' || exact.id::text))
           and regexp_replace(btrim(tag.parts[1]), ':(낮|밤)$', '') in (c.name, 'id:' || c.id::text)))
        having count(*) = 1
      ) matched on btrim(tag.parts[1]) <> 'keep'
      where btrim(tag.parts[1]) = 'keep' or matched.colors is not null
      order by tag.pos desc limit 1
    ) last_valid
    where n.role = 'assistant' and n.generation_status = 'complete'
      and n.display_turn <= p_end and n.content like '%{{theme::%'
      and last_valid.colors is not null
  ), timeline as (
    select n.*, max(c.sequence) over (order by n.sequence) as scene_start
    from numbered n left join changes c using (sequence) where n.display_turn <= p_end
  ), selected as (
    select n.id, n.role, n.display_turn, n.turn_index, n.created_at, n.generation_status, c.colors,
      case when n.role = 'user' and p_hide then null else
        btrim(regexp_replace(regexp_replace(content, '\{\{theme::[^{}]*\}\}', '', 'g'),
          E'\\{\\{sync_date::[^{}\\r\\n]{0,200}\\}\\}', '', 'g'))
      end as visible_content
    from timeline n left join changes c on c.sequence = n.scene_start
    where n.display_turn between p_start and p_end
  )
  select
    coalesce(bool_or(generation_status = 'streaming'), false),
    coalesce(bool_or(display_turn = p_end), false),
    jsonb_agg(
      jsonb_build_object('turn', display_turn, 'role', role, 'text', visible_content) ||
        case when colors is null then '{}'::jsonb else jsonb_build_object('palette',
          jsonb_strip_nulls(jsonb_build_object(
            'main',colors->'main','mainText',colors->'mainText','accent',colors->'accent',
            'accentText',colors->'accentText','secondaryText',colors->'secondaryText',
            'secondaryTextOpacity',colors->'secondaryTextOpacity','softenSecondaryText',colors->'softenSecondaryText'
          ))) end
      order by display_turn, turn_index, case when role = 'user' then 0 else 1 end, created_at, id
    ) filter (where visible_content <> '' or (role = 'user' and p_hide))
  into has_streaming, has_end_turn, messages
  from selected;

  if has_streaming then raise exception 'SCENE_STREAMING'; end if;
  if not has_end_turn then raise exception 'SCENE_INVALID_RANGE'; end if;
  if messages is null or not exists (
    select 1 from jsonb_array_elements(messages) as message where message->>'text' <> ''
  ) then
    raise exception 'SCENE_EMPTY';
  end if;

  scene := jsonb_build_object(
    'title', scene_title, 'thumbnail', scene_thumbnail, 'start', p_start, 'end', p_end, 'hideUser', p_hide, 'messages', messages
  );
  if octet_length(scene::text) > 393216 then raise exception 'SCENE_TOO_LARGE'; end if;

  return jsonb_build_object('scene', scene, 'fingerprint', encode(sha256(convert_to(scene::text, 'UTF8')), 'hex'));
end;
$$;
