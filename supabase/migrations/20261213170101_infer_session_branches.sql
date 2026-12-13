begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- A manual inference applies to its own group. Native forks have no group restriction.
alter table public.session_branch_origins add column inferred_group_id uuid;

create index messages_branch_comparison_prefix_idx on public.messages
  (session_id, turn_index, (case when role = 'user' then 0 else 1 end), created_at, id)
  where not is_hidden and is_active_variant and role in ('user', 'assistant');

create function public.compare_session_branch_histories(session_ids uuid[])
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'recorded', o.session_id is not null, 'parent_id', o.parent_session_id,
    'truncated', h.truncated, 'messages', h.messages
  ) order by request.position), '[]'::jsonb)
  from unnest(session_ids) with ordinality request(id, position)
  join public.sessions s on s.id = request.id
    and s.user_id = (select auth.uid()) and s.multichat_room_id is null
  left join public.session_branch_origins o on o.session_id = s.id and o.inferred_group_id is null
  cross join lateral (select least(512, 2304 / greatest(1, cardinality(session_ids))) as size) budget
  cross join lateral (
    select count(*) > budget.size as truncated, coalesce(jsonb_agg(jsonb_build_object(
      'turn', turn_index, 'role', role, 'digest', md5(clean), 'sample', left(clean, 640), 'length', char_length(clean)
    ) order by position) filter (where position <= budget.size), '[]'::jsonb) as messages
    from (
      select row_number() over (order by turn_index, case when role = 'user' then 0 else 1 end, created_at, id) as position,
        turn_index, role, btrim(regexp_replace(lower(normalize(content, NFKC)), '[[:space:]]+', ' ', 'g')) as clean
      from (
        select id, turn_index, role, created_at, content from public.messages
        where session_id = s.id and not is_hidden and is_active_variant and role in ('user', 'assistant')
        order by turn_index, case when role = 'user' then 0 else 1 end, created_at, id
        limit budget.size + 1
      ) prefix
    ) ordered
  ) h
  where cardinality(session_ids) between 2 and 12;
$$;

create function public.group_session_branches_with_origins(session_ids uuid[], origins jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare group_id uuid;
begin
  if origins is null or jsonb_typeof(origins) <> 'array'
     or cardinality(session_ids) > 12 or jsonb_array_length(origins) > 11 then
    raise exception '분기점 선택이 올바르지 않습니다.' using errcode = '22023';
  end if;
  -- This acquires the same account and room locks as native forks and validates ownership.
  group_id := public.group_session_branches(session_ids);
  if exists (
    select 1 from jsonb_to_recordset(origins) p(session_id uuid, parent_session_id uuid, fork_turn integer)
    where p.session_id is null or p.parent_session_id is null or p.fork_turn is null
      or p.session_id = p.parent_session_id or p.session_id = session_ids[1]
      or not (p.session_id = any(session_ids) and p.parent_session_id = any(session_ids))
      or not exists (select 1 from public.messages m where m.session_id = p.parent_session_id
        and m.turn_index = p.fork_turn and not m.is_hidden and m.is_active_variant)
  ) then
    raise exception '분기점 선택이 올바르지 않습니다.' using errcode = '22023';
  end if;

  insert into public.session_branch_origins as existing (session_id, parent_session_id, fork_turn, inferred_group_id)
  select p.session_id, p.parent_session_id, p.fork_turn, group_id
  from jsonb_to_recordset(origins) p(session_id uuid, parent_session_id uuid, fork_turn integer)
  on conflict (session_id) do update set parent_session_id = excluded.parent_session_id,
    fork_turn = excluded.fork_turn, inferred_group_id = excluded.inferred_group_id
  where existing.inferred_group_id is not null;

  if exists (
    with recursive edges as (
      select o.session_id, o.parent_session_id
      from public.session_branch_origins o
      where o.session_id = any(session_ids) and o.parent_session_id = any(session_ids)
        and (o.inferred_group_id is null or o.inferred_group_id = group_id)
    ), walk(start_id, next_id, seen, cyclic) as (
      select e.session_id, e.parent_session_id, array[e.session_id], false from edges e
      union all
      select w.start_id, e.parent_session_id, w.seen || e.session_id, e.session_id = any(w.seen)
      from walk w join edges e on e.session_id = w.next_id where not w.cyclic
    )
    select 1 from walk where cyclic
  ) then
    raise exception '시간선이 순환하도록 연결할 수 없습니다.' using errcode = '22023';
  end if;
  return group_id;
end $$;

-- Preserve the existing read model and make its origins specific to the active group.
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
    select s.id, s.title, m.position, m.is_main, o.parent_session_id, o.fork_turn,
      (select max(turn_index) from public.messages
        where session_id = s.id and not is_hidden and is_active_variant) as last_turn
    from member_ids i join public.sessions s on s.id = i.id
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

revoke all on function public.compare_session_branch_histories(uuid[]),
  public.group_session_branches_with_origins(uuid[], jsonb) from public, anon;
grant execute on function public.compare_session_branch_histories(uuid[]),
  public.group_session_branches_with_origins(uuid[], jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
