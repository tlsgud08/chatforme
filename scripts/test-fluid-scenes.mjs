import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const red = { main:'#141414', mainText:'#ffffff', accent:'#cc5577', accentText:'#ffffff' };
const blue = { ...red, main:'#151530' };
const light = { ...red, main:'#eeeeee' };
try {
  const { scenePaletteResolver } = await server.ssrLoadModule('/src/lib/scenePalette.ts');
  const theme = (name, dark_colors) => ({ id:name, name, work_id:'w', dark_colors, light_colors:light });
  const catalog = [theme(' A ',red), theme('B',blue)];
  const dark = scenePaletteResolver({}, catalog, 'dark', false);
  assert.equal(dark('{{theme::A:낮}}'),red);
  assert.equal(dark('{{theme::A}}{{theme::B}}{{theme::unknown}}'),blue);
  assert.equal(dark('{{theme::A}}{{theme::keep}}'),null);
  assert.equal(scenePaletteResolver({theme_day_night_enabled:true},[theme('A',red),theme('B',blue)],'light',false)('{{theme::A:밤}}'),red);
  for (const theme_override of ['custom','builtin'])
    assert.equal(scenePaletteResolver({theme_override},catalog,'dark',false),null);
} finally { await server.close(); }

const db = new PGlite();
const user='00000000-0000-0000-0000-000000000001', work='00000000-0000-0000-0000-000000000002', room='00000000-0000-0000-0000-000000000003';
try {
  await db.exec(`
    create schema scene_sharing; create schema auth;
    create function auth.uid() returns uuid language sql as $$select '${user}'::uuid$$;
    create table sessions(id uuid,user_id uuid,work_id uuid,title text,multichat_room_id uuid,work_combination_enabled boolean,combined_work_ids uuid[]);
    create table works(id uuid,creator_id uuid,visibility text,thumbnail_url text,title text);
    create table themes(id uuid default gen_random_uuid(), name text, work_id uuid, owner_id uuid, work_shared boolean, day_night_enabled boolean, dark_colors jsonb,light_colors jsonb);
    create table messages(id uuid default gen_random_uuid(),session_id uuid, turn_index integer,role text,created_at timestamptz default now(),content text,generation_status text default 'complete',is_hidden boolean default false,is_active_variant boolean default true);
    insert into sessions values('${room}','${user}','${work}','test',null,false,'{}');
    insert into works values('${work}','${user}','public',null,'work');
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261207001000_fluid_scene_shares.sql',import.meta.url),'utf8'));
  for(const [name,palette] of [[' A ',red],['B',blue]])
    await db.query('insert into themes(name,work_id,owner_id,work_shared, dark_colors,light_colors) values($1,$2,$3,true,$4,$5)',[name,work,user,palette,light]);
  for(const row of [[1,'user','secret1'],[1,'assistant','before {{theme::A:낮}}'],[2,'user','secret2 {{theme::B}}'],[2,'assistant','keep {{theme::B}}{{theme::keep}}'],[3,'assistant','next {{theme::B}}{{theme::invalid}}']])
    await db.query('insert into messages(session_id,turn_index,role,content) values ($1,$2,$3,$4)',[room,...row]);
  await db.query(`insert into messages(session_id,turn_index,role,content,generation_status,is_active_variant) values ($1,1,'assistant','interrupted {{theme::B}}','interrupted',true),($1,1,'assistant','inactive {{theme::B}}','complete',false)`,[room]);
  const result = (await db.query('select scene_sharing.prepare($1,2,2,true) as value',[room])).rows[0].value;
  assert.deepEqual(result.scene.messages.map(m=>m.palette),[red,red,blue]);
  assert.deepEqual(result.scene.messages.map(m=>m.text),[null,'keep','next']);
  assert.ok(!JSON.stringify(result.scene).includes('secret'));
  assert.ok(!JSON.stringify(result.scene).includes('{{theme'));
} finally { await db.close(); }
console.log('Fluid tag resolution and dark shared-scene range, inheritance and redaction passed.');
