-- Lock order matches begin/finish. Keep cancellation distinct from a recoverable save.
set local lock_timeout = '5s';
do $schema$
begin
  if to_regclass('private.message_rows') is null then
    alter table public.messages add column if not exists generation_heartbeat_at timestamptz;
    alter table public.messages add column if not exists generation_cancelled boolean not null default false;
  else
    alter table private.message_rows add column if not exists generation_cancelled boolean not null default false;
  end if;
end $schema$;

create or replace function public.cancel_session_response(target_session uuid, target_message uuid)
returns boolean language plpgsql security invoker set search_path=public set lock_timeout='5s' as $function$
begin
  perform 1 from public.sessions where id=target_session and user_id=(select auth.uid()) for update;
  if not found then raise exception 'Session is inaccessible' using errcode='42501'; end if;
  update private.message_rows set generation_status='interrupted',generation_context_hash=null,generation_cancelled=true
    where session_id=target_session and id=target_message and role='assistant' and generation_status='streaming';
  return found;
end $function$;

CREATE OR REPLACE FUNCTION public.touch_session_response(target_session uuid, target_message uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public'
 SET lock_timeout TO '5s'
AS $function$
begin
 if not exists(select 1 from public.sessions where id=target_session and user_id=(select auth.uid())) then
   raise exception 'Session is inaccessible' using errcode='42501';
 end if;
 update private.message_rows set generation_heartbeat_at=clock_timestamp()
 where id=target_message and session_id=target_session and role='assistant' and generation_status='streaming'
   and (generation_heartbeat_at is null or generation_heartbeat_at>=clock_timestamp()-interval '2 minutes');
 return found;
end $function$
;

CREATE OR REPLACE FUNCTION public.recover_expired_session_responses(target_session uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
 SET lock_timeout TO '5s'
AS $function$
declare changed integer;
begin
 perform 1 from public.sessions where id=target_session and user_id=(select auth.uid()) for update;
 if not found then raise exception 'Session is inaccessible' using errcode='42501'; end if;
 update private.message_rows set generation_status='interrupted',generation_context_hash=null
 where session_id=target_session and generation_status='streaming'
   and ((generation_heartbeat_at is not null and generation_heartbeat_at<clock_timestamp()-interval '2 minutes')
     or (generation_heartbeat_at is null and created_at<clock_timestamp()-interval '2 minutes'));
 get diagnostics changed=row_count;
 return changed;
end $function$
;

CREATE OR REPLACE FUNCTION public.finish_session_response(target_session uuid, target_message uuid, response_text text, in_tokens integer, out_tokens integer, response_cost numeric, read_tokens integer, write_tokens integer, target_group uuid DEFAULT NULL::uuid, previous_message uuid DEFAULT NULL::uuid, previous_summary text DEFAULT NULL::text, previous_summary_turn integer DEFAULT NULL::integer, restored_summary text DEFAULT NULL::text, restored_summary_turn integer DEFAULT NULL::integer, restored_versions uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
 SET lock_timeout TO '5s'
AS $function$
declare s public.sessions; m public.messages;
begin
  select * into s from public.sessions where id=target_session and user_id=(select auth.uid()) for update;
  if not found then raise exception 'Session is inaccessible' using errcode='42501'; end if;
  select * into m from public.messages where id=target_message and session_id=target_session and role='assistant' for update;
  if not found then raise exception 'Response is inaccessible' using errcode='42501'; end if;
  if exists(select 1 from private.message_rows where id=target_message and session_id=target_session and generation_cancelled) then
    raise exception 'Response cancelled' using errcode='PT410';
  end if;
  perform 1 from public.messages where session_id=target_session and id<>target_message for share;
  if not m.usage_accounted and m.generation_context_hash is not null
    and m.generation_context_hash is distinct from public.session_response_context_hash(target_session,target_message) then
    update public.messages set content=response_text,input_tokens=greatest(in_tokens,0),output_tokens=greatest(out_tokens,0),cost=greatest(response_cost,0),
      cache_read_tokens=read_tokens,cache_write_tokens=write_tokens,generation_status='interrupted',is_active_variant=false,
      usage_accounted=true,generation_context_hash=null,generation_context_conflict=true where id=target_message returning * into m;
    update public.sessions set total_input_tokens=total_input_tokens+m.input_tokens,total_output_tokens=total_output_tokens+m.output_tokens,
      total_cost=total_cost+m.cost,updated_at=now() where id=target_session;
  end if;
  if not m.usage_accounted then
    if target_group is not null then
      perform public.select_session_variant(target_session,target_group,target_message,previous_message);
    end if;
    update public.messages set content=response_text,input_tokens=greatest(in_tokens,0),
      output_tokens=greatest(out_tokens,0),cost=greatest(response_cost,0),cache_read_tokens=read_tokens,
      cache_write_tokens=write_tokens,generation_status='complete',usage_accounted=true,generation_context_hash=null
    where id=target_message returning * into m;
    update public.sessions set total_input_tokens=total_input_tokens+m.input_tokens,
      total_output_tokens=total_output_tokens+m.output_tokens,total_cost=total_cost+m.cost,updated_at=now()
    where id=target_session;
    -- A different tab's newer memory must never be overwritten by this response.
    if restored_summary is not null and s.summary is not distinct from previous_summary
      and s.summary_last_turn is not distinct from previous_summary_turn then
      if exists(select 1 from unnest(coalesce(restored_versions,'{}')) v
        where not exists(select 1 from public.summary_versions where id=v and session_id=target_session)) then
        raise exception 'Summary selection is inaccessible' using errcode='42501';
      end if;
      update public.summary_versions set is_active=(id=any(coalesce(restored_versions,'{}'))) where session_id=target_session;
      update public.sessions set summary=restored_summary,summary_last_turn=restored_summary_turn where id=target_session;
    end if;
  end if;
  select * into s from public.sessions where id=target_session;
  return jsonb_build_object('message',to_jsonb(m),'session',to_jsonb(s),'contextConflict',m.generation_context_conflict);
end $function$
;

CREATE OR REPLACE FUNCTION public.interrupt_session_response(target_session uuid, target_message uuid, response_text text, target_group uuid DEFAULT NULL::uuid, previous_message uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
 SET lock_timeout TO '5s'
AS $function$
declare s public.sessions; m public.messages; conflict boolean;
begin
 select * into s from public.sessions where id=target_session and user_id=(select auth.uid()) for update;
 if not found then raise exception 'Session is inaccessible' using errcode='42501'; end if;
 select * into m from public.messages where id=target_message and session_id=target_session and role='assistant' for update;
 if not found then raise exception 'Response is inaccessible' using errcode='42501'; end if;
 if m.usage_accounted then return jsonb_build_object('message',to_jsonb(m),'session',to_jsonb(s),'contextConflict',m.generation_context_conflict); end if;
 if exists(select 1 from private.message_rows where id=target_message and session_id=target_session and generation_cancelled) then
    raise exception 'Response cancelled' using errcode='PT410';
  end if;
  perform 1 from public.messages where session_id=target_session and id<>target_message for share;
 if m.generation_status='interrupted' then
   if m.content is distinct from response_text then raise exception 'Interrupted response changed; preserve copy' using errcode='PT409'; end if;
 else
   if m.generation_status<>'streaming' then raise exception 'Response changed' using errcode='PT409'; end if;
   conflict:=m.generation_context_hash is not null and m.generation_context_hash is distinct from public.session_response_context_hash(target_session,target_message);
   update public.messages set content=coalesce(response_text,''),generation_status='interrupted',generation_context_hash=null,
     generation_context_conflict=conflict,is_active_variant=case when conflict then false else is_active_variant end where id=target_message returning * into m;
 end if;
 if target_group is not null and not m.generation_context_conflict then
   perform public.select_session_variant(target_session,target_group,target_message,previous_message);
   select * into m from public.messages where id=target_message;
   select * into s from public.sessions where id=target_session;
 end if;
 return jsonb_build_object('message',to_jsonb(m),'session',to_jsonb(s),'contextConflict',m.generation_context_conflict);
end $function$
;

revoke all on function public.cancel_session_response(uuid,uuid), public.touch_session_response(uuid,uuid) from public, anon;
grant execute on function public.cancel_session_response(uuid,uuid), public.touch_session_response(uuid,uuid) to authenticated;
do $compat$
declare fn regprocedure;
begin
  if to_regclass('private.message_rows') is null then
    for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
      and proname in ('cancel_session_response','touch_session_response','recover_expired_session_responses','finish_session_response','interrupt_session_response')
      and prosrc like '%private.message_rows%'
    loop
      execute replace(pg_get_functiondef(fn),'private.message_rows','public.messages');
    end loop;
  end if;
end $compat$;
