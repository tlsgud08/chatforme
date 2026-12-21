CREATE OR REPLACE FUNCTION public.bump_message_content_version()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  new.content_version:=old.content_version + case when new.content is distinct from old.content
    or new.is_active_variant is distinct from old.is_active_variant
    or new.is_hidden is distinct from old.is_hidden then 1 else 0 end;
  return new;
end $function$
;
create schema private; create role authenticated; create role anon; create role service_role;
grant usage on schema private to authenticated;
create table sessions(id uuid primary key,user_id uuid);
create table session_branch_origins(session_id uuid,parent_session_id uuid);
create table multichat_rooms(id uuid);
create table messages(id uuid default gen_random_uuid(),session_id uuid,role text,content text default ''::text,turn_index integer default 0,input_tokens integer default 0,output_tokens integer default 0,is_summarized boolean default false,created_at timestamptz default now(),is_hidden boolean default false,cost numeric default 0,cache_read_tokens integer default 0,cache_write_tokens integer default 0,reroll_group_id uuid,reroll_index integer default 1,is_active_variant boolean default true,generation_status text default 'complete'::text,command_id uuid,command_name text,command_prompt text,legacy_turn_conflict boolean default false,usage_accounted boolean default false,content_version integer default 0,generation_context_hash text,generation_context_conflict boolean default false,generation_heartbeat_at timestamptz,author_persona_id uuid,author_persona_name text,primary key(id),foreign key(session_id) references sessions on delete cascade);
create index messages_order on messages(session_id,turn_index,created_at,id);
grant select,insert,update,delete on messages to authenticated;
alter table messages enable row level security;
create policy own on messages to authenticated using(session_id<>'00000000-0000-0000-0000-000000000003');
create trigger bump_message_content_version before update on messages for each row execute function public.bump_message_content_version();
create function private.branch_session_at_message_with_archives(uuid,uuid,uuid,integer) returns uuid language plpgsql security definer as $$
declare m public.messages; target public.messages; copied public.messages;
begin
 for m in select * from public.messages where session_id=$1 loop
 copied:=jsonb_populate_record(null::public.messages,to_jsonb(m)||jsonb_build_object('id',gen_random_uuid(),'session_id',$3));
 insert into public.messages select (copied).*;
 end loop; return $3;
end $$;
CREATE OR REPLACE FUNCTION public.multichat_mirror_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 insert into public.messages(id,session_id,role,content,turn_index,reroll_index,is_active_variant,generation_status,input_tokens,output_tokens,cost,cache_read_tokens,cache_write_tokens,created_at,usage_accounted)
 values(new.id,new.room_id,new.role,new.content,new.round_number,new.reroll_index+1,new.is_active_variant,new.generation_status,new.input_tokens,new.output_tokens,new.cost,coalesce(new.cache_read_tokens,0),coalesce(new.cache_write_tokens,0),new.created_at,new.generation_status='complete')
 on conflict(id) do update set content=excluded.content,is_active_variant=excluded.is_active_variant,generation_status=excluded.generation_status,input_tokens=excluded.input_tokens,output_tokens=excluded.output_tokens,cost=excluded.cost,cache_read_tokens=excluded.cache_read_tokens,cache_write_tokens=excluded.cache_write_tokens,usage_accounted=excluded.usage_accounted;
 return new;
end $function$
;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
grant usage on schema auth to authenticated;
alter table sessions add column summary text default 'memory',add column summary_last_turn integer default 480;
grant select on sessions to authenticated;
create table session_persona_deaths(session_id uuid);
grant select on session_persona_deaths to authenticated;
create function public.is_multichat_member(uuid) returns boolean language sql as $$ select false $$;
create function session_response_context_hash(uuid) returns text language sql as $$select 'hash'::text$$;
create function session_persona_turn_context(uuid) returns integer language sql as $$select 0$$;
create function session_persona_death_context(uuid) returns integer language sql as $$select 0$$;
create function session_persona_archive_context(uuid,boolean) returns integer language sql as $$select 0$$;
CREATE OR REPLACE FUNCTION public.session_generation_context(target_session uuid, after_summary integer DEFAULT 0, keyword_turns integer DEFAULT 0, reroll boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare result jsonb; memory text; cutoff integer;
begin
  select summary,summary_last_turn into memory,cutoff from public.sessions
    where id=target_session and user_id=(select auth.uid());
  if not found then raise exception 'Session is inaccessible' using errcode='42501'; end if;
  with positioned as (
    select m as message,
      count(*) filter(where role='user' and not is_hidden and is_active_variant)
        over(order by turn_index,case when role='user' then 0 else 1 end,created_at,id) as position,
      count(*) filter(where role='user' and not is_hidden and is_active_variant) over() as total_user_turns
    from public.messages m where session_id=target_session
  )
  select jsonb_agg(case when (p.message).is_active_variant and (reroll or (p.message).is_hidden or p.position>cutoff
      or ((p.message).role='user' and p.position>p.total_user_turns-greatest(keyword_turns,1))) then to_jsonb(p.message)
    else jsonb_build_object('id',(p.message).id,'session_id',(p.message).session_id,'role',(p.message).role,'content','',
      'turn_index',(p.message).turn_index,'is_hidden',(p.message).is_hidden,'is_active_variant',(p.message).is_active_variant,
      'reroll_group_id',(p.message).reroll_group_id,'reroll_index',(p.message).reroll_index,'created_at',(p.message).created_at,
      'input_tokens',(p.message).input_tokens,'output_tokens',(p.message).output_tokens,'cost',(p.message).cost,
      'cache_read_tokens',(p.message).cache_read_tokens,'cache_write_tokens',(p.message).cache_write_tokens,
      'is_summarized',(p.message).is_summarized,'generation_status',(p.message).generation_status,
      'command_id',(p.message).command_id,'command_name',(p.message).command_name,'command_prompt',null,
      'content_version',(p.message).content_version,'content_omitted',true) end
    order by (p.message).turn_index,case when (p.message).role='user' then 0 else 1 end,(p.message).created_at,(p.message).id)
  into result from positioned p;
  return jsonb_build_object('messages',coalesce(result,'[]'),'summary',memory,'summaryLastTurn',cutoff,
    'contextHash',public.session_response_context_hash(target_session),'personaTurn',public.session_persona_turn_context(target_session))
    || case when exists (select 1 from public.session_persona_deaths d where d.session_id=target_session) then
      jsonb_build_object('personaDeaths',public.session_persona_death_context(target_session),'personaArchives',public.session_persona_archive_context(target_session,true)) else '{}'::jsonb end;
end $function$
;
CREATE OR REPLACE FUNCTION public.session_message_page(target_session uuid, before_turn integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare cutoff integer; more boolean; result jsonb;
begin
  if not exists(select 1 from public.sessions where id=target_session and user_id=(select auth.uid())) then
    raise exception 'Session is inaccessible' using errcode='42501'; end if;
  select count(*)>10 into more from (select 1 from public.messages where session_id=target_session and role='user'
    and not is_hidden and is_active_variant and (before_turn is null or turn_index<before_turn)
    order by turn_index desc,created_at desc,id desc limit 11) q;
  if more then
    select min(turn_index) into cutoff from (select turn_index from public.messages where session_id=target_session and role='user'
      and not is_hidden and is_active_variant and (before_turn is null or turn_index<before_turn)
      order by turn_index desc,created_at desc,id desc limit 10) q;
  end if;
  select jsonb_agg(to_jsonb(m) order by turn_index,case when role='user' then 0 else 1 end,created_at,id)
  into result from public.messages m where session_id=target_session
    and (cutoff is null or turn_index>=cutoff) and (before_turn is null or turn_index<before_turn);
  return jsonb_build_object('messages',coalesce(result,'[]'),'hasOlder',more,'oldestTurn',cutoff,
    'totalUserTurns',(select count(*) from public.messages where session_id=target_session and role='user' and not is_hidden and is_active_variant));
end $function$
;
