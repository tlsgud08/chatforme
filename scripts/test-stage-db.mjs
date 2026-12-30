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
const ownerSession = '30000000-0000-0000-0000-000000000001';

const query = async (sql, params = []) => (await db.query(sql, params)).rows;
async function login(id, sessionId = ownerSession) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id ?? '']);
  await db.query("select set_config('request.jwt.claims', $1, false)",
    [id ? JSON.stringify({ sub: id, session_id: sessionId }) : '']);
  await db.exec(id ? 'set role authenticated' : 'set role anon');
}

try {
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.email() returns text language sql stable as $$select 'fixture@example.test'::text$$;
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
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
  // The conflict-guard migration replaces save_work_editor_stage, so re-run it
  // afterwards to restore the guarded function (and prove it is idempotent).
  await db.exec(readFileSync(new URL('20261228000000_stage_mode.sql', dir), 'utf8'));
  await db.exec(readFileSync(new URL('20261229010000_stage_save_conflict_guard.sql', dir), 'utf8'));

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

  // Order belongs to the account, independently of the selected or default persona.
  const [a, b, c, other] = [1, 2, 3, 4].map(n => '40000000-0000-0000-0000-00000000000' + n);
  await query("insert into personas(id, user_id, name, is_default) values ($1,$3,'A',true),($2,$3,'B',false)", [a,b,owner]);
  const reorder = (before, after) => query('select reorder_personas($1::uuid[], $2::uuid[])', [before, after]);
  const readOrder = async () => (await query('select id, is_default from personas where user_id=$1 order by sort_order nulls last, created_at, id', [owner]));
  await reorder([a,b], [b,a]);
  await query("insert into personas(id, user_id, name) values ($1,$2,'C')", [c,owner]);
  await assert.rejects(reorder([a,b], [a,b]), /Persona list changed/);
  await assert.rejects(reorder([b,a,c], [a,c,c]), /Invalid persona list/);
  await assert.rejects(reorder([b,a,c], [b,c]), /Invalid persona list/);
  await login(viewer);
  await query("insert into personas(id, user_id, name) values ($1,$2,'Other')", [other,viewer]);
  await assert.rejects(reorder([b,a,c], [a,b,c]), /Persona list changed/);
  await login(owner);
  await assert.rejects(reorder([b,a,c], [other,a,c]), /Invalid persona list/);
  assert.deepEqual(await readOrder(), [
    { id: b, is_default: false }, { id: a, is_default: true }, { id: c, is_default: false },
  ]);
  await reorder([b,a,c], [c,a,b]);
  assert.deepEqual((await readOrder()).map(row => row.id), [c,a,b]);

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
  // Conflicts return false (no rollback) so the server can count repeats.
  assert.equal((await query('select save_work_editor_stage($1,$2,$3) v', [publicWork, before, conflicting]))[0].v, false,
    'first conflict returns false instead of raising');

  // Save private work stage config too
  const privBefore = await snap(privateWork);
  const privDesired = structuredClone(privBefore);
  privDesired.stage_config = { version: 1, enabled: true };
  await query('select save_work_editor_stage($1,$2,$3)', [privateWork, privBefore, privDesired]);

  // 2b. Conflict guard: 3 identical stale conflicts block only that exact
  // snapshot for 10 minutes; a corrected save is allowed immediately.
  assert.equal((await query('select save_work_editor_stage($1,$2,$3) v', [publicWork, before, conflicting]))[0].v, false,
    'second identical conflict returns false');
  assert.equal((await query('select save_work_editor_stage($1,$2,$3) v', [publicWork, before, conflicting]))[0].v, false,
    'third identical conflict returns false and starts the block');
  assert.equal((await query('select save_work_editor_stage($1,$2,$3) v', [publicWork, before, conflicting]))[0].v, false,
    'the identical stale request stays quietly refused while blocked');

  await assert.rejects(
    db.query('select * from private.work_editor_stage_conflict_guard'),
    /permission denied/,
    'clients cannot read the guard table directly',
  );

  // Same session, but a corrected snapshot against the latest work: allowed
  // at once, so hitting the limit never locks the user out of saving.
  const nextDesired = structuredClone(desired);
  nextDesired.stage_main_prompt = '정상 저장 프롬프트';
  assert.equal((await query('select save_work_editor_stage($1,$2,$3) v', [publicWork, desired, nextDesired]))[0].v, true,
    'a corrected save from the same session succeeds immediately');
  desired.stage_main_prompt = '정상 저장 프롬프트';

  // The stale snapshot is still blocked, and only it carries the count.
  assert.equal((await query('select save_work_editor_stage($1,$2,$3) v', [publicWork, before, conflicting]))[0].v, false,
    'the stale snapshot remains refused after the corrected save');
  await db.exec('reset role');
  const guardRows = await query(
    'select conflict_count, blocked_until > now() as blocked from private.work_editor_stage_conflict_guard where work_id=$1 and session_id=$2',
    [publicWork, ownerSession],
  );
  assert.deepEqual(guardRows, [{ conflict_count: 3, blocked: true }]);
  await login(owner, ownerSession);

  // 3. RLS checks for another authenticated user
  await login(viewer);
  const publicRows = await query('select work_id, stage_main_prompt from work_stage_configs where work_id=$1', [publicWork]);
  assert.equal(publicRows.length, 1, 'public work stage config is readable by players');
  assert.equal(publicRows[0].stage_main_prompt, '정상 저장 프롬프트');

  const privateRows = await query('select work_id from work_stage_configs where work_id=$1', [privateWork]);
  assert.equal(privateRows.length, 0, 'private work stage config is hidden from strangers');

  await assert.rejects(
    db.query('select save_work_editor_stage($1,$2,$3)', [publicWork, desired, conflicting]),
    /inaccessible/,
  );

  console.log('Cinema Mode DB: persona ordering, migration idempotency, session columns, atomic save RPC, replay/conflict guard (3 conflicts, 10-minute stale-snapshot block, corrected save allowed), and RLS passed.');
} finally {
  await db.close();
}
