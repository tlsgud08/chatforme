import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const dir = new URL('../supabase/migrations/', import.meta.url);
const owner = '00000000-0000-0000-0000-000000000001';
const viewer = '00000000-0000-0000-0000-000000000002';
const privateWork = '10000000-0000-0000-0000-000000000001';
const publicWork = '10000000-0000-0000-0000-000000000002';
const room = '20000000-0000-0000-0000-000000000001';

const query = async (sql, params = []) => (await db.query(sql, params)).rows;
async function login(id) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id ?? '']);
  await db.exec(id ? 'set role authenticated' : 'set role anon');
}

try {
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.email() returns text language sql stable as $$select 'fixture@example.test'::text$$;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  `);

  for (const file of readdirSync(dir).filter(n => /^00\d\d_/.test(n)).sort()) {
    if (file.startsWith('0012_') || file.startsWith('0032_')) continue;
    let source = readFileSync(new URL(file, dir), 'utf8');
    if (file.startsWith('0003_follows') || file.startsWith('0008_')) source = source.split('insert into storage.buckets')[0];
    source = source.replace(/create extension if not exists pgcrypto;/gi, '');
    source = source.replace(/do \$\$ begin alter publication[\s\S]*?end \$\$;/gi, '');
    await db.exec(source);
  }
  for (const file of readdirSync(dir).filter(n => n.startsWith('2026')).sort()) {
    await db.exec(readFileSync(new URL(file, dir), 'utf8'));
  }
  // Idempotency check: re-running Stage Mode migration should succeed cleanly.
  await db.exec(readFileSync(new URL('20261228000000_stage_mode.sql', dir), 'utf8'));

  await db.exec(`
    grant usage on schema public, auth to anon, authenticated;
    grant select, insert, update, delete on all tables in schema public to anon, authenticated;
    insert into auth.users(id, email) values ('${owner}', 'owner@test'), ('${viewer}', 'viewer@test');
    insert into works(id, creator_id, title, visibility, main_prompt)
      values ('${privateWork}', '${owner}', 'Private Work', 'private', 'base'),
             ('${publicWork}', '${owner}', 'Public Work', 'public', 'base');
    insert into sessions(id, user_id, work_id) values ('${room}', '${owner}', '${privateWork}');
  `);

  await login(owner);

  // 1. Session preference columns & constraints
  assert.deepEqual(
    await query('select stage_mode, stage_cut_mode, stage_breathing_enabled from sessions where id=$1', [room]),
    [{ stage_mode: null, stage_cut_mode: null, stage_breathing_enabled: null }],
  );
  await query("update sessions set stage_mode='stage', stage_cut_mode='sentence', stage_breathing_enabled=false where id=$1", [room]);
  await assert.rejects(
    db.query("update sessions set stage_mode='invalid' where id=$1", [room]),
    /check constraint/,
  );

  // 2. save_work_editor_stage atomic save, replay idempotency, conflict detection
  const snap = async (workId) => {
    const base = (await query('select work_editor_snapshot($1) v', [workId]))[0].v;
    return { ...base, prompt_parts: null, detailed_description: '', stage_config: null, stage_main_prompt: null };
  };

  const before = await snap(publicWork);
  const desired = structuredClone(before);
  desired.stage_config = {
    version: 1,
    enabled: true,
    default_mode: 'stage',
    characters: [{ id: 'c1', name: '루시', full_name: '루시 하퍼트' }],
  };
  desired.stage_main_prompt = '공통\n\n스테이지 전용';

  assert.equal((await query('select save_work_editor_stage($1,$2,$3) v', [publicWork, before, desired]))[0].v, true);
  assert.equal((await query('select save_work_editor_stage($1,$2,$3) v', [publicWork, before, desired]))[0].v, true, 'lost-ack replay succeeds');

  const conflicting = structuredClone(desired);
  conflicting.stage_main_prompt = '충돌 프롬프트';
  await assert.rejects(
    db.query('select save_work_editor_stage($1,$2,$3)', [publicWork, before, conflicting]),
    /Work changed/,
  );

  // Save private work stage config too
  const privBefore = await snap(privateWork);
  const privDesired = structuredClone(privBefore);
  privDesired.stage_config = { version: 1, enabled: true };
  await query('select save_work_editor_stage($1,$2,$3)', [privateWork, privBefore, privDesired]);

  // 3. RLS checks for another authenticated user
  await login(viewer);
  const publicRows = await query('select work_id, stage_main_prompt from work_stage_configs where work_id=$1', [publicWork]);
  assert.equal(publicRows.length, 1, 'public work stage config is readable by players');
  assert.equal(publicRows[0].stage_main_prompt, '공통\n\n스테이지 전용');

  const privateRows = await query('select work_id from work_stage_configs where work_id=$1', [privateWork]);
  assert.equal(privateRows.length, 0, 'private work stage config is hidden from strangers');

  await assert.rejects(
    db.query('select save_work_editor_stage($1,$2,$3)', [publicWork, desired, conflicting]),
    /inaccessible/,
  );

  console.log('Stage Mode DB: migration idempotency, session columns, atomic save RPC, replay/conflict checks, and RLS passed.');
} finally {
  await db.close();
}
