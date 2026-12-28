import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const transpile = source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText;
const uri=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
const themeURL=uri(transpile(readFileSync(new URL('../src/lib/theme.ts',import.meta.url),'utf8')));
const theme=await import(themeURL);
const helpersURL=uri(transpile(readFileSync(new URL('../src/lib/themeDirectives.ts',import.meta.url),'utf8').replace("'./theme'",JSON.stringify(themeURL))));
const h=await import(helpersURL);
const combinationURL=uri(transpile(readFileSync(new URL('../src/lib/workCombination.ts',import.meta.url),'utf8')));
const stageTagsURL=uri(transpile(readFileSync(new URL('../src/lib/stageTags.ts',import.meta.url),'utf8')));
const assemblySource=readFileSync(new URL('../src/lib/prompt/assemble.ts',import.meta.url),'utf8').replace("'../themeDirectives'",JSON.stringify(helpersURL)).replace("'../workCombination'",JSON.stringify(combinationURL)).replace("'../stageTags'",JSON.stringify(stageTagsURL));
const {assemblePrompt}=await import(uri(transpile(assemblySource)));
const text='장면 본문\n{{theme::밤거리}}';
assert.equal(h.stripThemeDirectives(text),'장면 본문\n');
assert.equal(h.finalThemeDirective(text),'밤거리');
assert.equal(h.finalThemeDirective('{{theme::밤거리}}\n본문'),'밤거리');
assert.equal(h.resolveDirectiveTheme('keep',[]),null);
const tag='{{theme::밤거리}}';
for(let i=1;i<=tag.length;i++)assert.equal(h.stripThemeDirectives('본문\n'+tag.slice(0,i),true),'본문\n');
assert.equal(h.stripThemeDirectives('본문 {{일반}}',true),'본문 {{일반}}');
const themes=[{id:'2',name:'밤거리',work_id:'w',owner_id:'a',work_shared:true,ai_prompt:'밤 야외'},
{id:'1',name:'실내',work_id:'w',owner_id:'b',work_shared:false,ai_prompt:'실내'},
{id:'3',name:'비밀',work_id:'w',owner_id:'c',work_shared:false},
{id:'4',name:'다른 작품',work_id:'other',owner_id:'b',work_shared:false}];
const available=h.availableWorkThemes(themes,'w','b');
assert.deepEqual(available.map(t=>t.id),['2','1']);
assert.equal(h.resolveDirectiveTheme('밤거리',available).id,'2');
assert.equal(h.resolveDirectiveTheme('없는 이름',available),null);
assert.equal(h.resolveDirectiveTheme('밤거리',[...available,{...available[0],id:'5'}]),null);
assert.equal(h.themeCatalogPrompt(available),h.themeCatalogPrompt([...available].reverse()));
const input={systemPrompt:'GLOBAL',mainPrompt:'WORK',autoThemeEnabled:true,themePrompt:'THEME RULE',themeCatalog:h.themeCatalogPrompt(available),history:[{role:'assistant',content:text,cacheBreakpoint:true}],latestUserMessage:'계속',summary:text};
const on=assemblePrompt(input);
assert.equal(on.messages[0].content,text);
assert.equal(on.messages[0].cacheBreakpoint,true);
assert.ok(on.systemParts.core.indexOf('WORK')<on.systemParts.core.indexOf('THEME RULE'));
assert.ok(on.systemParts.core.indexOf('THEME RULE')<on.systemParts.core.indexOf('밤 야외'));
assert.equal(on.systemParts.keywords,'');
assert.ok(!JSON.stringify(on).includes('Current Theme'));
assert.equal(assemblePrompt({...input,keywordBookContents:['활성 키워드']}).systemParts.keywords,'# Active Keywords\n활성 키워드');
const off=assemblePrompt({...input,autoThemeEnabled:false});
assert.equal(off.messages[0].content,'장면 본문\n');
assert.equal(off.messages[0].cacheBreakpoint,true);
assert.ok(!JSON.stringify(off).includes('{{theme::'));
assert.ok(!off.systemParts.core.includes('THEME RULE'));
assert.ok(!off.systemParts.core.includes('밤 야외'));
assert.equal(off.systemParts.keywords,'');
assert.equal(input.history[0].content,text);
console.log('Theme directives: stream hiding, raw preservation, scope, names, ON/OFF payload and cache ordering OK');
let state=null;
let observation=h.observeThemeDirective(state,'s',null);state=observation.observation;
assert.equal(observation.changed,false);
observation=h.observeThemeDirective(state,'s',{id:'first',content:text});state=observation.observation;
assert.equal(observation.changed,true,'first generated response applies');
assert.equal(h.observeThemeDirective(state,'s',{id:'first',content:text}).changed,false,'manual theme change does not replay tag');
assert.equal(h.observeThemeDirective(state,'s',{id:'first',content:'edited {{theme::実内}}'}).changed,true,'latest tag edit applies');
assert.equal(h.observeThemeDirective(state,'s',{id:'reroll',content:text}).changed,true,'new selected variant applies');
assert.equal(h.observeThemeDirective(state,'other',{id:'first',content:text}).changed,false,'route change does not replay');
assert.equal(h.observeThemeDirective(null,'s',{id:'first',content:text}).changed,false,'initial load preserves saved manual theme');
console.log('Theme observation lifecycle: first response, edit, reroll, manual choice, reload and navigation OK');

const dual={id:'dual',name:'정원',work_id:'w',owner_id:'a',work_shared:true,day_night_enabled:true,ai_prompt:'정원에서 사용',dark_colors:theme.DEFAULT_DARK,light_colors:theme.DEFAULT_LIGHT};
const normal={...dual,id:'normal',name:'실내',day_night_enabled:false};
const single={...dual,id:'single',name:'단일',light_colors:null};
const normalSingle={...single,id:'normal-single',name:'일반 단일',day_night_enabled:false};
const catalog=[dual,normal,single,normalSingle];
const split=h.themeCatalogPrompt(catalog,true);
assert.ok(split.includes('- 이름: 정원:낮\n  적용 조건: 정원에서 사용\n  해가 떠 있는 낮에 사용하세요.'));
assert.ok(split.includes('- 이름: 정원:밤\n  적용 조건: 정원에서 사용\n  해가 완전히 진 밤애 사용하세요.'));
assert.ok(split.includes('- 이름: 실내:낮\n  적용 조건: 정원에서 사용\n  해가 떠 있는 낮에 사용하세요.'));
assert.ok(split.includes('- 이름: 실내:밤\n  적용 조건: 정원에서 사용\n  해가 완전히 진 밤애 사용하세요.'));
assert.ok(split.includes('- 이름: 단일\n  적용 조건: 정원에서 사용'));
assert.ok(split.includes('- 이름: 일반 단일\n'));
assert.ok(!split.includes('단일:밤'));
assert.equal((split.match(/- 이름:/g)??[]).length,6,'all dual themes split into two independent items; both single themes remain ordinary items');
assert.equal(split,h.themeCatalogPrompt([...catalog].reverse(),true));
const ordinary=h.themeCatalogPrompt(catalog,false);
assert.ok(ordinary.includes('- 이름: 실내\n'));
assert.ok(ordinary.includes('- 이름: 일반 단일\n'));
assert.ok(!ordinary.includes('- 이름: 정원'));
assert.ok(!ordinary.includes('- 이름: 단일'));
assert.ok(!ordinary.includes('해가 떠 있는'));
assert.equal(h.resolveThemeDirectiveChoice('정원:밤',catalog,true).period,'night');
assert.equal(h.resolveThemeDirectiveChoice('정원:낮',catalog,true).period,'day');
assert.equal(h.resolveThemeDirectiveChoice('정원',catalog,true),null,'split catalogs require an exact day/night choice');
assert.equal(h.resolveThemeDirectiveChoice('실내:밤',catalog,false).period,null,'OFF maps old suffixes to an available ordinary theme');
assert.equal(h.resolveThemeDirectiveChoice('정원:밤',catalog,false),null,'OFF cannot select a time-only theme via an old suffix');
assert.equal(h.resolveThemeDirectiveChoice('정원',catalog,false),null);
assert.equal(h.resolveThemeDirectiveChoice('단일',catalog,false),null);
assert.equal(h.resolveThemeDirectiveChoice('실내:밤',catalog,true).period,'night','unchecked dual themes also use both time variants');
assert.equal(h.resolveThemeDirectiveChoice('단일',catalog,true).period,null);
assert.equal(h.resolveThemeDirectiveChoice('단일:밤',catalog,true),null);
assert.equal(h.automaticThemeAvailable(single,false),false);
assert.equal(h.automaticThemeAvailable(normalSingle,false),true);
assert.equal(h.dayNightThemeEligible(normal),true);
assert.equal(h.dayNightThemeEligible(single),false);
assert.equal(h.resolveThemeDirectiveChoice('정원:새벽',catalog,true),null);
const collision={...normal,id:'collision',name:'정원:밤',light_colors:null};
assert.equal(h.resolveThemeDirectiveChoice('정원:밤',[...catalog,collision],true),null,'legacy name collisions never select arbitrarily');
for(const [override,preference,enabled,expected] of [[null,'light',true,true],[null,'dark',true,false],['custom','light',true,false],['builtin','light',true,false],[null,'light',false,false]]){
 const room={theme_override:override,theme_day_night_enabled:enabled,theme_period:'night'};
 assert.equal(h.dayNightModeEnabled(room,preference),expected);
 assert.equal(h.dayNightDisplayVariant(dual,room,preference,'light'),expected?'dark':'light');
 assert.equal(h.dayNightDisplayVariant(normal,room,preference,'light'),expected?'dark':'light','checkbox never controls dual-palette time support');
 assert.equal(h.dayNightDisplayVariant(single,room,preference,'light'),'light','single palette never gains a period variant');
}
const nightText='본문\n{{theme::정원:밤}}';
const timed={...input,history:[{role:'assistant',content:nightText,cacheBreakpoint:true}],summary:nightText,userNote:nightText,storyNotes:[nightText],persona:{name:nightText,description:nightText},plugins:[{name:nightText,prompt:nightText}],keywordBookContents:[nightText],latestUserMessage:nightText,themeCatalog:split,dayNightThemeNames:['정원','실내']};
assert.equal(assemblePrompt(timed).messages[0].content,nightText);
const normalized=assemblePrompt({...timed,dayNightThemeNames:[],themeCatalog:h.themeCatalogPrompt(catalog)});
assert.equal(normalized.messages[0].content,'본문\n{{theme::정원}}');
assert.equal(normalized.messages[0].cacheBreakpoint,true);
assert.ok(!JSON.stringify(normalized).includes('정원:밤'));
assert.ok(!normalized.systemParts.core.includes('- 이름: 정원'));
assert.equal(timed.history[0].content,nightText,'request normalization never rewrites records');
const fixed=assemblePrompt({...timed,autoThemeEnabled:false});
assert.ok(!JSON.stringify(fixed).includes('{{theme::'));
assert.ok(!fixed.systemParts.core.includes('해가 떠 있는'));
assert.equal(h.normalizeThemePeriods('{{theme::정원:밤}} {{theme::실내:낮}}',['정원']),'{{theme::정원:밤}} {{theme::실내}}');
const eveningTag='{{theme::정원:밤}}';
for(let i=1;i<=eveningTag.length;i++)assert.equal(h.stripThemeDirectives('본문\n'+eveningTag.slice(0,i),true),'본문\n');
console.log('Day/night: exact conditions, eligibility, stable split catalog, collision safety, runtime gate, OFF history/summary normalization and raw cache preservation OK');

assert.equal(h.dayNightDisplayVariant(dual,{theme_override:null,theme_day_night_enabled:true,theme_period:null},'light','dark'),'light','enabling time mode starts from day rather than an old manual variant');
assert.equal(h.themeDirectiveName(dual,null,true),'정원:낮','current theme uses a catalog name even before the first tagged response');
assert.equal(h.themeDirectiveName(normal,'night',true),'실내:밤');
assert.equal(h.themeDirectiveName(single,'night',true),'단일');
assert.equal(h.themeDirectiveName(normal,'night',false),'실내');

// A dual theme can retain both palettes while using one unsuffixed AI choice.
const preferred={...normal,id:'preferred',name:'선호 테마',use_day_night_variants:false};
assert.equal(h.dayNightThemeEligible(preferred),false);
assert.equal(h.themeDirectiveName(preferred,'night',true),'선호 테마');
const mixed=h.themeCatalogPrompt([dual,preferred],true);
assert.ok(mixed.includes('- 이름: 선호 테마\n'));
assert.ok(!mixed.includes('선호 테마:'));
assert.ok(mixed.includes('정원:밤'));
assert.equal(h.resolveThemeDirectiveChoice('선호 테마',[preferred],true).period,null);
assert.equal(h.resolveThemeDirectiveChoice('선호 테마:밤',[preferred],true),null,'stale time responses cannot control an opted-out palette');
for(const preference of ['light','dark']){
  const room={theme_override:null,theme_day_night_enabled:true,theme_period:'night'};
  assert.equal(h.dayNightDisplayVariant(preferred,room,preference,preference==='light'?'dark':'light'),preference);
}
assert.equal(h.dayNightDisplayVariant(preferred,{theme_override:'custom',theme_day_night_enabled:true,theme_period:'night'},'light','dark'),'dark','explicit fixed themes retain their chosen palette');
assert.equal(h.automaticThemeAvailable({...preferred,day_night_enabled:true},false),false,'availability remains independent from palette switching');
const preferredHistory={...timed,themeCatalog:mixed,dayNightThemeNames:['정원'],history:[{role:'assistant',content:'{{theme::선호 테마:밤}}',cacheBreakpoint:true}]};
assert.equal(assemblePrompt(preferredHistory).messages[0].content,'{{theme::선호 테마}}');
assert.equal(assemblePrompt(preferredHistory).messages[0].cacheBreakpoint,true);
assert.equal(preferredHistory.history[0].content,'{{theme::선호 테마:밤}}');
console.log('Optional day/night variants: mixed catalog, unsuffixed choices, global preference, fixed palettes, stale tags and independent availability OK');

// Count distinct usable scenes, never the day/night variants of one scene.
const fluid={theme_override:null};
for(const dayNight of [false,true]){
  for(const qualified of [false,true]){
    for(const scenes of [[],[normal],[dual],[normalSingle]]){
      assert.equal(h.automaticThemeEnabled(fluid,scenes,dayNight,qualified),false);
    }
    assert.equal(h.automaticThemeEnabled(fluid,[normal,normalSingle],dayNight,qualified),true);
    assert.equal(h.automaticThemeEnabled(fluid,[normal,dual],dayNight,qualified),dayNight,'unavailable scenes do not enable automation');
    for(const theme_override of ['custom','builtin']){
      assert.equal(h.automaticThemeEnabled({theme_override},[normal,normalSingle],dayNight,qualified),false);
    }
  }
}
const sameName=[normal,{...normal,id:'extra-scene',work_id:'extra'}];
assert.equal(h.automaticThemeEnabled(fluid,sameName),false,'ambiguous names offer no usable choices');
assert.equal(h.automaticThemeEnabled(fluid,sameName,false,true),true,'combined works use distinct qualified IDs');
const scope={workNames:{w:'메인',extra:'추가'}};
for(const scenes of [[],[normal],[dual],[normalSingle],[normal,normalSingle],sameName]){
  for(const dayNight of [false,true]){
    for(const currentScope of [undefined,scope]){
      const autoThemeEnabled=h.automaticThemeEnabled(fluid,scenes,dayNight,!!currentScope);
      const request={...timed,systemPrompt:'GLOBAL '+nightText,mainPrompt:'WORK '+nightText,
        autoThemeEnabled,themePrompt:h.DEFAULT_THEME_PROMPT,
        themeCatalog:h.themeCatalogPrompt(scenes,dayNight,currentScope)};
      const snapshot=JSON.stringify(request);
      const result=assemblePrompt(request);
      assert.equal(JSON.stringify(result).includes('{{theme::'),autoThemeEnabled,'all outgoing components follow the same gate');
      assert.equal(result.systemParts.core.includes('# Theme Change Rules'),autoThemeEnabled);
      assert.equal(result.systemParts.core.includes('# Available Work Themes'),autoThemeEnabled);
      assert.equal(result.messages[0].cacheBreakpoint,true);
      assert.equal(result.messages[0].content,autoThemeEnabled?nightText:'본문\n');
      assert.equal(JSON.stringify(request),snapshot,'stored inputs and cache markers remain intact');
    }
  }
}
// Verify send/reroll, summary and response application share the tested gate.
const chat=readFileSync(new URL('../src/pages/ChatPage.tsx',import.meta.url),'utf8');
assert.match(chat,/autoThemeEnabled:automaticThemeEnabled\(liveTheme.session,liveTheme.themes,liveTheme.dayNight,!!liveTheme.scope\)/);
assert.match(chat,/const autoThemeEnabled=automaticThemeEnabled\(liveTheme.session,liveTheme.themes,liveTheme.dayNight,!!liveTheme.scope\)/);
assert.match(chat,/autoThemeEnabled\?normalizeThemePeriods\(message.content,liveTheme.names\):stripThemeDirectives\(message.content\)/);
assert.match(chat,/autoThemeEnabled\?normalizeThemePeriods\(summaryInput,liveTheme.names\):stripThemeDirectives\(summaryInput\)/);
assert.match(chat,/if\(!automaticThemeEnabled\(live.session,live.themes,live.dayNight,!!live.scope\)\|\|/);
console.log('Theme count gate: 0/1 scenes, day/night variants, availability, combined IDs, all prompt components, history, summary, rerolls and cache preservation OK');
