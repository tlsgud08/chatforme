-- Emergency reversal for this exact migration, before subsequent schema changes.
-- Requires an exclusive lock. Reconstruct every live message, including later edits.
begin;
set local lock_timeout='2s';
set local search_path=public,pg_catalog;
lock table private.message_rows in access exclusive mode;
drop function public.read_session_transcript(uuid,integer,integer);
drop view public.messages;
drop trigger store_transcript on private.message_rows;
drop trigger a_guard_transcript on private.message_rows;
drop trigger collect_transcript on private.message_rows;
alter table private.message_rows disable trigger user;
do $$
declare expected bigint; restored bigint;
begin
 select count(*) into expected from private.message_rows where body_id is not null;
 update private.message_rows m set content=b.body,body_id=null from private.transcript_bodies b where b.id=m.body_id;
 get diagnostics restored=row_count;
 if restored<>expected then raise exception 'Missing transcript bodies'; end if;
end $$;
alter table private.message_rows enable trigger user;
drop policy readable_body on private.transcript_bodies;
alter table private.message_rows drop column body_id;
alter table private.message_rows rename to messages;
alter table private.messages set schema public;
do $$
declare item record;
begin
 for item in select ddl from private.transcript_restore_ddl loop execute item.ddl; end loop;
 if exists(select from pg_extension where extname='pg_cron') then
  perform cron.unschedule('inuchat-unused-transcripts');
 end if;
end $$;
drop function private.write_transcript(),private.guard_transcript_ref(),private.store_transcript(),
 private.collect_transcript(),private.intern_body(uuid,text),private.sweep_transcripts(),
 private.queue_transcripts(),private.backfill_transcripts(integer);
drop table private.transcript_pending,private.transcript_bodies,private.transcript_restore_ddl;
notify pgrst,'reload schema';
commit;
