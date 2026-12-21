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
create index messages_order on messages(session_id,turn_index);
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
