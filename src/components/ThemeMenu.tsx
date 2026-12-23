import { useV2 } from './InterfaceV2';
import { fetchWorkCreators } from '@/lib/works';
import InterfaceIcon from './InterfaceIcon';
import { SessionMenuPage } from './SessionMenuFrame';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { showToast } from '@/lib/toast';
import { showConfirmDialog } from '@/lib/dialog';
import ThemePaletteEditor from './ThemePaletteEditor';
import CodeBlockStyleSelect from './CodeBlockStyleSelect';
import { CODE_BLOCK_STYLES, normalizeCodeBlockStyle, type CodeBlockStyle } from '@/lib/codeBlockStyles';
import { loadWorkThemeCatalog } from '@/lib/workThemeData';
import './ThemeMenu.css';
import { bothVariants, changePaletteMode, createPaletteDraft, DEFAULT_DARK, DEFAULT_LIGHT, paletteDraftColors, paletteFor, previewThemeVariant, secondaryTextStyles, validPalette, type SavedTheme, type ThemePaletteDraft, type ThemeVariant } from '@/lib/theme';

type Tab = 'all'|'work'|'mine'|'hub'|'favorites';
type Props = {
  userId: string;
  workId?: string;
  workIds?: string[];
  multichatRoomId?: string | null;
  allowWorkCreate?: boolean;
  embedded?: boolean;
  drawer?: boolean;
  scope?: 'work' | 'global';
  selectedId?: string|null;
  onSelect?: (theme: SavedTheme) => void;
  onClose?: () => void;
};
const labels: Record<Tab,string>={all:'전체',work:'작품',mine:'내 테마',hub:'테마 허브',favorites:'즐겨찾기'};
type Draft = ThemePaletteDraft & {name:string;description:string;ai_prompt:string;day_night_enabled:boolean;use_day_night_variants:boolean;code_block_style:CodeBlockStyle};
function defaultDraft():Draft {return {name:'',description:'',ai_prompt:'',day_night_enabled:false,use_day_night_variants:true,code_block_style:'basic',...createPaletteDraft(null,currentVariant())};}
function currentVariant(): ThemeVariant {
  return previewThemeVariant();
}
function useCurrentVariant() {
  const [variant, setVariant] = useState(currentVariant);
  useEffect(() => {
    const update = () => setVariant(currentVariant());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-variant', 'data-theme-preferred-variant'] });
    update();
    return () => observer.disconnect();
  }, []);
  return variant;
}
export default function ThemeMenu({userId,workId,workIds,multichatRoomId,allowWorkCreate=false,embedded=false,drawer=false,scope,selectedId,onSelect,onClose}:Props){
  const v2=useV2();
  const mainCatalog=v2 && embedded && !workId && !drawer;
  const catalogScope=scope??(workId?'all':'global');
  const workScopeKey=(workIds??(workId?[workId]:[])).join(',');
  const scopeWorkIds=useMemo(()=>workScopeKey?workScopeKey.split(','):[],[workScopeKey]);
  const combinedScope=catalogScope==='work'&&scopeWorkIds.length>1;
  const variant = useCurrentVariant();
  const [themes,setThemes]=useState<SavedTheme[]>([]);
  const [favorites,setFavorites]=useState<Set<string>>(new Set());
  const [workNames,setWorkNames]=useState<Record<string,string>>({});
  const [tab,setTab]=useState<Tab>(catalogScope==='global'?'all':workId?'work':'all');
  const [search,setSearch]=useState('');
  const [editing,setEditing]=useState<SavedTheme|'new'|null>(null);
  const [draft,setDraft]=useState<Draft>(defaultDraft);
  const [busy,setBusy]=useState(false);
  const [opened,setOpened]=useState<string|null>(null);
  const [bulkStyle,setBulkStyle]=useState<CodeBlockStyle>('basic');
  const [authors,setAuthors]=useState<Record<string,string>>({});
  const [sample,setSample]=useState<string|null>(null);
  const bulkSaving=useRef(false);
  const loadGeneration=useRef(0);
  const load=useCallback(async()=>{
    const run=++loadGeneration.current;
    let catalogWorkNames:Record<string,string>={};
    // Supabase limits single SELECT responses (usually 1,000 rows).
    // Page both catalogs so "전체" and "즐겨찾기" do not silently truncate.
    const fetchThemes = async () => {
      if(combinedScope){
        const catalog=await loadWorkThemeCatalog({work_id:workId!,work_combination_enabled:true,combined_work_ids:scopeWorkIds.filter(id=>id!==workId),multichat_room_id:multichatRoomId},userId);
        catalogWorkNames=catalog.scope?.workNames??{};
        return catalog.themes;
      }
      const items: SavedTheme[] = [];
      for(let start=0;;start+=500){
        let query=supabase.from('themes').select('*');
        if(mainCatalog)query=query.or(`work_id.is.null,owner_id.eq.${userId}`);
        else if(catalogScope==='global')query=query.is('work_id',null);
        else if(catalogScope==='work')query=query.eq('work_id',workId!);
        else query=query.or(`work_id.is.null,work_id.eq.${workId}`);
        const {data,error}=await query
          .order('updated_at',{ascending:false}).order('id',{ascending:false})
          .range(start,start+499);
        if(error)throw error;
        items.push(...((data??[]) as SavedTheme[]));
        if((data??[]).length<500)return items;
      }
    };
    const fetchFavorites = async () => {
      const ids:string[]=[];
      for(let start=0;;start+=500){
        const {data,error}=await supabase.from('theme_favorites').select('theme_id')
          .eq('user_id',userId).order('theme_id').range(start,start+499);
        if(error)throw error;
        ids.push(...(data??[]).map(row=>row.theme_id));
        if((data??[]).length<500)return ids;
      }
    };
    let data: SavedTheme[], stars:string[];
    try{[data,stars]=await Promise.all([fetchThemes(),fetchFavorites()]);}
    catch(error){if(run===loadGeneration.current)showToast('테마 목록을 불러오지 못했습니다: '+(error instanceof Error?error.message:String(error)));return;}
    if(run!==loadGeneration.current)return;
    const catalogIds=[...new Set(data.map((t:SavedTheme)=>t.work_id).filter((id):id is string=>!!id))];
    if(!combinedScope&&catalogIds.length){
      const {data:works}=await supabase.from('works').select('id,title').in('id',catalogIds);
      if(run!==loadGeneration.current)return;
      catalogWorkNames=Object.fromEntries((works??[]).map(w=>[w.id,w.title]));
    }
    if(mainCatalog) void fetchWorkCreators(data.map(t=>t.owner_id)).then(names=>{
      if(run===loadGeneration.current)setAuthors(names);
    }).catch(()=>{});
    setThemes(data);
    setWorkNames(catalogWorkNames);
    setFavorites(new Set(stars));
  },[userId,workId,catalogScope,combinedScope,scopeWorkIds,multichatRoomId,mainCatalog]);
  useEffect(()=>{void load();return()=>{loadGeneration.current++;};},[load]);
  const visible=useMemo(()=>themes.filter(t=>{
    const inWorkScope=!!t.work_id&&(mainCatalog?t.owner_id===userId:scopeWorkIds.includes(t.work_id));
    if(t.work_id&&!inWorkScope)return false;
    if(catalogScope==='work'&&!inWorkScope)return false;
    if(!mainCatalog&&catalogScope==='global'&&t.work_id)return false;
    const active=tab==='all'?(t.work_id===null||inWorkScope)
      :tab==='work'?inWorkScope
      :tab==='mine'?t.work_id===null&&t.owner_id===userId
      :tab==='hub'?t.work_id===null&&t.is_published
      :favorites.has(t.id);
    return active&&(!search.trim()||[t.name,t.description,authors[t.owner_id],combinedScope||mainCatalog?workNames[t.work_id??'']:''].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  }).sort((a,b)=>combinedScope?scopeWorkIds.indexOf(a.work_id!)-scopeWorkIds.indexOf(b.work_id!):0),[themes,tab,scopeWorkIds,userId,favorites,search,catalogScope,combinedScope,workNames,mainCatalog,authors]);
  // Bulk changes belong to the current work, independently of search results.
  const bulkTargets=themes.filter(t=>t.work_id===workId&&(
    t.work_shared!==false?allowWorkCreate:t.owner_id===userId
  ));
  async function applyBulkStyle(){
    if(!allowWorkCreate||!workId||busy||bulkSaving.current||!bulkTargets.length)return;
    bulkSaving.current=true;
    setBusy(true);
    try{
      let query=supabase.from('themes').update({code_block_style:bulkStyle},{count:'exact'}).eq('work_id',workId);
      query=allowWorkCreate
        ?query.or(`work_shared.eq.true,owner_id.eq.${userId}`)
        :query.eq('work_shared',false).eq('owner_id',userId);
      const {error,count}=await query;
      if(error)throw error;
      if(!count){showToast('변경할 수 있는 작품 테마가 없습니다.');await load();return;}
      // Invalidate selected themes as well as the catalog so existing rooms update.
      window.dispatchEvent(new Event('inuchat:theme-changed'));
      await load();
      showToast(`${count}개 작품 테마의 상태창 유형을 ${CODE_BLOCK_STYLES.find(style=>style.value===bulkStyle)!.label}(으)로 변경했습니다.`);
    }catch(error){
      showToast('상태창 유형 일괄 변경 실패: '+(error instanceof Error?error.message:(error as {message?:string})?.message??String(error)));
    }finally{
      bulkSaving.current=false;
      setBusy(false);
    }
  }
  function edit(theme?:SavedTheme,preferred=variant){setEditing(theme??'new');setDraft(theme?{name:theme.name,description:theme.description,ai_prompt:theme.ai_prompt??'',day_night_enabled:theme.day_night_enabled??false,use_day_night_variants:theme.use_day_night_variants!==false,code_block_style:normalizeCodeBlockStyle(theme.code_block_style),...createPaletteDraft(theme,preferred)}:defaultDraft());}
  function changeDayNight(enabled:boolean){
    setDraft(d=>({...d,day_night_enabled:enabled}));
  }
  async function save(){
    if(busy)return;
    const colors=paletteDraftColors(draft);
    if(!draft.name.trim()||(!colors.dark_colors&&!colors.light_colors)||[colors.dark_colors,colors.light_colors].some(p=>p!==null&&!validPalette(p))){showToast('이름과 올바른 HEX 색상을 지정하세요.');return;}
    if(draft.mode==='dual'&&!bothVariants(colors)){showToast('라이트·다크 색상을 모두 지정하세요.');return;}
    const name=draft.name.trim();
    if((scope==='work'||allowWorkCreate||(editing!=='new'&&editing?.work_id))&&(name==='keep'||/[{}\n\r]/.test(name))){showToast('작품 테마 이름에는 keep, 중괄호, 줄바꿈을 사용할 수 없습니다.');return;}
    const targetWork=editing==='new'?(scope==='work'||allowWorkCreate?workId:null):editing?.work_id;
    if(targetWork&&/:(낮|밤)$/.test(name)){showToast('작품 테마 이름의 :낮·:밤은 시간 전환 태그에 사용됩니다. 다른 이름을 지정해 주세요.');return;}
    if(targetWork&&themes.some(t=>t.work_id===targetWork&&t.name.trim()===name&&t.id!==(editing==='new'?null:editing?.id))){showToast('사용 가능한 작품 테마에 같은 이름이 있습니다. 다른 이름을 사용해 주세요.');return;}
    setBusy(true);
    const payload={name:draft.name.trim(),description:draft.description.trim(),ai_prompt:draft.ai_prompt.trim(),day_night_enabled:!!targetWork&&!!draft.day_night_enabled,use_day_night_variants:draft.use_day_night_variants!==false,code_block_style:normalizeCodeBlockStyle(draft.code_block_style),...colors};
    const result=editing==='new'
      ?await supabase.from('themes').insert({...payload,owner_id:userId,work_id:workId&&(scope==='work'||allowWorkCreate)?workId:null,work_shared:allowWorkCreate,is_published:false}).select('*').single()
      :await supabase.from('themes').update(payload).eq('id',(editing as SavedTheme).id).select('*').single();
    setBusy(false);
    if(result.error){showToast('테마 저장 실패: '+result.error.message);return;}
    setEditing(null);showToast('테마를 저장했습니다.');await load();
    // Invalidate any currently visible use of the edited palette.
    window.dispatchEvent(new Event('inuchat:theme-changed'));
  }
  async function toggleFavorite(t:SavedTheme){
    if(t.work_id)return;
    const starred=favorites.has(t.id);
    const {error}=starred
      ?await supabase.from('theme_favorites').delete().eq('user_id',userId).eq('theme_id',t.id)
      :await supabase.from('theme_favorites').insert({user_id:userId,theme_id:t.id});
    if(error){showToast(error.message);return;}await load();
  }
  async function togglePublish(t:SavedTheme){
    if(t.work_id)return;
    const {error}=await supabase.from('themes').update({is_published:!t.is_published}).eq('id',t.id);
    if(error)showToast(error.message);else {await load();window.dispatchEvent(new Event('inuchat:theme-changed'));}
  }
  async function copy(t:SavedTheme){
    if(t.work_id){showToast('작품 전용 테마는 다른 작품으로 복사할 수 없습니다.');return;}
    const {error}=await supabase.from('themes').insert({owner_id:userId,work_id:null,name:t.name.slice(0,74)+' (복사본)',description:t.description,dark_colors:t.dark_colors,light_colors:t.light_colors,code_block_style:normalizeCodeBlockStyle(t.code_block_style),is_published:false,copied_from_id:t.id});
    if(error)showToast(error.message);else{setTab('mine');await load();}
  }
  async function remove(t:SavedTheme){
    if(!await showConfirmDialog('테마를 삭제할까요?','이 테마를 사용하는 채팅방은 기본 테마로 돌아갑니다.','삭제'))return;
    const {error}=await supabase.from('themes').delete().eq('id',t.id);
    if(error)showToast(error.message);else{await load();window.dispatchEvent(new Event('inuchat:theme-changed'));}
  }
  if(editing)return <SessionMenuPage enabled={drawer} title={editing==='new'?'테마 제작':'테마 편집'} onBack={()=>setEditing(null)}><div className={`flex flex-col gap-3 p-3 ${drawer?'inu-theme-editor':''}`}>
    <div className="flex items-center justify-between"><h3 className="font-semibold text-white">{editing==='new'?'테마 제작':'테마 편집'}</h3><button disabled={busy} onClick={()=>setEditing(null)} className="text-sm text-slate-400">취소</button></div>
    <label className="text-xs text-slate-400">테마 이름<input maxLength={80} value={draft.name} onChange={e=>setDraft(d=>({...d,name:e.target.value}))} className="mt-1 w-full rounded-lg bg-surface p-3 text-sm text-white"/></label>
    <label className="text-xs text-slate-400">설명<textarea maxLength={500} rows={2} value={draft.description} onChange={e=>setDraft(d=>({...d,description:e.target.value}))} className="mt-1 w-full rounded-lg bg-surface p-3 text-sm text-white"/></label>
    <CodeBlockStyleSelect value={normalizeCodeBlockStyle(draft.code_block_style)} disabled={busy} onChange={style=>setDraft(d=>({...d,code_block_style:style}))}/>
    {(scope==='work'||allowWorkCreate||!!(editing!=='new'&&editing?.work_id))&&<label className="text-xs text-slate-400">AI 적용 조건<textarea maxLength={4000} rows={drawer?3:4} value={draft.ai_prompt} onChange={e=>setDraft(d=>({...d,ai_prompt:e.target.value}))} placeholder="이 테마를 언제 사용해야 하는지 설명하세요." className="mt-1 w-full rounded-lg bg-surface p-3 text-sm text-white"/></label>}
    {(scope==='work'||allowWorkCreate||!!(editing!=='new'&&editing?.work_id))&&<label className="flex items-start gap-2 text-xs text-slate-400">
      <input type="checkbox" aria-label="시간 전환을 켰을 때만 사용" disabled={busy}
        checked={!!draft.day_night_enabled} onChange={e=>changeDayNight(e.currentTarget.checked)}/>
      <span>시간 전환을 켰을 때만 사용<br/>체크하면 채팅방의 낮·밤 전환이 작동할 때만 자동 선택 목록에 포함됩니다. 단일 테마도 설정할 수 있으며 색상과 테마 방식은 바뀌지 않습니다.</span>
    </label>}
    {scope==='work'&&!allowWorkCreate&&<p className="text-xs text-slate-400">본인만 이 작품에서 사용할 수 있으며, 자동 테마 변경의 선택지에 포함됩니다.</p>}
    <fieldset disabled={busy} className="flex flex-col gap-3">
      <legend className="mb-2 text-xs text-slate-400">테마 방식</legend>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="테마 방식">
        {([{value:'single',label:'단일'},{value:'dual',label:'라이트·다크'}] as const).map(o=>
          <button key={o.value} type="button" aria-pressed={draft.mode===o.value}
            onClick={()=>setDraft(d=>({...d,...changePaletteMode(d,o.value)}))}
            className={`rounded-lg px-3 py-2 text-xs ${draft.mode===o.value?'bg-brand text-white':'bg-surface2 text-slate-400'}`}>{o.label}</button>)}
      </div>
      {draft.mode==='dual'&&(scope==='work'||allowWorkCreate||!!(editing!=='new'&&editing?.work_id))&&<label className="flex items-start gap-2 text-xs text-slate-400">
        <input type="checkbox" aria-label="낮·밤에 따라 라이트·다크 전환" disabled={busy}
          checked={draft.use_day_night_variants!==false} onChange={e=>{
            const enabled=e.currentTarget.checked;
            setDraft(d=>({...d,use_day_night_variants:enabled}));
          }}/>
        <span>낮·밤에 따라 라이트·다크 전환<br/>켜면 채팅방의 시간 전환이 작동할 때 AI에 이름:낮·이름:밤으로 전달합니다. 끄면 이름 하나만 전달하고 유동적 모드의 색상은 전역 라이트·다크 선호를 따릅니다.</span>
      </label>}
      {draft.mode==='single'
        ?<ThemePaletteEditor compact={drawer} key="single" variant="single" palette={draft[draft.singleVariant==='dark'?'dark_colors':'light_colors']}
          onChange={p=>setDraft(d=>({...d,[d.singleVariant+'_colors']:p}))}/>
        :(['light','dark']as const).map(v=><ThemePaletteEditor compact={drawer} key={v} variant={v} palette={draft[v==='dark'?'dark_colors':'light_colors']} onChange={p=>setDraft(d=>({...d,[v+'_colors']:p}))}/>)}
      <p className="text-xs text-slate-400">{draft.mode==='single'
        ?'단일 테마는 라이트·다크 설정에 관계없이 같은 색상으로 표시됩니다.'
        :'각 버전의 색상은 독립적입니다. 단일로 바꾸면 편집을 시작할 때 선택된 버전의 색상만 저장됩니다.'}</p>
    </fieldset>
    <button disabled={busy} onClick={()=>void save()} className="rounded-lg bg-brand px-4 py-3 text-sm font-bold text-white disabled:opacity-50">테마 저장</button>
  </div></SessionMenuPage>;
  return <section data-catalog={mainCatalog?"theme":undefined} className={`flex flex-col ${drawer?'inu-catalog':''}`}>
    {mainCatalog ? <header className="catalog-top"><h1>테마</h1><button className="catalog-new" onClick={()=>edit()}><InterfaceIcon name="plus"/> 새 테마</button></header> : <header className="flex items-center justify-between px-3 pt-3">
      <strong className="text-white">테마 {workId?'선택 및 관리':''}</strong>
      {onClose&&<button className="text-slate-400" onClick={onClose} aria-label="닫기"><InterfaceIcon name="close" /></button>}
    </header>}
    {(!drawer||catalogScope!=='work')&&<nav aria-label="테마 목록" className="flex gap-2 overflow-x-auto px-3 py-3">
      {(['all','work','mine','hub','favorites']as const).filter(t=>mainCatalog?true:catalogScope==='work'?t==='work':catalogScope==='global'?t!=='work':true).map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)} className={`shrink-0 rounded-full px-3 py-2 text-xs ${tab===t?'bg-brand text-white':'bg-surface2 text-slate-400'}`}>{(drawer||mainCatalog)&&t==='hub'?'허브':labels[t]}</button>)}
    </nav>}
    <div className="px-3 pb-3">{mainCatalog && <InterfaceIcon name="search"/>}<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={mainCatalog?'이름, 설명, 작성자 검색':'테마 이름·설명 검색'} className="w-full rounded-lg bg-surface px-3 py-2 text-sm text-white"/></div>
    {allowWorkCreate&&workId&&(catalogScope==='work'||tab==='work')&&<fieldset disabled={busy||bulkTargets.length===0} className="mx-3 mb-3 rounded-lg border border-surface2 p-3">
      <CodeBlockStyleSelect label="상태창 유형 일괄 변경" value={bulkStyle} onChange={setBulkStyle} disabled={busy||bulkTargets.length===0}/>
      <p className="mt-2 text-xs text-slate-400">검색과 관계없이 {combinedScope?'메인 작품':'이 작품'}의 수정 가능한 테마 전체 {bulkTargets.length}개에 적용합니다.</p>
      <button type="button" onClick={()=>void applyBulkStyle()} disabled={busy||bulkTargets.length===0} className="mt-2 w-full rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy?'적용 중…':'일괄 적용'}</button>
    </fieldset>}
    {visible.length===0&&<p className="p-5 text-center text-sm text-slate-500">테마가 없습니다.</p>}
    <div className={embedded?'':'max-h-[45vh] overflow-y-auto'}>
      {visible.map((t,index)=>{
        const editable=t.work_id?(t.work_shared!==false?allowWorkCreate&&t.work_id===workId:t.owner_id===userId):t.owner_id===userId;
        const selectable=!t.work_id||scopeWorkIds.includes(t.work_id);
        const heading=combinedScope&&(index===0||visible[index-1].work_id!==t.work_id)
          ? <h4 className="px-3 py-2 text-xs font-semibold text-slate-400">{workNames[t.work_id!]??'작품'} · {t.work_id===workId?'메인 작품':`추가 ${scopeWorkIds.indexOf(t.work_id!)}순위`}</h4> : null;
        const preview = paletteFor(t, variant);
        const dual = bothVariants(t);
        const palette = preview?.palette ?? (variant === 'dark' ? DEFAULT_DARK : DEFAULT_LIGHT);
        const secondary=secondaryTextStyles(palette);
        if(drawer)return <Fragment key={t.id}>{heading}<article className="inu-list-item">
          <div className="inu-item-main"><button type="button" className="inu-item-select" disabled={!!onSelect&&!selectable} onClick={()=>selectable&&onSelect?onSelect(t):setOpened(opened===t.id?null:t.id)}><strong>{t.name}{selectedId===t.id?' · 적용 중':''}</strong><p>{t.description||'설명 없음'}</p><p>{t.work_id?(t.work_shared===false?'내 작품 전용':'작품 공용'):t.is_published?'허브 공개':'개인'} · {dual?'라이트·다크':'단일'}</p></button>{!t.work_id&&<button type="button" className="inu-icon" aria-label={`${t.name} 즐겨찾기`} aria-pressed={favorites.has(t.id)} onClick={()=>void toggleFavorite(t)}><InterfaceIcon name="star" filled={favorites.has(t.id)}/></button>}</div>
          <div className="inu-swatch-row">{([['light',t.light_colors],['dark',t.dark_colors]]as const).filter(([,p])=>!!p).map(([name,p])=><button key={name} type="button" disabled={!editable} className="inu-palette-edit" aria-label={`${t.name} ${dual?(name==='dark'?'다크':'라이트')+' 버전':'단일 테마'} 수정`} onClick={()=>edit(t,name)}><InterfaceIcon name={dual?(name==='dark'?'moon':'sun'):'palette'}/>{[p!.accent,p!.accentText,p!.main,p!.mainText,p!.secondaryText??p!.mainText].map((color,index)=><span key={index} className="inu-swatch" style={{background:color}}/>)}</button>)}</div>
          <details className="inu-small-details"><summary>관리</summary><div className="inu-item-actions">{editable&&<button type="button" onClick={()=>edit(t)}>수정</button>}{!t.work_id&&<button type="button" onClick={()=>void copy(t)}>내 테마로 복사</button>}{editable&&!t.work_id&&<button type="button" onClick={()=>void togglePublish(t)}>{t.is_published?'비공개':'허브 공개'}</button>}{editable&&<button type="button" className="inu-danger" onClick={()=>void remove(t)}>삭제</button>}</div></details>
        </article></Fragment>;
        if(mainCatalog) return <article key={t.id} className="theme-entry">
          <div className="flex items-center">
            <button className="flex flex-1 min-w-0 items-center gap-2" onClick={()=>setOpened(opened===t.id?null:t.id)}>
              <span className="theme-strip">{[palette.accent,palette.main,palette.secondaryText||palette.mainText].map((color,i)=><i key={i} style={{background:color}}/>)}</span>
              <strong className="truncate">{t.name}</strong>
            </button>
            <button onClick={()=>void toggleFavorite(t)} aria-pressed={favorites.has(t.id)} disabled={!!t.work_id} aria-label="즐겨찾기"><InterfaceIcon name="star" filled={favorites.has(t.id)}/></button>
            <button onClick={()=>setOpened(opened===t.id?null:t.id)} aria-label="테마 메뉴"><InterfaceIcon name="more"/></button>
          </div>
          <p className="catalog-description">{t.description||'설명 없음'}</p>
          <div className="catalog-meta"><b data-scope={t.work_id?'work':t.is_published?'hub':'mine'}>{t.work_id?'작품 전용':t.is_published?'허브 공개':'내 테마'}</b>
            <span className="truncate">{t.work_id?workNames[t.work_id]:t.owner_id===userId?'나':authors[t.owner_id]}</span>
            <button className="catalog-new" aria-expanded={sample===t.id} onClick={()=>setSample(sample===t.id?null:t.id)}>{sample===t.id?'접기':'미리 적용'}</button>
          </div>
          {sample===t.id && <div className="flex flex-wrap gap-2 pt-2">{[t.light_colors,t.dark_colors].map((p,i)=>p&&<div key={i} className="flex-1 rounded-xl p-3 text-sm" style={{background:p.main,color:p.mainText}}>{dual?(i?'다크':'라이트'):t.name}<p className="mt-2 rounded-lg p-2" style={{background:p.accent,color:p.accentText}}>메시지 예시</p></div>)}</div>}
          {opened===t.id && <div className="mt-3 flex flex-wrap gap-3 text-sm">
            {editable&&<button onClick={()=>edit(t)}>수정</button>}
            {editable&&!t.work_id&&<button onClick={()=>void togglePublish(t)}>{t.is_published?'비공개':'전체 공개'}</button>}
            {!t.work_id&&<button onClick={()=>void copy(t)}>내 테마로 복사</button>}
            {editable&&<button className="text-red-400" onClick={()=>void remove(t)}>삭제</button>}
          </div>}
        </article>;
        return <Fragment key={t.id}>{heading}<article className="theme-card" data-preview-variant={dual?(preview?.variant ?? variant):'single'}
          style={{backgroundColor:palette.main,color:palette.mainText}}>
          <div className="theme-card-header" style={{backgroundColor:palette.accent,color:palette.accentText}}>
            <button onClick={()=>selectable&&onSelect?onSelect(t):setOpened(opened===t.id?null:t.id)} disabled={!!onSelect&&!selectable} className="min-w-0 flex-1 text-left disabled:opacity-40" style={{color:'inherit'}}>
              <span className="block break-words text-sm font-semibold">{selectedId===t.id?'✓ ':''}{t.name}</span>
            </button>
            <div className="flex shrink-0 gap-1">
              <button onClick={()=>void toggleFavorite(t)} disabled={!!t.work_id} aria-label="즐겨찾기" className="p-1 disabled:opacity-30" style={{color:'inherit'}}><InterfaceIcon name="star" filled={favorites.has(t.id)} /></button>
              <button onClick={()=>setOpened(opened===t.id?null:t.id)} aria-label="테마 메뉴" className="p-1" style={{color:'inherit'}}><InterfaceIcon name="more" /></button>
            </div>
          </div>
          <div className="theme-card-body">
            <button type="button" onClick={()=>selectable&&onSelect?onSelect(t):setOpened(opened===t.id?null:t.id)}
              disabled={!!onSelect&&!selectable} className="block w-full text-left disabled:opacity-40" style={{color:'inherit'}}>
            <span className="block truncate text-xs" style={palette.secondaryText?{color:secondary.muted}:undefined}>{t.description||'설명 없음'}</span>
            <span className="text-[11px]" style={palette.secondaryText?{color:secondary.soft}:undefined}>{t.work_id?(t.work_shared===false?'내 작품 전용 · ':'작품 공용 · ')+(workNames[t.work_id]??'전용')+' · ':t.is_published?'허브 공개 · ':'개인 · '}<InterfaceIcon name={dual?'theme':'palette'} /> {dual?'라이트 · 다크':'단일'}</span>
            </button>
            <span className="block text-[11px]" style={{color:palette.secondaryText,opacity:secondary.chatOpacity}}>미리보기 · {dual?((preview?.variant??variant)==='dark'?'다크':'라이트'):'단일'}</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {([['light',t.light_colors],['dark',t.dark_colors]]as const).filter(([,p])=>!!p).map(([name,p])=>
              <button key={name} type="button" disabled={!editable} onClick={()=>edit(t,name)}
                aria-label={`${t.name} ${dual?(name==='dark'?'다크':'라이트')+' 버전':'단일 테마'} 수정`}
                title={editable?'눌러서 테마 수정':'수정 권한이 없는 테마입니다'}
                className="flex min-h-11 items-center gap-1 rounded-lg px-2 py-1 disabled:cursor-default"
                style={{backgroundColor:p!.main,color:p!.mainText}}>
                <span aria-hidden="true" className="text-[10px]"><InterfaceIcon name={dual?(name==='dark'?'moon':'sun'):'palette'} /></span>
                {[p!.accent,p!.accentText,p!.main,p!.mainText,p!.secondaryText??p!.mainText].map((color,i)=><span key={i} aria-hidden="true" className="h-4 w-4 rounded-sm" style={{backgroundColor:color,border:'1px solid currentColor'}}/>)}
              </button>)}
          </div>
          {opened===t.id&&<div className="mt-3 flex flex-wrap gap-2">
            {editable&&<button onClick={()=>edit(t)} className="theme-card-action rounded-lg px-3 py-2 text-xs">수정</button>}
            {editable&&!t.work_id&&<button onClick={()=>void togglePublish(t)} className="theme-card-action rounded-lg px-3 py-2 text-xs">{t.is_published?'비공개':'허브 공개'}</button>}
            {!t.work_id&&<button onClick={()=>void copy(t)} className="theme-card-action rounded-lg px-3 py-2 text-xs">내 테마로 복사</button>}
            {editable&&<button onClick={()=>void remove(t)} className="theme-card-action rounded-lg px-3 py-2 text-xs">삭제</button>}
          </div>}
          </div>
        </article></Fragment>;
      })}
    </div>
    {!mainCatalog && <button onClick={()=>edit()} className="m-3 rounded-xl border border-brand/40 py-3 text-sm font-semibold text-brand">{drawer?<InterfaceIcon name="plus" />:'＋'} {allowWorkCreate?'작품 공용 테마':combinedScope?'내 메인 작품 전용 테마':scope==='work'?'내 작품 전용 테마':'내 테마'} 제작</button>}
  </section>;
}
