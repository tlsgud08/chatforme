-- Stop a stale editor tab from retrying a conflicting stage save forever.
--
-- A conflicting save_work_editor_stage call used to raise 'Work changed'
-- (40001). Every retry therefore rolled back and wrote an error log; one
-- stale session was observed doing this ~220 times per second, pinning the
-- database CPU. Raising also rolls back any attempt to count the failures,
-- so conflicts now return false instead: the transaction commits, the
-- failure is counted, and no error is logged.
--
-- Limit: 3 conflicts for the same user + work + auth session + exact
-- previous/desired snapshot. The 3rd conflict blocks only that identical
-- stale request for 10 minutes; while blocked it returns false immediately,
-- before any row lock or comparison. Reloading the latest work and saving
-- a corrected (different) snapshot is allowed at once, even in the same
-- session, so a user who hit the conflict is never locked out of saving.
-- A successful save clears its own counter. Other sessions are unaffected.
-- The client maps false to the same "changed in another screen" message.

create schema if not exists private;

create table if not exists private.work_editor_stage_conflict_guard (
  user_id uuid not null,
  work_id uuid not null references public.works(id) on delete cascade,
  session_id uuid not null,
  snapshot_hash text not null,
  conflict_count integer not null default 0 check (conflict_count >= 0),
  blocked_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, work_id, session_id, snapshot_hash)
);

alter table private.work_editor_stage_conflict_guard enable row level security;
revoke all on table private.work_editor_stage_conflict_guard from public, anon, authenticated;

-- Identity comes only from the caller's JWT claims, never from arguments,
-- so an authenticated caller can only ever touch its own guard row.
create or replace function private.stage_save_guard_identity()
returns table (guard_user uuid, guard_session uuid)
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := coalesce(auth.jwt(), '{}'::jsonb);
  session_claim text := claims->>'session_id';
begin
  guard_user := auth.uid();
  guard_session := case
    when session_claim ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then session_claim::uuid
    else '00000000-0000-0000-0000-000000000000'::uuid
  end;
  return next;
end $$;

create or replace function private.stage_save_is_blocked(target_work uuid, target_snapshot_hash text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  identity record;
  guard_blocked_until timestamptz;
begin
  select * into identity from private.stage_save_guard_identity();
  if identity.guard_user is null then return false; end if;

  select blocked_until into guard_blocked_until
    from private.work_editor_stage_conflict_guard
    where user_id = identity.guard_user
      and work_id = target_work
      and session_id = identity.guard_session
      and work_editor_stage_conflict_guard.snapshot_hash = stage_save_is_blocked.target_snapshot_hash;

  if guard_blocked_until is null then return false; end if;
  if guard_blocked_until > now() then return true; end if;

  -- Block expired: start over with a clean counter.
  delete from private.work_editor_stage_conflict_guard
    where user_id = identity.guard_user
      and work_id = target_work
      and session_id = identity.guard_session
      and work_editor_stage_conflict_guard.snapshot_hash = stage_save_is_blocked.target_snapshot_hash;
  return false;
end $$;

create or replace function private.stage_save_record_conflict(target_work uuid, target_snapshot_hash text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  identity record;
begin
  select * into identity from private.stage_save_guard_identity();
  if identity.guard_user is null then return; end if;

  insert into private.work_editor_stage_conflict_guard as guard
    (user_id, work_id, session_id, snapshot_hash, conflict_count, blocked_until, updated_at)
  values (identity.guard_user, target_work, identity.guard_session, target_snapshot_hash, 1, null, now())
  on conflict (user_id, work_id, session_id, snapshot_hash) do update set
    conflict_count = case
      -- Already blocked (concurrent retries that passed the pre-check):
      -- keep the count and never extend the block.
      when guard.blocked_until > now() then guard.conflict_count
      -- Conflicts spaced more than 10 minutes apart start a fresh count.
      when guard.updated_at < now() - interval '10 minutes' then 1
      else guard.conflict_count + 1
    end,
    blocked_until = case
      when guard.blocked_until > now() then guard.blocked_until
      when guard.updated_at < now() - interval '10 minutes' then null
      when guard.conflict_count + 1 >= 3 then now() + interval '10 minutes'
      else null
    end,
    updated_at = now();
end $$;

create or replace function private.stage_save_clear_guard(target_work uuid, target_snapshot_hash text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  identity record;
begin
  select * into identity from private.stage_save_guard_identity();
  if identity.guard_user is null then return; end if;

  delete from private.work_editor_stage_conflict_guard
    where user_id = identity.guard_user
      and work_id = target_work
      and session_id = identity.guard_session
      and work_editor_stage_conflict_guard.snapshot_hash = stage_save_clear_guard.target_snapshot_hash;
end $$;

revoke all on function
  private.stage_save_guard_identity(),
  private.stage_save_is_blocked(uuid, text),
  private.stage_save_record_conflict(uuid, text),
  private.stage_save_clear_guard(uuid, text)
  from public, anon;
-- save_work_editor_stage stays security invoker, so the caller needs execute
-- on the helpers. The private schema is not exposed through the API, and the
-- helpers only act on the caller's own JWT identity.
grant execute on function
  private.stage_save_is_blocked(uuid, text),
  private.stage_save_record_conflict(uuid, text),
  private.stage_save_clear_guard(uuid, text)
  to authenticated;
revoke all on function private.stage_save_guard_identity() from authenticated;

create or replace function public.save_work_editor_stage(target_work uuid, previous jsonb, desired jsonb)
returns boolean language plpgsql security invoker set search_path = public as $$
declare
  stored_config jsonb;
  stored_prompt text;
  old_config jsonb := nullif(previous->'stage_config', 'null'::jsonb);
  new_config jsonb := nullif(desired->'stage_config', 'null'::jsonb);
  old_prompt text := previous->>'stage_main_prompt';
  new_prompt text := desired->>'stage_main_prompt';
  has_row boolean := false;
  -- jsonb text is canonical, so identical snapshots hash identically and
  -- any corrected snapshot hashes differently.
  snapshot_hash text := md5(coalesce(previous::text, 'null') || E'\n' || coalesce(desired::text, 'null'));
begin
  -- Cheap rejection first: a blocked stale request must not queue on locks.
  if private.stage_save_is_blocked(target_work, snapshot_hash) then
    return false;
  end if;

  perform 1 from public.works where id = target_work and public.can_edit_work(target_work) for update;
  if not found then raise exception 'Work is inaccessible' using errcode = '42501'; end if;

  select config, stage_main_prompt, true
    into stored_config, stored_prompt, has_row
    from public.work_stage_configs
    where work_id = target_work
    for update;

  if not has_row then
    stored_config := null;
    stored_prompt := null;
  end if;

  if (stored_config is distinct from old_config or stored_prompt is distinct from old_prompt)
    and (stored_config is distinct from new_config or stored_prompt is distinct from new_prompt)
  then
    -- Return false instead of raising so the conflict count commits and no
    -- rollback/error-log storm can build up.
    perform private.stage_save_record_conflict(target_work, snapshot_hash);
    return false;
  end if;

  begin
    perform public.save_work_editor_v2(
      target_work,
      previous - 'stage_config' - 'stage_main_prompt',
      desired - 'stage_config' - 'stage_main_prompt'
    );
  exception when sqlstate '40001' then
    -- Non-stage fields changed underneath us: same counted, quiet refusal.
    -- The subtransaction rollback undoes the partial save, not the count.
    perform private.stage_save_record_conflict(target_work, snapshot_hash);
    return false;
  end;

  if stored_config is distinct from new_config or stored_prompt is distinct from new_prompt then
    if new_config is null and new_prompt is null then
      delete from public.work_stage_configs where work_id = target_work;
    else
      insert into public.work_stage_configs(work_id, config, stage_main_prompt, updated_at)
      values (target_work, coalesce(new_config, '{}'::jsonb), new_prompt, now())
      on conflict (work_id) do update
        set config = excluded.config,
            stage_main_prompt = excluded.stage_main_prompt,
            updated_at = now();
    end if;
  end if;

  perform private.stage_save_clear_guard(target_work, snapshot_hash);
  return true;
end $$;

revoke all on function public.save_work_editor_stage(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_work_editor_stage(uuid, jsonb, jsonb) to authenticated;
