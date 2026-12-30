-- Unranked personas retain creation order after the explicitly ordered ones.
alter table public.personas add column if not exists sort_order integer;

create or replace function public.reorder_personas(expected_ids uuid[], ordered_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  current_ids uuid[];
begin
  if owner_id is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;

  -- Serialize saves by this owner, then compare against the order the editor saw.
  perform id from public.personas where user_id = owner_id order by id for update;
  select array_agg(id order by sort_order nulls last, created_at, id)
    into current_ids from public.personas where user_id = owner_id;
  if current_ids is null or current_ids is distinct from expected_ids then
    raise exception 'Persona list changed' using errcode = '40001';
  end if;
  if array(select unnest(ordered_ids) order by 1) <> array(select unnest(current_ids) order by 1) then
    raise exception 'Invalid persona list' using errcode = '22023';
  end if;

  update public.personas as p
     set sort_order = item.position::integer
    from unnest(ordered_ids) with ordinality as item(persona_id, position)
   where p.user_id = owner_id and p.id = item.persona_id
     and p.sort_order is distinct from item.position;
end;
$$;

revoke all on function public.reorder_personas(uuid[], uuid[]) from public, anon;
grant execute on function public.reorder_personas(uuid[], uuid[]) to authenticated;
