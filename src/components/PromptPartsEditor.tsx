import { useState } from 'react';
import { showConfirmDialog } from '@/lib/dialog';
import { joinParts, swapParts, type PromptPart, type CustomKind } from '@/lib/promptParts';
import type { Work } from '@/types/db';

import { kinds, defaultColors } from '@/lib/promptParts';
import ChoiceDropdown from './ChoiceDropdown';

const builtins = (Object.keys(kinds) as (keyof typeof kinds)[]).map(value => ({ value, label: kinds[value] }));

const button = 'rounded-lg bg-surface px-3 py-2 text-sm hover:bg-slate-500/20 disabled:opacity-40';
const area = 'w-full resize-y rounded-lg bg-surface px-4 py-3 text-sm leading-relaxed';
function createPart(body = ''): PromptPart {
  return { id: crypto.randomUUID(), name: '', type: 'system', body };
}

interface Props {
  colors?: typeof defaultColors;
  work: Work;
  patch: (change: Partial<Work>) => void;
  count: (value: string, max: number) => string;
}

export default function PromptPartsEditor({ work, patch, count, colors: defaults = defaultColors }: Props) {
  const [filter, setFilter] = useState<'all' | PromptPart['type']>('all');
  const [choosing, setChoosing] = useState(false);
  const doc = work.prompt_parts ?? (work.start_with_parts ? {
    mode: 'parts', parts: [{ id: 'initial', name: '', type: 'system' as const, body: work.main_prompt }],
  } : null);
  const parts = doc?.parts ?? [];
  const custom = work.prompt_parts?.customKinds ?? [];
  const choices = [...builtins.filter(c => c.value !== 'other'), ...custom, {value:'other' as const, label:kinds.other}];
  const filters = [{ value:'all' as const, label:'전체' }, ...choices];
  const colors: Record<string,string> = { ...defaults, ...Object.fromEntries(custom.map(c=>[c.value,c.color])) };
  const selectedLabel = choices.find(c=>c.value===filter)?.label;
  const [draft, setDraft] = useState<CustomKind | null>(null);
  const current = custom.find(c=>c.value===filter);
  const duplicate = draft && filters.some(c=>c.value!==draft.value && c.label.trim().toLowerCase()===draft.label.trim().toLowerCase());
  function commitKind() {
    if (!draft?.label.trim() || duplicate) return;
    const item = {...draft,label:draft.label.trim()};
    const list = custom.some(c=>c.value===item.value)
      ? custom.map(c=>c.value===item.value ? item : c) : [...custom,item];
    patch({prompt_parts:{mode:'parts',parts,customKinds:list}});
    setDraft(null);
    setFilter(item.value);
  }
  async function removeKind(item: CustomKind) {
    if (!await showConfirmDialog('유형을 삭제할까요?', '이 유형의 블록은 본문과 순서를 유지한 채 기타로 이동해요.', '삭제')) return;
    const next = parts.map(p=>p.type===item.value ? {...p,type:'other' as const} : p);
    patch({prompt_parts:{mode:'parts',parts:next,customKinds:custom.filter(c=>c.value!==item.value)}});
    setDraft(null);
    setFilter('all');
  }
  const text = work.main_prompt;
  const visible = parts.flatMap((part, i) => filter === 'all' || part.type === filter ? [i] : []);
  // An older client may have edited the plain text independently.
  const matches = joinParts(parts) === text;
  const active = doc?.mode === 'parts' && matches;

  function apply(next: PromptPart[]) {
    setChoosing(false);
    patch({ main_prompt: joinParts(next), prompt_parts: { ...work.prompt_parts, mode: 'parts', parts: next } });
  }
  function edit(index: number, change: Partial<PromptPart>) {
    apply(parts.map((item, i) => i === index ? { ...item, ...change } : item));
  }
  function switchMode() {
    setDraft(null);
    setFilter('all');
    if (active) patch({ prompt_parts: { ...work.prompt_parts, mode: 'legacy', parts } });
    else if (!parts.length) apply([createPart(text)]);
    else if (matches) apply(parts);
    else setChoosing(true);
  }
  function counter(value: string, max: number) {
    return <span className={value.length > max ? 'text-amber-400' : 'text-slate-400'}>
      {count(value, max)}{value.length > max && ' · 권장 초과'}
    </span>;
  }

  return <div className="space-y-3 text-xs">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="mr-auto text-sm">{active ? '프롬프트 블록' : '레거시 프롬프트'}</strong>
      <button type="button" className={button} onClick={switchMode}>
        {active ? '레거시로 전환' : '프롬프트 블록으로 전환'}
      </button>
    </div>
    {active && <div role="group" aria-label="블록 유형 필터" className="flex flex-wrap gap-1 sm:gap-1.5">
      {filters.map(({ value, label }) => {
        const selected = filter === value;
        const total = value === 'all' ? parts.length : parts.filter(part => part.type === value).length;
        return <button key={value} type="button" aria-pressed={selected} onClick={() => {setFilter(value); setDraft(null);}}
          className={`inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border px-1.5 transition-colors sm:gap-1.5 sm:px-2.5 ${selected
            ? 'border-brand/60 bg-brand/10 text-brand font-semibold'
            : 'border-transparent bg-surface text-slate-400 hover:bg-surface2'}`}>
          {value !== 'all' && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colors[value] }} />}
          {label}<span className="text-[11px] tabular-nums opacity-80">{total}</span>
        </button>;
      })}
      <button type="button" aria-label="블록 유형 추가" className={button}
        onClick={() => setDraft({value:`custom-${crypto.randomUUID()}`,label:'',color:'#e879b9'})}>＋</button>
      {current && <button type="button" className={button} onClick={()=>setDraft(current)}>유형 편집</button>}
    </div>}
    {active && draft && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-surface2 p-2">
      <input type="color" aria-label="유형 색상" className="h-9 w-9 bg-transparent" value={draft.color}
        onChange={e=>setDraft({...draft,color:e.target.value})}/>
      <input autoFocus aria-label="유형 이름" placeholder="새 유형 이름" value={draft.label}
        className="min-w-0 flex-1 basis-32 rounded-lg bg-surface p-2 text-sm"
        onChange={e=>setDraft({...draft,label:e.target.value})}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return;
          if(e.key==='Enter'){e.preventDefault();commitKind();}
          if(e.key==='Escape')setDraft(null);
        }}/>
      <button type="button" className="rounded-lg bg-brand px-3 py-2 text-white disabled:opacity-40"
        disabled={!draft.label.trim() || !!duplicate} onClick={commitKind}>{current?.value===draft.value?'적용':'추가'}</button>
      <button type="button" className={button} onClick={()=>setDraft(null)}>취소</button>
      {current?.value===draft.value && <button type="button" className="p-2 text-red-400" onClick={()=>void removeKind(current)}>유형 삭제</button>}
      {duplicate && <span role="alert" className="w-full text-amber-400">이미 사용 중인 이름이에요.</span>}
    </div>}
    {!active && !parts.length && <p className="text-slate-400">프롬프트 블록으로 전환하면 현재 본문이 첫 번째 블록에 들어가요.</p>}
    <div className="flex flex-wrap justify-between gap-1 text-slate-400">
      <span>전체 32,000자 권장</span>{counter(text, 32000)}
    </div>
    {!active && choosing && <div className="space-y-2 rounded-lg border border-amber-400/60 p-3">
      <p>레거시 본문과 보관된 블록이 달라요. 선택한 내용만 다음 저장 시 남아요.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={async () => {
          if (await showConfirmDialog('기존 블록을 교체할까요?', '보관된 이름과 구성을 삭제하고 현재 본문을 한 블록으로 가져와요.', '교체')) apply([createPart(text)]);
        }}>현재 본문을 한 블록으로 가져오기</button>
        <button type="button" className={button} onClick={async () => {
          if (await showConfirmDialog('이전 블록을 복원할까요?', '레거시에서 수정한 내용은 사라져요.', '복원')) apply(parts);
        }}>이전 블록 {parts.length}개 복원</button>
        <button type="button" className={button} onClick={() => setChoosing(false)}>취소</button>
      </div>
    </div>}
    {!active ? <textarea rows={18} className={area} value={text}
      placeholder="롤플레잉 설정, 세계관, 캐릭터 등을 작성하세요."
      onChange={e => patch({ main_prompt: e.target.value, prompt_parts: doc ? { ...work.prompt_parts, mode: 'legacy', parts } : null })} />
    : <>
      {filter !== 'all' && !visible.length && <p className="py-3 text-center text-slate-400">{selectedLabel} 블록이 없어요.</p>}
      {visible.map((i, position) => {
        const part = parts[i];
        return <section key={part.id} className="space-y-2 rounded-xl border p-3" style={{ borderColor: colors[part.type] }}>
          <div className="flex flex-wrap items-center gap-2">
            <ChoiceDropdown start label={`블록 ${i+1} 유형`} triggerClass={button}
              available={choices} value={part.type} onChange={type => edit(i, { type })} />
            <input className="min-w-0 flex-1 basis-32 rounded-lg bg-surface p-2 text-sm" value={part.name}
              aria-label={`블록 ${i+1} 이름`} placeholder={`블록 ${i+1}`} onChange={e => edit(i, { name: e.target.value })}/>
            <div className="ml-auto flex gap-1">
              <button type="button" aria-label="위로 이동" className={button} disabled={!position} onClick={() => apply(swapParts(parts, i, visible[position - 1]))}>↑</button>
              <button type="button" aria-label="아래로 이동" className={button} disabled={position === visible.length - 1} onClick={() => apply(swapParts(parts, i, visible[position + 1]))}>↓</button>
              <button type="button" className={button} onClick={async () => {
                if (await showConfirmDialog('블록을 삭제할까요?', '이 블록의 이름과 본문이 삭제돼요.', '삭제')) apply(parts.filter(p => p.id !== part.id));
              }}>삭제</button>
            </div>
          </div>
          <textarea rows={9} className={area} aria-label={`블록 ${i+1} 본문`} value={part.body}
            placeholder="블록 내용을 입력하세요." onChange={e => edit(i, { body: e.target.value })}/>
          <div className="text-right">{counter(part.body, 6000)}</div>
        </section>;
      })}
      <button type="button" className={button + ' w-full'} onClick={() => apply([...parts, { ...createPart(), type: filter === 'all' ? 'system' : filter }])}>
        ＋ {filter === 'all' ? '프롬프트' : selectedLabel} 블록 추가</button>
    </>}
  </div>;
}
