-- Inuchat shared transcripts. Run as postgres in staging before scheduling backfill.
begin;
set local lock_timeout='2s';
-- Store only DDL, never transcript text. Keep the pre-install definitions for rollback.
create table private.transcript_restore_ddl as
select pg_get_functiondef(oid) as ddl from pg_proc where prokind='f'
 and pronamespace in ('public'::regnamespace,'private'::regnamespace)
 and proname in ('branch_session_at_message_with_archives','multichat_mirror_message',
 'mutate_session_message','save_generated_summary','touch_session_response',
 'recover_expired_session_responses','guard_session_persona_death','select_session_variant','session_generation_context')
union all select pg_get_triggerdef(oid) from pg_trigger
 where tgrelid='public.messages'::regclass and tgname='bump_message_content_version';
revoke all on private.transcript_restore_ddl from public,anon,authenticated,service_role;
alter table public.messages set schema private;
alter table private.messages rename to message_rows;
revoke truncate,trigger,references on private.message_rows from authenticated,anon;
create table private.transcript_bodies (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null, fingerprint bytea not null, body text not null,
 unique(owner_id,fingerprint)
);
alter table private.message_rows add column body_id uuid references private.transcript_bodies(id),
 add constraint body_storage check(body_id is null or content='') not valid;
create index message_body_refs on private.message_rows(body_id) where body_id is not null;
alter table private.transcript_bodies enable row level security;
revoke all on private.transcript_bodies from public,anon,authenticated;
grant select on private.transcript_bodies to authenticated,service_role;
create policy readable_body on private.transcript_bodies for select to authenticated
 using(exists(select from private.message_rows r where r.body_id=transcript_bodies.id));
-- The invoker writer resolves private.message_rows for backend writes too.
grant usage on schema private to service_role;
do $$ begin
 if not has_schema_privilege('authenticated','private','usage') then raise exception 'Review private schema ACL'; end if;
end $$;
-- Column order/defaults must match the original row type (including branch RPC).
do $$
declare cols text; d record;
begin
 select string_agg(case when attname='content' then
 'case when r.body_id is null then r.content else (select b.body from private.transcript_bodies b where b.id=r.body_id) end as content'
 else format('r.%I',attname) end,', ' order by attnum) into cols
 from pg_attribute where attrelid='private.message_rows'::regclass and attnum>0 and not attisdropped and attname<>'body_id';
 execute 'create view public.messages with (security_invoker=true) as select '||cols||' from private.message_rows r';
 for d in select attname,pg_get_expr(adbin,adrelid) expr from pg_attrdef join pg_attribute
 on attrelid=adrelid and attnum=adnum where adrelid='private.message_rows'::regclass loop
 execute format('alter view public.messages alter column %I set default %s',d.attname,d.expr);
 end loop;
end $$;
revoke all on public.messages from public,anon,authenticated;
grant select,insert,update,delete on public.messages to authenticated,service_role;

-- Private RLS-preserving writer. Use the original caller for row policies.
-- Lock before replacing a snapshot so concurrent edits cannot overwrite newer fields.
create function private.write_transcript() returns trigger language plpgsql
set search_path=pg_catalog,private,public as $$
declare current_row public.messages; stored private.message_rows;
begin
 if tg_op='INSERT' then
  insert into private.message_rows select (new).*,null::uuid returning * into stored;
 else
  select * into current_row from public.messages where id=old.id for update;
  if not found or current_row is distinct from old then
   raise exception 'Concurrent transcript change' using errcode='40001';
  end if;
  if new.id<>old.id or new.session_id<>old.session_id then raise exception 'Cannot reparent a message'; end if;
  update private.message_rows r set
   role=new.role,turn_index=new.turn_index,input_tokens=new.input_tokens,output_tokens=new.output_tokens,
   is_summarized=new.is_summarized,created_at=new.created_at,is_hidden=new.is_hidden,cost=new.cost,
   cache_read_tokens=new.cache_read_tokens,cache_write_tokens=new.cache_write_tokens,
   reroll_group_id=new.reroll_group_id,reroll_index=new.reroll_index,is_active_variant=new.is_active_variant,
   generation_status=new.generation_status,command_id=new.command_id,command_name=new.command_name,
   command_prompt=new.command_prompt,legacy_turn_conflict=new.legacy_turn_conflict,usage_accounted=new.usage_accounted,
   generation_context_hash=new.generation_context_hash,generation_context_conflict=new.generation_context_conflict,
   generation_heartbeat_at=new.generation_heartbeat_at,author_persona_id=new.author_persona_id,
   author_persona_name=new.author_persona_name,
   body_id=case when new.content is not distinct from old.content then r.body_id end,
   content=case when new.content is not distinct from old.content then r.content else new.content end
   where r.id=old.id returning * into stored;
  if not found then return null; end if;
 end if;
 new.content_version:=stored.content_version;
 return new;
end $$;
create trigger transcript_write instead of insert or update on public.messages
 for each row execute function private.write_transcript();

-- Caller cannot attach an arbitrary reference, even with direct SQL access.
create function private.guard_transcript_ref() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if current_user in ('anon','authenticated') and new.body_id is not null
 and (tg_op='INSERT' or new.body_id is distinct from old.body_id or new.session_id<>old.session_id) then
 raise exception 'Invalid body reference' using errcode='42501'; end if;
 return new;
end $$;
create trigger a_guard_transcript before insert or update on private.message_rows
 for each row execute function private.guard_transcript_ref();

create function private.intern_body(owner_key uuid, payload text) returns uuid
language plpgsql security definer set search_path=pg_catalog,private as $$
declare fp bytea:=sha256(convert_to(payload,'UTF8')); result uuid; original text;
begin
 insert into transcript_bodies(owner_id,fingerprint,body) values(owner_key,fp,payload)
 on conflict(owner_id,fingerprint) do nothing returning id into result;
 if result is not null then return result; end if;
 select id,body into result,original from transcript_bodies where owner_id=owner_key and fingerprint=fp for key share;
 if not found or original collate "C" is distinct from payload collate "C" then return null; end if;
 return result;
end $$;
revoke all on function private.intern_body(uuid,text) from public,anon,authenticated;

-- Logical versioning precedes interning. Backfill does not change the logical value.
drop trigger bump_message_content_version on private.message_rows;
create function private.store_transcript() returns trigger language plpgsql security definer
set search_path=pg_catalog,private as $$
declare owner_key uuid; prior text; changed boolean;
begin
 if tg_op='UPDATE' then
  changed:=new.content is distinct from old.content or new.body_id is distinct from old.body_id;
  if changed and old.body_id is not null then
   select body into strict prior from transcript_bodies where id=old.body_id;
   changed:=prior is distinct from new.content;
  end if;
  new.content_version:=old.content_version+case when changed or new.is_active_variant is distinct from old.is_active_variant
   or new.is_hidden is distinct from old.is_hidden then 1 else 0 end;
  if not changed and new.generation_status=old.generation_status and new.body_id is not null then return new; end if;
 end if;
 if new.body_id is null and new.generation_status<>'streaming' and octet_length(new.content)>=512 and not exists(select from public.multichat_rooms where id=new.session_id) then
  select user_id into owner_key from public.sessions where id=new.session_id;
  if owner_key is not null then
   new.body_id:=intern_body(owner_key,new.content);
   if new.body_id is not null then new.content:=''; end if;
  end if;
 end if;
 return new;
end $$;
create trigger store_transcript before insert or update on private.message_rows
 for each row execute function private.store_transcript();

-- Fast deletion with a bounded retry sweep for concurrent last-reference removals.
create function private.collect_transcript() returns trigger language plpgsql security definer
set search_path=pg_catalog,private as $$
begin
 if old.body_id is not null and (tg_op='DELETE' or old.body_id is distinct from new.body_id) then
  delete from transcript_bodies b where b.id=old.body_id
   and not exists(select from message_rows r where r.body_id=b.id)
   and b.id in(select id from transcript_bodies where id=old.body_id for update skip locked);
 end if;
 return null;
end $$;
create trigger collect_transcript after delete or update of body_id on private.message_rows
 for each row execute function private.collect_transcript();

create function private.sweep_transcripts() returns bigint language sql security definer set search_path=pg_catalog,private as $$
 with candidates as (select id from transcript_bodies b where not exists
 (select from message_rows r where r.body_id=b.id) limit 500 for update skip locked),
 removed as (delete from transcript_bodies where id in(select id from candidates) returning id)
 select count(*) from removed
$$;
revoke all on function private.sweep_transcripts() from public,anon,authenticated;

-- Keep existing archive, lock, billing and summary logic. Refuse schema drift.
do $$
declare src text; p regprocedure; meta record;
begin
 p:='private.branch_session_at_message_with_archives(uuid,uuid,uuid,integer)'::regprocedure;
 src:=pg_get_functiondef(p);
 if position('for m in select * from public.messages' in src)=0 or position('insert into public.messages select (copied).*' in src)=0 then
  raise exception 'Review branch RPC before installation';
 end if;
 src:=replace(src,'m public.messages; target','m private.message_rows; target');
 src:=replace(src,'copied public.messages;','copied private.message_rows;');
 src:=replace(src,'for m in select * from public.messages','for m in select * from private.message_rows');
 src:=replace(src,'null::public.messages,to_jsonb(m)','null::private.message_rows,to_jsonb(m)');
 src:=replace(src,'insert into public.messages select (copied).*',$copy$
    -- Cold pre-migration source. Only pay promotion cost once.
    if m.body_id is null and octet_length(m.content)>=512 then
      update private.message_rows set body_id=null where id=m.id and body_id is null returning body_id,content into copied.body_id,copied.content;
    end if;
    insert into private.message_rows select (copied).*$copy$);
 src:=replace(src,'update public.messages set is_summarized','update private.message_rows set is_summarized');
 if src not like '%m private.message_rows; target%' or src not like '%copied private.message_rows;%' or src not like '%null::private.message_rows,to_jsonb(m)%' then
  raise exception 'Branch record mismatch';
 end if;
 execute src;
 p:='public.multichat_mirror_message()'::regprocedure;
 src:=pg_get_functiondef(p);
 if src not like '%insert into public.messages(%' or src not like '%do update set content=excluded.content%' then raise exception 'Review multichat mirror'; end if;
 src:=replace(src,'insert into public.messages(','insert into private.message_rows(');
 execute replace(src,'do update set content=excluded.content','do update set body_id=null,content=excluded.content');
 -- Bypass view materialization for bulk summary flags and streaming heartbeats.
 for meta in select oid,pg_get_functiondef(oid) def from pg_proc
 where pronamespace in ('public'::regnamespace,'private'::regnamespace)
 and prokind='f' and proname in ('mutate_session_message','save_generated_summary','touch_session_response',
 'recover_expired_session_responses','guard_session_persona_death','select_session_variant') loop
  src:=regexp_replace(meta.def,'update public[.]messages( set (is_summarized|generation_heartbeat_at|generation_status)=| m[[:space:]]+set author_persona_id =)','update private.message_rows\1','g');
  if meta.def like '%FUNCTION public.select_session_variant(%' then
   src:=replace(src,'update public.messages set is_active_variant=','update private.message_rows set is_active_variant=');
  end if;
  if src<>meta.def then execute src; end if;
 end loop;
 -- Keep multi-chat mirrors inline, including updates with empty content.
end $$;

-- Build once, drain in small commits, never remove messages. Restrict to sessions
-- with branch history. Recheck content and version while holding row locks.
create table private.transcript_pending(id uuid primary key);
revoke all on private.transcript_pending from public,anon,authenticated;
create function private.queue_transcripts() returns bigint language sql set search_path=pg_catalog,private as $$
 with eligible as (select r.id,count(*) over(partition by s.user_id,sha256(convert_to(r.content,'UTF8'))) copies from message_rows r join public.sessions s on s.id=r.session_id
 where r.body_id is null and octet_length(r.content)>=512 and r.generation_status<>'streaming'
 and s.id in (select session_id from public.session_branch_origins union select parent_session_id from public.session_branch_origins)
 and not exists(select from public.multichat_rooms mc where mc.id=r.session_id)),
 work as (insert into transcript_pending select id from eligible where copies>1
 on conflict do nothing returning id) select count(*) from work
$$;
create function private.backfill_transcripts(batch integer default 100) returns integer
language plpgsql set search_path=pg_catalog,private as $$
declare item record; done integer:=0;
begin
 for item in select p.id,r.content,r.content_version from transcript_pending p
 join message_rows r on r.id=p.id order by p.id limit greatest(1,least(batch,250)) for update of p,r skip locked loop
  update message_rows set body_id=null where id=item.id and body_id is null
    and generation_status<>'streaming' and octet_length(content)>=512;
  if found and not exists(select from public.messages where id=item.id and content_version=item.content_version
     and content collate "C"=item.content collate "C") then raise exception 'Transcript verification failed'; end if;
  delete from transcript_pending where id=item.id;
  done:=done+1;
 end loop;
 if done=0 then
  delete from transcript_pending where id in(select p.id from transcript_pending p
  where not exists(select from message_rows r where r.id=p.id) limit 250);
  get diagnostics done=row_count;
 end if;
 return done;
end $$;
revoke all on function private.queue_transcripts(),private.backfill_transcripts(integer) from public,anon,authenticated;
do $$
begin
 if exists(select from pg_extension where extname='pg_cron') then
  perform cron.schedule('inuchat-unused-transcripts','13 18 * * *','select private.sweep_transcripts()');
 end if;
end $$;
-- FOR UPDATE must keep working on public.messages. Use a separate, bounded
-- read path for full history, with the same owner/member rules as the table.
do $ddl$
declare cols text;
begin
 select string_agg(case when attname='content' then
  'case when r.body_id is null then r.content else b.body end as content'
  else format('r.%I',attname) end,', ' order by attnum) into cols
 from pg_attribute where attrelid='public.messages'::regclass and attnum>0 and not attisdropped;
 execute format($definition$
 create function public.read_session_transcript(target_session uuid, start_at integer default 0, batch_size integer default 500)
 returns setof public.messages language plpgsql stable security definer set search_path=pg_catalog as $rpc$
 begin
  if auth.uid() is null or not (
   exists(select 1 from public.sessions where id=target_session and user_id=auth.uid())
   or public.is_multichat_member(target_session) is true
  ) then raise exception 'Session is inaccessible' using errcode='42501'; end if;
  return query select %s
  from (select * from private.message_rows where session_id=target_session
    order by turn_index,created_at,id limit least(500,greatest(1,batch_size)) offset greatest(start_at,0)) r
  left join private.transcript_bodies b on b.id=r.body_id
  order by r.turn_index,r.created_at,r.id;
 end $rpc$
 $definition$,cols);
end $ddl$;
revoke all on function public.read_session_transcript(uuid,integer,integer) from public,anon;
grant execute on function public.read_session_transcript(uuid,integer,integer) to authenticated;

-- Calculate positions using only metadata. The CASE only fetches bodies
-- for active messages that are actually sent to the model. Keep invoker RLS.
do $$
declare fn regprocedure:='public.session_generation_context(uuid,integer,integer,boolean)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if position('from public.messages m where session_id=target_session' in src)=0
    or position('then to_jsonb(p.message)' in src)=0 then raise exception 'Review generation context RPC'; end if;
 src:=replace(src,'from public.messages m where session_id=target_session',
                  'from private.message_rows m where session_id=target_session');
 execute replace(src,'then to_jsonb(p.message)', $new$then
  case when (p.message).body_id is null then to_jsonb(p.message)-'body_id'
  else (to_jsonb(p.message)-'body_id') || jsonb_build_object('content',
   (select b.body from private.transcript_bodies b where b.id=(p.message).body_id)) end$new$);
end $$;

notify pgrst,'reload schema';
commit;
