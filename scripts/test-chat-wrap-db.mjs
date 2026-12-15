import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const migration = readdirSync(migrations).find(name => name.endsWith('_chat_wrap_preferences.sql'));
assert.ok(migration);
const db = new PGlite();
const host = '10000000-0000-0000-0000-000000000001';
const guest = '10000000-0000-0000-0000-000000000002';
const outsider = '10000000-0000-0000-0000-000000000003';
const room = '20000000-0000-0000-0000-000000000001';

try {
  await db.exec(`
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create table public.profiles (id uuid primary key);
    create table public.sessions (id uuid primary key, user_id uuid, guest_id uuid, multichat_room_id uuid);
    create table public.multichat_members (room_id uuid, user_id uuid, primary key(room_id,user_id));
    alter table public.sessions enable row level security;
    grant select on public.sessions to authenticated;
    create policy session_members on public.sessions for select to authenticated
      using ((select auth.uid()) in (user_id, guest_id));
    insert into public.profiles values ('${host}'), ('${guest}'), ('${outsider}');
    insert into public.sessions values ('${room}', '${host}', '${guest}');
  `);
  // Supabase already provides the anon role used by the migration.
  await db.exec('create role anon');
  await db.exec(readFileSync(new URL(migration, migrations), 'utf8'));

  const write = (user, session, readable) => db.query(`
    insert into public.chat_wrap_preferences values ($1, $2, $3)
    on conflict (user_id, session_id) do update set readable = excluded.readable
  `, [user, session, readable]);
  const read = () => db.query('select session_id, readable from public.chat_wrap_preferences order by session_id nulls first');
  const asUser = async (user) => {
    await db.exec('set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
  };
  await asUser(host);
  await write(host, null, false);
  await write(host, null, true);
  await write(host, room, false);
  assert.deepEqual((await read()).rows, [{session_id: null, readable: true}, {session_id: room, readable: false}]);
  await asUser(guest);
  assert.equal((await read()).rows.length, 0);
  await assert.rejects(write(host, room, true), /row-level security/);
  await write(guest, room, true);
  await db.query('delete from public.chat_wrap_preferences where session_id = $1', [room]);
  assert.equal((await read()).rows.length, 0);
  await asUser(outsider);
  await assert.rejects(write(outsider, room, true), /row-level security/);
  await asUser(host);
  assert.equal((await read()).rows.length, 2);
  await db.exec('reset role');
  await db.query('delete from public.sessions where id = $1', [room]);
  assert.deepEqual((await read()).rows, [{session_id: null, readable: true}]);

  // Existing effective values are frozen; new rooms take the current default.
  const oldRoom = '20000000-0000-0000-0000-000000000002';
  const newRoom = '20000000-0000-0000-0000-000000000003';
  const sharedSession = '20000000-0000-0000-0000-000000000004';
  const multiRoom = '30000000-0000-0000-0000-000000000001';
  await db.query('insert into public.sessions (id,user_id) values ($1,$2)', [oldRoom,host]);
  const snapshot = readdirSync(migrations).find(name => name.endsWith('_chat_wrap_snapshot.sql'));
  assert.ok(snapshot);
  await db.exec(readFileSync(new URL(snapshot,migrations), 'utf8'));
  await asUser(host);
  assert.deepEqual((await read()).rows, [{session_id:null,readable:true},{session_id:oldRoom,readable:true}]);
  await write(host,null,false);
  await db.exec('reset role');
  await db.query('insert into public.sessions (id,user_id) values ($1,$2)', [newRoom,host]);
  await db.query('insert into public.sessions (id,user_id,multichat_room_id) values ($1,$2,$3)', [sharedSession,host,multiRoom]);
  await asUser(host);
  assert.deepEqual((await read()).rows, [
    {session_id:null,readable:false},{session_id:oldRoom,readable:true},
    {session_id:newRoom,readable:false},{session_id:sharedSession,readable:false}
  ]);
  await write(host,newRoom,true);
  await write(host,null,true);
  assert.equal((await read()).rows.find(row=>row.session_id===newRoom).readable,true);
  assert.equal((await read()).rows.find(row=>row.session_id===sharedSession).readable,false);
  await asUser(guest);
  await write(guest,null,false);
  await db.exec('reset role');
  await db.query('insert into public.multichat_members values ($1,$2)', [multiRoom,guest]);
  await asUser(guest);
  assert.deepEqual((await read()).rows,[{session_id:null,readable:false},{session_id:sharedSession,readable:false}]);
  await write(guest,null,true);
  assert.equal((await read()).rows.find(row=>row.session_id===sharedSession).readable,false);
  await db.exec('reset role');
  await db.exec('set role anon');
  await assert.rejects(read(), /permission denied/);
  console.log('Chat wrap: account default, per-participant settings, creation snapshots, global changes, RLS and room deletion OK');
} finally {
  await db.close();
}
