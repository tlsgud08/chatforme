import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createServer } from 'vite';
const dir = new URL('../supabase/migrations/', import.meta.url), db = new PGlite();
const a='00000000-0000-0000-0000-000000000001',b='00000000-0000-0000-0000-000000000002',c='00000000-0000-0000-0000-000000000003';
const work='10000000-0000-0000-0000-000000000001',room='20000000-0000-0000-0000-000000000001';
const query=async(sql,args=[]) => (await db.query(sql,args)).rows;
async function login(id){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id??'']);await db.exec(id?'set role authenticated':'set role anon');}
async function rpc(name,args=[]){const row=(await query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) value`,args))[0];return row?.value;}
try{
 await db.exec(`create role authenticated;create role anon;create role service_role;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.email() returns text language sql stable as $$select 'fixture@example.test'::text$$;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');`);
 for(const file of readdirSync(dir).filter(name=>name.endsWith('.sql')).sort()){
  if(file.startsWith('0012_')||file.startsWith('0032_'))continue;
  let source=readFileSync(new URL(file,dir),'utf8');
  if(file.startsWith('0003_follows')||file.startsWith('0008_'))source=source.split('insert into storage.buckets')[0];
  source=source.replace(/create extension if not exists pgcrypto;/gi,'').replace(/do \$\$ begin alter publication[\s\S]*?end \$\$;/gi,'');
  if(file.endsWith('_multichat_shared_experience.sql')) {
   // Production enforces non-null cache counters on the canonical transcript.
   // Keep that stricter schema here so nullable multichat usage cannot hide bugs.
   await db.exec(`alter table messages alter column cache_read_tokens set default 0, alter column cache_read_tokens set not null,
    alter column cache_write_tokens set default 0, alter column cache_write_tokens set not null;
    insert into auth.users(id,email) values('${a}','a@example.test'),('${b}','b@example.test'),('${c}','c@example.test');
    insert into works(id,creator_id,title) values('10000000-0000-0000-0000-000000000009','${a}','Legacy work');
    insert into multichat_rooms(id,work_id,host_user_id,title,model,status,current_round,total_cost) values('20000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000009','${a}','Legacy room','fixture/plain','active',2,0.03);
    insert into multichat_members(room_id,user_id,slot) values('20000000-0000-0000-0000-000000000009','${a}',1);
    insert into multichat_messages(id,room_id,round_number,role,content) values('30000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000009',1,'user','PRESERVED USER'),('40000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000009',1,'assistant','PRESERVED ANSWER');`);
  }
  try{await db.exec(source);}catch(error){throw new Error(file+': '+error.message);}
 }
 await db.exec(`grant usage on schema public,auth to authenticated,anon;grant select,insert,update,delete on all tables in schema public to authenticated;
 insert into auth.users(id,email) values('${a}','a@example.test'),('${b}','b@example.test'),('${c}','c@example.test') on conflict(id) do nothing;
 insert into works(id,creator_id,title,visibility,main_prompt,multichat_prompt) values('${work}','${a}','Main','private','MAIN','MULTI');
 insert into multichat_rooms(id,work_id,host_user_id,title,model) values('${room}','${work}','${a}','Public room','fixture/plain');
 insert into multichat_members(room_id,user_id,slot) values('${room}','${a}',1);
 insert into personas(user_id,name,description,is_default) values('${a}','누리','HOST PERSONA',true),('${b}','소희','GUEST PERSONA',true);`);
 assert.equal((await query("select content from messages where id='40000000-0000-0000-0000-000000000009'"))[0].content,'PRESERVED ANSWER');
 assert.equal(Number((await query("select total_cost from sessions where id='20000000-0000-0000-0000-000000000009'"))[0].total_cost),0.03);
 await db.exec("delete from multichat_rooms where id='20000000-0000-0000-0000-000000000009'");
 await login(c);assert.equal((await query('select id from multichat_rooms where id=$1',[room])).length,1,'outsider sees the room immediately');assert.equal((await query('select id from works where id=$1',[work])).length,1);assert.equal((await query('select id from sessions where id=$1',[room])).length,0);
 await assert.rejects(()=>rpc('set_multichat_billing',[room,'pc1',1,1,1]));
 await login(b);assert.equal(await rpc('join_multichat_room',[room]),room);assert.equal(await rpc('join_multichat_room',[room]),room,'join is idempotent');
 assert.equal((await query('select id from sessions where id=$1',[room])).length,1);
 await login(b);await rpc('rename_multichat',[room,'참여자 이름']);
 assert.equal((await query('select title from multichat_rooms where id=$1',[room]))[0].title,'참여자 이름');
 assert.equal((await query('select title from sessions where id=$1',[room]))[0].title,'참여자 이름');
 await assert.rejects(()=>rpc('rename_multichat',[room,'   ']));await assert.rejects(()=>rpc('rename_multichat',[room,'x'.repeat(61)]));
 await login(a);await rpc('rename_multichat',[room,'  방장 이름  ']);assert.equal((await query('select title from sessions where id=$1',[room]))[0].title,'방장 이름');
 await login(c);await assert.rejects(()=>rpc('rename_multichat',[room,'외부 변경']));
 await login(null);await assert.rejects(()=>rpc('rename_multichat',[room,'비회원 변경']));
 await login(b); await rpc('set_multichat_note',[room,'PC2 NOTE']);await rpc('set_multichat_billing',[room,'alternate',2,3,2]);
 assert.equal((await query('select billing_first_slot from multichat_rooms'))[0].billing_first_slot,2);
 await assert.rejects(()=>rpc('set_multichat_billing',[room,'alternate',0,3,1]));
 await login(a);await rpc('set_multichat_note',[room,'PC1 NOTE']);await rpc('set_multichat_billing',[room,'alternate',2,3,1]);await rpc('start_multichat',[room]);
 assert.deepEqual((await query('select user_note from multichat_members order by slot')).map(row=>row.user_note),['PC1 NOTE','PC2 NOTE']);
 const payers=[a,a,b,b,b,b,a];
 for(let round=1;round<=7;round++){
  await login(a);await rpc('submit_multichat_action',[room,'host '+round,null,null]);
  await login(b);assert.equal((await query('select content from multichat_submissions where round_number=$1',[round])).length,1,'input is visible before the peer submits');
  await rpc('submit_multichat_action',[room,'guest '+round,null,null]);
  const payer=payers[round-1],other=payer===a?b:a;
  await login(other);assert.equal(await rpc('claim_multichat_response',[room,false]),null);
  await login(payer);let ticket=await rpc('claim_multichat_response',[room,false]);assert.equal(ticket.round,round);assert.equal(await rpc('claim_multichat_response',[room,false]),null);
  const cacheUsage=async(id)=>(await query('select cache_read_tokens,cache_write_tokens from messages where id=$1',[id]))[0];
  assert.deepEqual(await cacheUsage(ticket.messageId),{cache_read_tokens:0,cache_write_tokens:0},'new assistant without usage mirrors zero counters');
  assert.equal((await query("select content from messages where session_id=$1 and turn_index=$2 and role='user'",[room,round]))[0].content,`누리(PC1): host ${round}\n\n소희(PC2): guest ${round}`);
  assert.deepEqual((await query("select cache_read_tokens,cache_write_tokens from messages where session_id=$1 and turn_index=$2 and role='user'",[room,round]))[0],{cache_read_tokens:0,cache_write_tokens:0});
  if(round===3){await login(a);await rpc('set_multichat_billing',[room,'pc1',1,1,1]);await login(payer);}
  await rpc('stream_multichat_response',[ticket.messageId,ticket.token,'partial']);
  assert.deepEqual(await cacheUsage(ticket.messageId),{cache_read_tokens:0,cache_write_tokens:0},'streaming updates do not reintroduce null counters');
  if(round===5){
   await rpc('finish_multichat_response',[ticket.messageId,ticket.token,'interrupted',0,0,0,null,null,true]);
   assert.deepEqual(await cacheUsage(ticket.messageId),{cache_read_tokens:0,cache_write_tokens:0});
   assert.equal((await query('select current_round from multichat_rooms'))[0].current_round,round,'interrupted save does not advance the round');
   const retry=await rpc('claim_multichat_response',[room,true]);assert.equal(retry.messageId,ticket.messageId);assert.notEqual(retry.token,ticket.token);ticket=retry;
  }
  await login(other);await assert.rejects(()=>rpc('finish_multichat_response',[ticket.messageId,ticket.token,'forged',1,1,1,null,null,false]));
  const [readTokens,writeTokens]=[[null,null],[2,null],[null,3],[2,3],[0,0],[2,0],[2,0]][round-1];
  await login(payer);await rpc('finish_multichat_response',[ticket.messageId,ticket.token,'answer '+round,10,20,0.01,readTokens,writeTokens,false]);
  assert.deepEqual(await cacheUsage(ticket.messageId),{cache_read_tokens:readTokens??0,cache_write_tokens:writeTokens??0},'missing usage becomes zero and actual usage is retained');
  await rpc('finish_multichat_response',[ticket.messageId,ticket.token,'duplicate',10,20,0.01,2,0,false]);
  assert.equal((await query('select current_round from multichat_rooms'))[0].current_round,round+1);
  assert.equal((await query("select content from messages where id=$1",[ticket.messageId]))[0].content,'answer '+round);
  if(round===3){await login(b);await rpc('set_multichat_billing',[room,'alternate',2,3,2]);}
 }
 await login(b);await assert.rejects(()=>rpc('request_multichat_reroll',[room]));await assert.rejects(()=>rpc('claim_multichat_generation',[room,true]));
 await rpc('set_multichat_billing',[room,'pc2',1,1,1]);
 await login(a);await rpc('request_multichat_reroll',[room]);assert.equal(await rpc('claim_multichat_response',[room,false]),null);
 await login(b);const reroll=await rpc('claim_multichat_response',[room,false]);assert.equal(reroll.round,7);assert.equal(reroll.slot,2);await rpc('finish_multichat_response',[reroll.messageId,reroll.token,'rerolled',3,4,0.02,null,null,false]);
 assert.deepEqual((await query('select cache_read_tokens,cache_write_tokens from messages where id=$1',[reroll.messageId]))[0],{cache_read_tokens:0,cache_write_tokens:0},'reroll completion with no usage mirrors zero counters');
 assert.equal((await query('select current_round from multichat_rooms'))[0].current_round,8);
 assert.equal(Number((await query('select total_cost from sessions where id=$1',[room]))[0].total_cost),0.09);
 await rpc('edit_multichat_item',[room,'assistant',reroll.messageId,'participant edit']);assert.equal((await query('select content from messages where id=$1',[reroll.messageId]))[0].content,'participant edit');
 await login(a);await rpc('edit_multichat_item',[room,'assistant',reroll.messageId,'host edit']);assert.equal((await query('select content from messages where id=$1',[reroll.messageId]))[0].content,'host edit');
 await assert.rejects(()=>rpc('branch_session_at_message',[room,reroll.messageId,'30000000-0000-0000-0000-000000000001',0]),/분기/);
 await login(b);const party=(await query('insert into multichat_party_messages(room_id,sender_user_id,content) values($1,$2,$3) returning id',[room,b,'HUMAN ONLY']))[0];
 assert.equal((await query("select id from messages where session_id=$1 and content='HUMAN ONLY'",[room])).length,0);
 await login(a);await rpc('request_multichat_summary',[room,7,[]]);assert.equal(await rpc('claim_multichat_summary',[room]),null,'host requests but cannot use the PC2-only key');
 await login(b);const summaryTicket=await rpc('claim_multichat_summary',[room]);assert.ok(summaryTicket.token);
 const versions=(await query('select id,content_version as version from messages where session_id=$1 and is_active_variant',[room]));
 await rpc('finish_multichat_summary',[room,summaryTicket.id,summaryTicket.token,'SHARED SUMMARY',7,'',1,2,0.001,JSON.stringify(versions),'length','MAX_TOKENS',JSON.stringify({unit:'characters',target:'10000',enabled:true})]);
 await rpc('finish_multichat_summary',[room,summaryTicket.id,summaryTicket.token,'SHARED SUMMARY',7,'',1,2,0.001,JSON.stringify(versions),'stop','STOP',JSON.stringify({unit:'characters',target:'20000',enabled:true})]);
 assert.deepEqual((await query('select narrative_target_chars,narrative_target_enabled from summary_versions where session_id=$1',[room]))[0],{narrative_target_chars:'10000',narrative_target_enabled:true},'PC2 saves character metadata and replay cannot rewrite its target');
 assert.deepEqual((await query('select finish_reason,native_finish_reason from summary_versions where session_id=$1',[room]))[0],{finish_reason:'length',native_finish_reason:'MAX_TOKENS'},'replay preserves original termination metadata');
 await login(a);assert.equal((await query('select summary from sessions where id=$1',[room]))[0].summary,'SHARED SUMMARY');
 await rpc('edit_multichat_item',[room,'party',party.id,'CHANGED HUMAN ONLY']);assert.equal((await query('select summary from sessions where id=$1',[room]))[0].summary,'SHARED SUMMARY');
 await login(b);await rpc('delete_multichat_item',[room,'party',party.id,'CHANGED HUMAN ONLY']);
 assert.equal((await query('select id from multichat_party_messages where id=$1',[party.id])).length,0);
 assert.equal((await query('select summary from sessions where id=$1',[room]))[0].summary,'SHARED SUMMARY','party deletion leaves AI memory intact');
 const costBefore=(await query('select total_cost from sessions where id=$1',[room]))[0].total_cost;
 const inputs=await query('select id,slot,content from multichat_submissions where round_number=1 order by slot');
 await rpc('edit_multichat_item_checked',[room,'submission',inputs[0].id,'guest changes host',inputs[0].content]);
 assert.match((await query("select content from messages where session_id=$1 and turn_index=1 and role='user'",[room]))[0].content,/guest changes host/);
 assert.equal((await query('select summary_last_turn from sessions where id=$1',[room]))[0].summary_last_turn,0,'story edits invalidate affected summaries');
 await login(a);await rpc('edit_multichat_item_checked',[room,'submission',inputs[1].id,'host changes guest',inputs[1].content]);
 await assert.rejects(()=>rpc('edit_multichat_item_checked',[room,'submission',inputs[0].id,'stale overwrite',inputs[0].content]),/다른 참여자/);
 await assert.rejects(()=>rpc('delete_multichat_item',[room,'submission',inputs[0].id,inputs[0].content]),/다른 참여자/);
 await login(c);
 await assert.rejects(()=>rpc('edit_multichat_item',[room,'assistant',reroll.messageId,'outsider']));
 await assert.rejects(()=>rpc('edit_multichat_item_checked',[room,'party',party.id,'outsider',null]));
 await assert.rejects(()=>rpc('delete_multichat_item',[room,'assistant',reroll.messageId]));
 await login(a);await rpc('delete_multichat_item',[room,'submission',inputs[1].id,'host changes guest']);
 let remaining=(await query("select content from messages where session_id=$1 and turn_index=1 and role='user'",[room]))[0].content;
 assert.match(remaining,/guest changes host/);assert.ok(!remaining.includes('host changes guest'));
 await rpc('delete_multichat_item',[room,'submission',inputs[1].id,'host changes guest']);
 await login(b);await rpc('delete_multichat_item',[room,'submission',inputs[0].id,'guest changes host']);
 assert.equal((await query("select id from messages where session_id=$1 and turn_index=1 and role='user'",[room])).length,0,'deleting both PC inputs removes the aggregate from AI context');
 await query('update sessions set prompt_cache_message_id=$1 where id=$2',[reroll.messageId,room]);
 await rpc('delete_multichat_item',[room,'assistant',reroll.messageId,'host edit']);
 assert.equal((await query('select id from messages where id=$1',[reroll.messageId])).length,0,'AI deletion removes its canonical mirror');
 assert.equal((await query('select prompt_cache_message_id from sessions where id=$1',[room]))[0].prompt_cache_message_id,null);
 const fallback=(await query("select id,content from multichat_messages where room_id=$1 and round_number=7 and role='assistant' and is_active_variant",[room]))[0];
 assert.equal(fallback.content,'answer 7','deleting a selected reroll restores the remaining answer');
 await login(a);await rpc('delete_multichat_item',[room,'assistant',fallback.id,fallback.content]);
 assert.equal((await query("select id from messages where session_id=$1 and turn_index=7 and role='assistant'",[room])).length,0);
 assert.equal((await query('select total_cost from sessions where id=$1',[room]))[0].total_cost,costBefore,'deleting messages does not erase money already spent');
 await rpc('submit_multichat_action',[room,'next host',null,null]);
 await login(b);await rpc('submit_multichat_action',[room,'next guest',null,null]);
 const live=await rpc('claim_multichat_response',[room,false]);assert.ok(live);
 const currentInput=(await query('select id,content from multichat_submissions where round_number=8 and slot=1'))[0];
 await assert.rejects(()=>rpc('delete_multichat_item',[room,'submission',currentInput.id]),/생성 또는 요약/);
 await assert.rejects(()=>rpc('edit_multichat_item',[room,'assistant',live.messageId,'unsafe']),/생성 또는 요약/);
 const liveParty=(await query('insert into multichat_party_messages(room_id,sender_user_id,content) values($1,$2,$3) returning id',[room,b,'party during generation']))[0];
 await login(a);await rpc('edit_multichat_item_checked',[room,'party',liveParty.id,'peer edits party','party during generation']);
 await rpc('delete_multichat_item',[room,'party',liveParty.id,'peer edits party']);
 assert.equal((await query("select id from messages where session_id=$1 and content like '%party%'",[room])).length,0);
 await login(b);await rpc('finish_multichat_response',[live.messageId,live.token,'interrupted',0,0,0,null,null,true]);
 await login(a);await rpc('delete_multichat_item',[room,'assistant',live.messageId,'interrupted']);
 assert.equal((await query('select current_round from multichat_rooms'))[0].current_round,9,'dismissed interrupted response does not regenerate automatically');
 assert.equal(await rpc('claim_multichat_response',[room,false]),null);
 await db.exec('reset role');
 const foreignRoom='20000000-0000-0000-0000-000000000002',foreignMessage='30000000-0000-0000-0000-000000000002';
 await query('insert into multichat_rooms(id,work_id,host_user_id,title,model) values($1,$2,$3,$4,$5)',[foreignRoom,work,c,'Other room','fixture/plain']);
 await query('insert into multichat_members(room_id,user_id,slot) values($1,$2,1)',[foreignRoom,c]);
 await query('insert into multichat_party_messages(id,room_id,sender_user_id,content) values($1,$2,$3,$4)',[foreignMessage,foreignRoom,c,'FOREIGN PRIVATE']);
 await login(b);await assert.rejects(()=>rpc('edit_multichat_item_checked',[room,'party',foreignMessage,'cross-room',null]));
 await rpc('delete_multichat_item',[room,'party',foreignMessage]);
 await assert.rejects(()=>rpc('delete_multichat_item',[foreignRoom,'party',foreignMessage]));
 await login(c);assert.equal((await query('select content from multichat_party_messages where id=$1',[foreignMessage]))[0].content,'FOREIGN PRIVATE');
 await login(null);await assert.rejects(()=>rpc('delete_multichat_item',[room,'submission',currentInput.id]));
 await login(null);await assert.rejects(()=>query('select id from multichat_rooms'),/permission denied/);
 console.log('Shared multichat DB: public lobby, direct join, independent notes, weighted/single payer and live changes, frozen claims, host-only rerolls, shared editing, canonical context, streaming, memory, no branching, idempotent costs passed');
}finally{await db.close();}
const server=await createServer({server:{middlewareMode:true},appType:'custom'});
try{
 const {multichatGenerationSlot,multichatNarrative,resolveMultichatReferences,resolveMultichatVariables}=await server.ssrLoadModule('/src/lib/multichat.ts');
 const characters=[{slot:1,personas:{name:'누리'},profiles:null},{slot:2,personas:{name:'소희'},profiles:null}];
 assert.equal(resolveMultichatReferences('{{pc1}} greets {{USER2}}; PC1 follows PC 2; PC123 stays.',characters),'누리 greets 소희; 누리 follows 소희; PC123 stays.');
 assert.equal(resolveMultichatVariables('누리(PC1): {{pc2}}를 본다.',characters),'누리(PC1): 소희를 본다.','wire attribution remains internal metadata');
 assert.equal(multichatNarrative('누리(PC1)는 PC2에게 말했다. {{pc1}}',characters),'누리는 소희에게 말했다. 누리');
 assert.equal(multichatNarrative('PC1 ![scene](https://assets.test/pc1.png) `PC2`',characters),'누리 ![scene](https://assets.test/pc1.png) `PC2`','assets and code are preserved');
 const policy={billing_mode:'alternate',billing_pc1_turns:2,billing_pc2_turns:3,billing_first_slot:1,billing_start_round:5};
 assert.deepEqual(Array.from({length:10},(_,index)=>multichatGenerationSlot(index+5,policy)),[1,1,2,2,2,1,1,2,2,2]);
 assert.deepEqual([1,2,3,4].map(round=>multichatGenerationSlot(round,{...policy,billing_mode:'pc2'})),[2,2,2,2]);
 console.log('Shared multichat billing client/SQL assignment parity passed');
 const originalFetch=globalThis.fetch,originalStorage=globalThis.localStorage;
 const extra='10000000-0000-0000-0000-000000000002';
 const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
 globalThis.window={location:{origin:'https://inuchat.test'}};
 const transcript=[
  {id:'hidden',role:'user',content:'HIDDEN SETUP',turn_index:0,is_hidden:true,is_active_variant:true,generation_status:'complete'},
  {id:'u1',role:'user',content:'누리(PC1): past\n\n소희(PC2): past',turn_index:1,is_hidden:false,is_active_variant:true,generation_status:'complete'},
  {id:'a1',role:'assistant',content:'PREVIOUS AI',turn_index:1,is_hidden:false,is_active_variant:true,generation_status:'complete'},
  {id:'u2',role:'user',content:'누리(PC1): terminal\n\n소희(PC2): guard',turn_index:2,is_hidden:false,is_active_variant:true,generation_status:'complete'},
 ];
 const session={id:room,user_id:a,work_id:work,multichat_room_id:room,work_combination_enabled:true,combined_work_ids:[extra],theme_override:null,summary:'SHARED MEMORY',summary_last_turn:1,active_plugins:[{id:'plugin',name:'style',prompt:'PLUGIN BODY'}],model_override:'fixture/plain',start_config_id:null,prompt_cache_enabled:false,output_settings_override_enabled:false};
 const palette={accent:'#111111',accentText:'#ffffff',main:'#ffffff',mainText:'#111111'};
 const themes=[{id:'scene1',name:'Scene one',work_id:work,owner_id:a,work_shared:true,dark_colors:palette,light_colors:palette},{id:'scene2',name:'Scene two',work_id:extra,owner_id:b,work_shared:false,dark_colors:palette,light_colors:palette}];
 let outgoing,requested=[];
 let pluginSource={id:'plugin',work_id:work,name:'style',description:'live description',prompt:'PLUGIN BODY'};
 globalThis.fetch=async(input,init={})=>{
  const url=new URL(String(input));requested.push(url.pathname);
  if(url.hostname==='openrouter.ai'){outgoing={headers:init.headers,body:JSON.parse(init.body)};return new Response('data: {"choices":[{"delta":{"content":"COMPLETE"}}]}\n\ndata: {"usage":{"prompt_tokens":9,"completion_tokens":8,"cost":0.01}}\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});}
  const table=url.pathname.split('/').at(-1),select=url.searchParams.get('select');
  let value;
  if(table==='sessions')value=session;
  else if(table==='platform_config')value={system_prompt:'PLATFORM',multichat_system_prompt:'MULTI RULES',theme_prompt:'THEME RULES',work_combination_prompt:'COMBINATION RULES'};
  else if(table==='multichat_members')value=[{slot:1,user_note:'PC1 NOTE',personas:{name:'누리',description:'HOST DESCRIPTION'}},{slot:2,user_note:'PC2 NOTE',personas:{name:'소희',description:'GUEST DESCRIPTION'}}];
  else if(table==='messages')value=transcript;
  else if(table==='plugins'){
   assert.equal(select,'id,work_id,name,description,prompt,stage_characters');
   assert.equal(url.searchParams.get('id'),'in.(plugin)');
   value=pluginSource?[pluginSource]:[];
  }
  else if(table==='story_notes')value=[{content:'STORY NOTE'}];
  else if(table==='keyword_books')value=[{keywords:['guard'],content:'KEYWORD BODY',activation_turns:3}];
  else if(table==='themes')value=themes;
  else if(table==='works')value=select==='*'?{id:work,title:'Main work',main_prompt:'MAIN BODY: {{pc1}} meets {{pc2}}.',multichat_prompt:'WORK MULTI BODY: {{pc1}} meets {{pc2}}.'}:select==='id,title,main_prompt'?[{id:extra,title:'Extra work',main_prompt:'EXTRA BODY'}]:[{id:work,title:'Main work'},{id:extra,title:'Extra work'}];
  else throw new Error('Unexpected read '+url);
  return new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
 };
 try{
  const {prepareMultichatContext}=await server.ssrLoadModule('/src/lib/multichatContext.ts');
  const {generate}=await server.ssrLoadModule('/src/lib/llm/index.ts');
  const profile={default_model:'fixture/plain',default_reasoning:{send:false},default_output_tokens:2000,preferred_theme_variant:'light'};
  const prepared=await prepareMultichatContext(room,2,profile);
  assert.equal(prepared.catalog.themes.length,2,'both PCs can use the shared room’s readable work scenes');
  const context=JSON.stringify(prepared.assembled.systemParts);
  for(const marker of ['PLATFORM','MULTI RULES','MAIN BODY','EXTRA BODY','COMBINATION RULES','HOST DESCRIPTION','GUEST DESCRIPTION','누리 NOTE','소희 NOTE','PLUGIN BODY','SHARED MEMORY','STORY NOTE','KEYWORD BODY','THEME RULES','누리 meets 소희','never print PC1'])assert.ok(context.includes(marker),marker);
  assert.ok(!context.includes('WORK MULTI BODY'));
  assert.ok(!context.includes('{{pc1}}')&&!context.includes('{{pc2}}'),'persona reference variables are resolved');
  assert.equal(prepared.assembled.messages.at(-1).content,transcript.at(-1).content);
  assert.ok(!prepared.assembled.messages.some(message=>message.content.includes('past')),'summarized history is omitted');
  await generate('openrouter',{apiKey:'PC2 LOCAL KEY',model:prepared.model,sessionId:room,...prepared.assembled,reasoning:prepared.reasoning,maxOutputTokens:prepared.maxOutputTokens,onChunk:()=>{}});
  assert.equal(outgoing.headers.authorization,'Bearer PC2 LOCAL KEY');
  assert.equal(outgoing.body.messages.at(-1).role,'user');
  assert.ok(outgoing.body.messages.every(message=>['system','user','assistant'].includes(message.role)));
  assert.ok(!requested.some(path=>path.includes('party')),'party messages are never read by the prompt pipeline');
  pluginSource={...pluginSource,name:'live style',prompt:'UPDATED LIVE BODY'};
  for(const slot of [1,2]){
   const previous=transcript.at(-1).content;
   transcript.at(-1).content=`${slot===1?'누리':'소희'}(PC${slot}): solo action`;
   const solo=await prepareMultichatContext(room,2,profile,{progressMode:'solo',activeSlot:slot});
   assert.ok(JSON.stringify(solo.assembled.systemParts).includes('UPDATED LIVE BODY'));
   assert.ok(!JSON.stringify(solo.assembled.systemParts).includes('PLUGIN BODY'));
   assert.ok(solo.assembled.systemParts.persona.includes('Internal PC1 mapping')&&solo.assembled.systemParts.persona.includes('Internal PC2 mapping'));
   assert.ok(solo.assembled.systemParts.keywords.includes(`multichat_mode=solo\nmultichat_active_pc=PC${slot}`));
   await generate('openrouter',{apiKey:`PC${slot} LOCAL KEY`,model:solo.model,sessionId:room,...solo.assembled,reasoning:solo.reasoning,maxOutputTokens:solo.maxOutputTokens,onChunk:()=>{}});
   assert.equal(outgoing.headers.authorization,`Bearer PC${slot} LOCAL KEY`);
   assert.ok(outgoing.body.messages.at(-1).content.endsWith(`${slot===1?'누리':'소희'}(PC${slot}): solo action`));
   assert.ok(JSON.stringify(outgoing.body.messages).includes(`multichat_active_pc=PC${slot}`));
   assert.ok(!solo.assembled.systemParts.core.includes('Reflect both player'));
   transcript.at(-1).content=previous;
  }
  pluginSource=null;
  await assert.rejects(()=>prepareMultichatContext(room,2,profile),/접근할 수 없습니다/);
  console.log('Shared multichat actual SDK → common assembler → HTTP adapter: both personas/notes, combination, themes, keyword books, memory, plugins, summary cutoff and valid PC input wire role passed');
 }finally{globalThis.fetch=originalFetch;globalThis.localStorage=originalStorage;}

}finally{await server.close();}
