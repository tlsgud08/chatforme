import { useState } from 'react';
import { showConfirmDialog } from '@/lib/dialog';
import { joinParts, movePart, type PromptPart } from '@/lib/promptParts';
import type { Work } from '@/types/db';

import { kinds, defaultColors } from '@/lib/promptParts';
const button = 'rounded-lg bg-surface px-3 py-2 text-sm hover:bg-slate-500/20 disabled:opacity-40';
const area = 'w-full resize-y rounded-lg bg-surface px-4 py-3 text-sm leading-relaxed focus:ring-1 focus:ring-sky-400';
function createPart(body = ''): PromptPart {
  return { id: crypto.randomUUID(), name: '', type: 'system', body };
}

interface Props {
  colors?: typeof defaultColors;
  work: Work;
  patch: (change: Partial<Work>) => void;
  count: (value: string, max: number) => string;
}

export default function PromptPartsEditor({ work, patch, count, colors = defaultColors }: Props) {
  const [choosing, setChoosing] = useState(false);
  const doc = work.prompt_parts ?? (work.start_with_parts ? {
    mode: 'parts', parts: [{ id: 'initial', name: '', type: 'system' as const, body: work.main_prompt }],
  } : null);
  const parts = doc?.parts ?? [];
  const text = work.main_prompt;
  // An older client may have edited the plain text independently.
  const matches = joinParts(parts) === text;
  const active = doc?.mode === 'parts' && matches;

  function apply(next: PromptPart[]) {
    setChoosing(false);
    patch({ main_prompt: joinParts(next), prompt_parts: { mode: 'parts', parts: next } });
  }
  function edit(index: number, change: Partial<PromptPart>) {
    apply(parts.map((item, i) => i === index ? { ...item, ...change } : item));
  }
  function switchMode() {
    if (active) patch({ prompt_parts: { mode: 'legacy', parts } });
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
      <strong className="mr-auto text-sm">{active ? '프롬프트 파트' : '레거시 프롬프트'}</strong>
      <button type="button" className={button} onClick={switchMode}>
        {active ? '레거시로 전환' : '파트로 전환'}
      </button>
    </div>
    <p className="text-slate-400">{active
      ? '이름과 유형은 편집용이에요. 본문만 위에서부터 한 줄씩 띄워 전송해요. 레거시로 바꿔도 파트 구성은 보관돼요.'
      : parts.length ? '이전 파트 구성이 보관되어 있어요.' : '파트로 전환하면 현재 본문이 첫 번째 파트에 들어가요.'}</p>
    <div className="flex flex-wrap justify-between gap-1 text-slate-400">
      <span>전체 32,000자 권장 (제한 없음)</span>{counter(text, 32000)}
    </div>
    {!active && choosing && <div className="space-y-2 rounded-lg border border-amber-400/60 p-3">
      <p>레거시 본문과 보관된 파트가 달라요. 선택한 내용만 다음 저장 시 남아요.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={async () => {
          if (await showConfirmDialog('기존 파트를 교체할까요?', '보관된 이름과 구성을 삭제하고 현재 본문을 한 파트로 가져와요.', '교체')) apply([createPart(text)]);
        }}>현재 본문을 한 파트로 가져오기</button>
        <button type="button" className={button} onClick={async () => {
          if (await showConfirmDialog('이전 파트를 복원할까요?', '레거시에서 수정한 내용은 사라져요.', '복원')) apply(parts);
        }}>이전 파트 {parts.length}개 복원</button>
        <button type="button" className={button} onClick={() => setChoosing(false)}>취소</button>
      </div>
    </div>}
    {!active ? <textarea rows={18} className={area} value={text}
      placeholder="롤플레잉 설정, 세계관, 캐릭터 등을 작성하세요."
      onChange={e => patch({ main_prompt: e.target.value, prompt_parts: doc ? { mode: 'legacy', parts } : null })} />
    : <>
      {parts.map((part, i) => <section key={part.id} className="space-y-2 rounded-xl border p-3" style={{ borderColor: colors[part.type] }}>
        <div className="flex flex-wrap items-center gap-2">
          <select className={button} aria-label={`파트 ${i+1} 유형`} value={part.type}
            onChange={e => edit(i, { type: e.target.value as PromptPart['type'] })}>
            {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <input className="min-w-0 flex-1 basis-32 rounded-lg bg-surface p-2 text-sm" value={part.name}
            aria-label={`파트 ${i+1} 이름`} placeholder={`파트 ${i+1}`} onChange={e => edit(i, { name: e.target.value })}/>
          <div className="ml-auto flex gap-1">
            <button type="button" aria-label="위로 이동" className={button} disabled={!i} onClick={() => apply(movePart(parts,i,-1))}>↑</button>
            <button type="button" aria-label="아래로 이동" className={button} disabled={i===parts.length-1} onClick={() => apply(movePart(parts,i,1))}>↓</button>
            <button type="button" className={button} onClick={async () => {
              if (await showConfirmDialog('파트를 삭제할까요?', '이 파트의 이름과 본문이 삭제돼요.', '삭제')) apply(parts.filter(p => p.id !== part.id));
            }}>삭제</button>
          </div>
        </div>
        <textarea rows={9} className={area} aria-label={`파트 ${i+1} 본문`} value={part.body}
          placeholder="파트 내용을 입력하세요." onChange={e => edit(i, { body: e.target.value })}/>
        <div className="text-right">{counter(part.body, 6000)}</div>
      </section>)}
      <button type="button" className={button + ' w-full'} onClick={() => apply([...parts, createPart()])}>＋ 프롬프트 파트 추가</button>
    </>}
  </div>;
}
