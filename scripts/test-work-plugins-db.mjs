import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migration = (file) => readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
const db = new PGlite();
const [owner, editor, reader] = Array.from({ length: 3 }, () => crypto.randomUUID());
const [publicWork, privateWork, otherWork] = Array.from({ length: 3 }, () => crypto.randomUUID());
const [source, workCopy, privatePlugin, otherCopy] = Array.from({ length: 4 }, () => crypto.randomUUID());

async function login(user) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
  await db.exec('set role authenticated');
}

const insert = (id, ownerId, workId, copiedFromId = null) =>
  db.query('insert into plugins(id, owner_id, name, prompt, work_id, copied_from_id) values ($1, $2, $3, $4, $5, $6) returning id',
    [id, ownerId, '공통 이름', '전체 본문', workId, copiedFromId]);

try {
  await db.exec(`
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    create table profiles(id uuid primary key);
    create table works(id uuid primary key, creator_id uuid, editor_id uuid, visibility text);
    create table sessions(id uuid primary key);
    create function can_edit_work(work uuid) returns boolean language sql stable security definer as
      $$select exists(select 1 from works where id = work and auth.uid() in (creator_id, editor_id))$$;
    alter table works enable row level security;
    create policy work_read on works for select using (visibility in ('public', 'unlisted') or can_edit_work(id));
    grant usage on schema public, auth to authenticated;
  `);
  await db.exec(migration('0037_session_plugins.sql'));
  await db.exec(migration('20261014165300_unlimited_plugin_prompts.sql'));
  await db.exec(migration('20261014172000_unlimited_plugin_fields.sql'));
  await db.exec(migration('0040_theme_command_integrity.sql').match(/CREATE OR REPLACE FUNCTION public.keep_scoped_asset_identity\(\)[\s\S]+?\$\$;/)[0]);
  await db.exec('grant select, insert, update, delete on all tables in schema public to authenticated');
  await db.query('insert into profiles(id) values ($1), ($2), ($3)', [owner, editor, reader]);
  await db.query("insert into works values ($1, $4, $5, 'public'), ($2, $4, null, 'private'), ($3, $4, null, 'unlisted')",
    [publicWork, privateWork, otherWork, owner, editor]);
  await db.query("insert into plugins(id, owner_id, name, prompt, is_published) values ($1, $2, '공통 이름', '원본', true)", [source, owner]);
  await db.exec(migration('20261205084901_work_plugins.sql'));

  await login(editor);
  await insert(workCopy, editor, publicWork, source);
  await assert.rejects(() => insert(crypto.randomUUID(), editor, publicWork), /plugins_work_name_unique/);
  await assert.rejects(() => insert(crypto.randomUUID(), editor, privateWork), /row-level security/);
  await assert.rejects(() => db.query('update plugins set work_id = null where id = $1', [workCopy]), /scope cannot be changed/);
  await assert.rejects(() => db.query('update plugins set is_published = true where id = $1', [workCopy]), /work_plugin_not_published/);

  await login(owner);
  await insert(privatePlugin, owner, privateWork, source);
  await insert(otherCopy, owner, otherWork, source);
  assert.equal((await db.query("update plugins set prompt = '작품에서 수정' where id = $1 returning id", [workCopy])).rows.length, 1);
  assert.deepEqual((await db.query('select work_id, is_published, prompt from plugins where id = $1', [source])).rows,
    [{ work_id: null, is_published: true, prompt: '원본' }]);

  await login(reader);
  assert.deepEqual((await db.query('select id from plugins')).rows.map(({ id }) => id).sort(), [source, workCopy, otherCopy].sort());
  assert.equal((await db.query('select prompt from plugins where id = $1', [workCopy])).rows[0].prompt, '작품에서 수정');
  assert.equal((await db.query('delete from plugins where id = $1 returning id', [workCopy])).rows.length, 0);
  await assert.rejects(() => insert(crypto.randomUUID(), reader, publicWork), /row-level security/);
  await assert.rejects(() => db.query('insert into plugin_favorites(user_id, plugin_id) values ($1, $2)', [reader, workCopy]), /row-level security/);
  await db.query('insert into plugin_favorites(user_id, plugin_id) values ($1, $2)', [reader, source]);

  await db.exec('reset role');
  await db.query('delete from works where id = $1', [publicWork]);
  assert.equal((await db.query('select id from plugins where id = $1', [workCopy])).rows.length, 0);
  assert.equal((await db.query('select id from plugins where id = $1', [source])).rows.length, 1);
  console.log('Work plugins: legacy data, unique work scope, editor permissions, reader visibility and independent copies passed.');
} finally {
  await db.close();
}
