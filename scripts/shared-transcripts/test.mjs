import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
const exec=s=>db.exec(s)
const rows=async s=>(await db.query(s)).rows
const id=n=>"'00000000-0000-0000-0000-00000000000"+n+"'"
const a=id(1),b=id(2),c=id(3),d=id(4)
const transcript=s=>'select * from public.messages where session_id='+s+' order by turn_index'
try{
await exec(readFileSync(new URL('fixture.sql',import.meta.url),'utf8'))
await exec(`insert into sessions(id,user_id) values(${a},${a}),(${b},${a}),(${c},${c}),(${d},${a});
insert into session_branch_origins values(${b},${a});
insert into messages(session_id,role,content,turn_index)
select sid,case when i%2=0 then 'assistant' else 'user' end,repeat('한글🎨'||i,110),i from generate_series(1,1000) i cross join (values(${a}::uuid),(${b}::uuid)) v(sid)`)
async function bench(label,table="messages"){
 await exec('analyze; set role authenticated')
 for(const limit of [10,1000]){
 const stmt=`explain (analyze,format json,timing off) select md5(string_agg(content,'')) from (select content from ${table} where session_id=${a} order by turn_index limit ${limit}) q`
 const samples=[]
 for(let i=0;i<9;i++) samples.push((await rows(stmt))[0]['QUERY PLAN'][0]['Execution Time'])
 console.log(label,limit,samples.sort((a,b)=>a-b)[4])
 }
 await exec('reset role')
}
await bench('before')
const rpc=(offset)=>`select * from public.read_session_transcript(${a},${offset},500)`
const oldPage=(offset)=>`select * from public.messages where session_id=${a} order by turn_index,created_at,id limit 500 offset ${offset}`
const context=`select session_generation_context(${a})`
const page=`select session_message_page(${a})`
async function timed(label,queries){
 const samples=[]
 for(let i=0;i<8;i++){
  let t=0
  for(const q of queries)t+=(await rows('explain (analyze,format json,timing off) '+q))[0]['QUERY PLAN'][0]['Execution Time']
  if(i)samples.push(t)
 }
 console.log(label,samples.sort((a,b)=>a-b)[3].toFixed(3))
}
await exec("set role authenticated")
const expected=await rows(context)
const expectedPage=await rows(page)
const reroll=await rows(`select session_generation_context(${a},0,0,true)`)
await timed('original export',[0,500,1000].map(oldPage))
await timed('original AI',[context])
await exec("reset role")
const before=await rows(transcript(a))
await exec(`insert into messages(session_id,role,content) values(${id(3)},'assistant',repeat('cold',250))`)
const install=readFileSync(new URL('install.sql',import.meta.url),'utf8')
const marker=install.indexOf('-- Calculate positions')
assert.ok(marker>0)
await exec(install.slice(0,marker)+'commit;')
await exec('select private.queue_transcripts()')
for(let i=0;i<20;i++) await exec('select private.backfill_transcripts()')
assert.deepEqual(await rows(transcript(a)),before)
const count=async(n)=>assert.equal((await rows('select count(*)::int n from private.transcript_bodies'))[0].n,n)
await count(1000)
await bench('after')
await exec('set role authenticated')
await timed('shared AI legacy',[context])
await exec('reset role; begin;'+install.slice(marker))
await exec('set role authenticated')
assert.deepEqual(await rows(context),expected)
assert.deepEqual(await rows(page),expectedPage)
assert.deepEqual(await rows(`select session_generation_context(${a},0,0,true)`),reroll)
assert.deepEqual([...(await rows(rpc(0))),...(await rows(rpc(500)))],before)
assert.deepEqual(await rows(rpc(1000)),[])
await assert.rejects(rows(rpc(0).replace(a,c)),e=>e.code==='42501')
await timed('shared export legacy',[0,500,1000].map(oldPage))
await timed('shared export RPC',[0,500,1000].map(rpc))
await timed('shared AI',[context])
await exec('reset role')
await exec('begin')
const fork=`select private.branch_session_at_message_with_archives(${b},null,${d},1)`
const plan=(await rows('explain (analyze,format json,timing off) '+fork))[0]['QUERY PLAN'][0]
console.log('fork 1000',plan['Execution Time'])
await exec('rollback')
await exec(`select private.branch_session_at_message_with_archives(${b},null,${d},1);
insert into messages(session_id,role,content) values(${c},'assistant',repeat('한글🎨1',110));`)
await count(1001)
await exec('set role authenticated')
assert.deepEqual(await rows(transcript(c)),[])
assert.deepEqual(await rows(transcript(a)),before)
await exec(`update messages set content='edited' where session_id=${a} and turn_index=1;
insert into messages(session_id,role,content,generation_status) values(${a},'assistant',repeat('a',600),'streaming');
update messages set generation_status='complete' where generation_status='streaming';`)
assert.equal((await rows(transcript(d)))[0].content,before[0].content)
assert.equal((await rows(transcript(a)))[1].content_version,1)
await exec(`delete from messages where session_id=${a}; reset role; delete from sessions where id=${b}`)
await count(1001)
await exec(`delete from messages where session_id=${d};
insert into sessions(id,user_id) values(${id(5)},${c});
select private.branch_session_at_message_with_archives(${c},null,${id(5)},1);`)
await count(2)
assert.equal((await rows("select count(*)::int n from private.message_rows where body_id is null"))[0].n,0)
await exec(`update messages set content=repeat('replacement',120) where session_id=${c} and content=repeat('cold',250)`)
await count(3)
assert.equal((await rows("select count(*)::int n from messages where content=repeat('cold',250)"))[0].n,1)
await exec("select private.intern_body(gen_random_uuid(),'orphan'); select private.sweep_transcripts()")
await count(3)
await exec("delete from messages")
await count(0)
await exec('insert into messages(session_id,role,content) values('+c+",'assistant',repeat('restore',110))")
const backup=await rows(transcript(c))
await exec(readFileSync(new URL('restore.sql',import.meta.url),'utf8'))
assert.deepEqual(await rows(transcript(c)),backup)
console.log('PASS 2000 legacy rows, nested branch, RLS, edits, streaming, GC')
}catch(e){console.error(e.message,e.where,e.position); process.exitCode=1}finally{await db.close()}
