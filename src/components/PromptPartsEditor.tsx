import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { showConfirmDialog } from '@/lib/dialog';
import {
  createPromptPart,
  defaultColors,
  hasScopedParts,
  joinPartsForMode,
  kinds,
  mergeAdjacentParts,
  mergeTextIntoParts,
  normalizePromptScope,
  promptScopes,
  promptSplitStrategies,
  splitPartAt,
  splitTextIntoParts,
  swapParts,
  type CustomKind,
  type PromptPart,
  type PromptPartScope,
  type PromptSplitStrategy,
} from '@/lib/promptParts';
import type { Work } from '@/types/db';

import ChoiceDropdown from './ChoiceDropdown';
import InterfaceIcon from './InterfaceIcon';

function scopeTriggerClass(_scope: PromptPartScope): string {
  return compactButton + ' max-w-[92px] text-slate-300';
}

const builtins = (Object.keys(kinds) as (keyof typeof kinds)[]).map(value => ({ value, label: kinds[value] }));
const scopeLabels: Record<PromptPartScope, string> = { common: '공통', standard: '일반', stage: '시네마' };

const button = 'rounded-lg bg-surface px-3 py-2 text-sm hover:bg-slate-500/20 disabled:opacity-40';
const compactButton = 'inline-flex min-h-8 items-center justify-center rounded-lg bg-surface px-2.5 py-1.5 text-xs sm:text-sm hover:bg-slate-500/20 disabled:opacity-40';
const iconButton = 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface text-slate-300 hover:bg-slate-500/20 disabled:opacity-40';
const area = 'prompt-block-textarea w-full resize-y rounded-lg bg-surface px-2.5 py-2.5 text-[14.5px] leading-[1.72] sm:px-3.5 sm:py-3';

async function copyPlainText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall back to execCommand below.
  }
  try {
    const el = document.createElement('textarea');
    el.value = value;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    el.style.pointerEvents = 'none';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function detectSuggestedStrategy(text: string): PromptSplitStrategy {
  if (/^#{1,3}\s+.+/m.test(text) && splitTextIntoParts(text, 'markdown').length > 1) return 'markdown';
  if (/<([A-Za-z0-9가-힣_-]+)(?:\s[^>]*)?>[\s\S]*?<\/\1>/.test(text) && splitTextIntoParts(text, 'xml').length > 1) return 'xml';
  if (/\r?\n\s*(?:---+|\*\*\*+|===+)\s*\r?\n/.test(text) && splitTextIntoParts(text, 'divider').length > 1) return 'divider';
  return 'single';
}

function AutoGrowTextarea({
  value,
  minHeight = 164,
  maxViewportRatio = 0.62,
  unlimitedHeight = false,
  inputRef,
  onPointerUp,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  minHeight?: number;
  maxViewportRatio?: number;
  unlimitedHeight?: boolean;
  inputRef?: (el: HTMLTextAreaElement | null) => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const manualResizeRef = useRef(false);
  const lastAutoHeightRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const syncHeight = () => {
      const el = ref.current;
      if (!el || manualResizeRef.current) return;
      const scroller = el.closest('.work-editor-content, .app-main, .prompt-focus-scroll');
      const prevTop = scroller ? scroller.scrollTop : null;
      el.style.height = 'auto';
      const rawH = Math.max(el.scrollHeight + 2, minHeight);
      const nextH = unlimitedHeight
        ? rawH
        : Math.min(rawH, Math.max(minHeight + 160, Math.round((typeof window !== 'undefined' ? window.innerHeight : 800) * maxViewportRatio)));
      el.style.height = `${nextH}px`;
      lastAutoHeightRef.current = nextH;
      if (scroller && prevTop !== null) scroller.scrollTop = prevTop;
    };
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [value, minHeight, maxViewportRatio, unlimitedHeight]);

  return (
    <textarea
      ref={el => {
        ref.current = el;
        inputRef?.(el);
      }}
      value={value}
      onPointerUp={event => {
        onPointerUp?.(event);
        const el = ref.current;
        if (el && lastAutoHeightRef.current !== null && Math.abs(el.offsetHeight - lastAutoHeightRef.current) > 8) {
          manualResizeRef.current = true;
        }
      }}
      {...rest}
    />
  );
}

interface Props {
  colors?: typeof defaultColors;
  work: Work;
  patch: (change: Partial<Work>) => void;
  count: (value: string, max: number) => string;
  onSave?: () => void;
  saving?: boolean;
  dirty?: boolean;
}

export default function PromptPartsEditor({
  work, patch, count, colors: defaults = defaultColors,
  onSave, saving = false, dirty = false,
}: Props) {
  const [filter, setFilter] = useState<'all' | PromptPart['type']>('all');
  const [choosing, setChoosing] = useState(false);
  const [plainLegacy, setPlainLegacy] = useState(false);
  const [splitStrategy, setSplitStrategy] = useState<PromptSplitStrategy>('single');
  const [copiedTarget, setCopiedTarget] = useState<'standard' | 'stage' | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [focusedTarget, setFocusedTarget] = useState<string | '__legacy__' | null>(null);
  const [mobileViewport, setMobileViewport] = useState<{ height: number; offsetTop: number } | null>(null);
  const focusTextareaRef = useRef<HTMLTextAreaElement>(null);
  const partTextareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const legacySegmentRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const focusLegacySegmentRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const copyTimerRef = useRef<number | null>(null);

  const doc = work.prompt_parts ?? (work.start_with_parts ? {
    mode: 'parts', parts: [{ id: 'initial', name: '', type: 'system' as const, body: work.main_prompt }],
  } : null);
  const parts = doc?.parts ?? [];
  const custom = work.prompt_parts?.customKinds ?? [];
  const choices = [...builtins.filter(c => c.value !== 'other'), ...custom, { value: 'other' as const, label: kinds.other }];
  const choiceLabelMap = Object.fromEntries(choices.map(c => [c.value, c.label]));
  const filters = [{ value: 'all' as const, label: '전체' }, ...choices];
  const colors: Record<string, string> = { ...defaults, ...Object.fromEntries(custom.map(c => [c.value, c.color])) };
  const selectedLabel = choices.find(c => c.value === filter)?.label;
  const [draft, setDraft] = useState<CustomKind | null>(null);
  const current = custom.find(c => c.value === filter);
  const duplicate = draft && filters.some(c => c.value !== draft.value && c.label.trim().toLowerCase() === draft.label.trim().toLowerCase());

  const text = work.main_prompt;
  const scoped = hasScopedParts(parts);
  const stageText = scoped ? joinPartsForMode(parts, 'stage') : text;
  const visible = parts.flatMap((part, i) => filter === 'all' || part.type === filter ? [i] : []);
  // An older client or plain-legacy editing may have edited the plain text independently.
  const matches = joinPartsForMode(parts, 'standard') === text;
  const active = doc?.mode === 'parts' && matches;
  const canUseSegmentedLegacy = !active && parts.length > 0 && matches;
  const segmentedLegacy = canUseSegmentedLegacy && !plainLegacy;

  const allVisibleCollapsed = visible.length > 0 && visible.every(i => !expandedIds[parts[i].id]);
  const focusedPartIndex = active && focusedTarget && focusedTarget !== '__legacy__'
    ? parts.findIndex(part => part.id === focusedTarget)
    : -1;
  const focusedVisiblePos = focusedPartIndex >= 0 ? visible.indexOf(focusedPartIndex) : -1;
  const focusIsLegacy = !active && focusedTarget === '__legacy__';
  const focusOpen = focusIsLegacy || focusedPartIndex >= 0;

  const splitPreview = useMemo(
    () => (choosing ? splitTextIntoParts(text, splitStrategy) : []),
    [choosing, text, splitStrategy],
  );
  const smartMergePreview = useMemo(
    () => (choosing && parts.length > 0 && !matches ? mergeTextIntoParts(parts, text) : null),
    [choosing, parts, matches, text],
  );

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    if (!focusOpen) {
      setMobileViewport(null);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('.app-dialog-backdrop, .choice-dropdown-menu')) return;
      event.preventDefault();
      setFocusedTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);

    const vv = window.visualViewport;
    const syncViewport = () => {
      if (!vv || window.innerWidth >= 640) {
        setMobileViewport(null);
        return;
      }
      setMobileViewport({ height: Math.round(vv.height), offsetTop: Math.round(vv.offsetTop) });
    };
    syncViewport();
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
    };
  }, [focusOpen]);

  useEffect(() => {
    if (!focusOpen) return;
    if (focusIsLegacy && segmentedLegacy) {
      const firstId = parts[0]?.id;
      if (firstId) focusLegacySegmentRefs.current[firstId]?.focus({ preventScroll: true });
      return;
    }
    focusTextareaRef.current?.focus({ preventScroll: true });
  }, [focusOpen, focusedTarget, focusIsLegacy, segmentedLegacy]);

  async function handleCopy(target: 'standard' | 'stage' = 'standard') {
    const content = target === 'stage' ? stageText : text;
    const ok = await copyPlainText(content);
    if (!ok) return;
    setCopiedTarget(target);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedTarget(null), 1800);
  }

  function commitKind() {
    if (!draft?.label.trim() || duplicate) return;
    const item = { ...draft, label: draft.label.trim() };
    const list = custom.some(c => c.value === item.value)
      ? custom.map(c => c.value === item.value ? item : c) : [...custom, item];
    patch({ prompt_parts: { ...work.prompt_parts, mode: 'parts', parts, customKinds: list } });
    setDraft(null);
    setFilter(item.value);
  }
  async function removeKind(item: CustomKind) {
    if (!await showConfirmDialog('유형을 삭제할까요?', '이 유형의 블록은 본문과 순서를 유지한 채 기타로 이동해요.', '삭제')) return;
    const next = parts.map(p => p.type === item.value ? { ...p, type: 'other' as const } : p);
    patch({ prompt_parts: { ...work.prompt_parts, mode: 'parts', parts: next, customKinds: custom.filter(c => c.value !== item.value) } });
    setDraft(null);
    setFilter('all');
  }
  function apply(next: PromptPart[], mode: 'parts' | 'legacy' = 'parts') {
    setChoosing(false);
    if (mode === 'parts') setPlainLegacy(false);
    const standardPrompt = joinPartsForMode(next, 'standard');
    const stagePrompt = hasScopedParts(next) ? joinPartsForMode(next, 'stage') : null;
    patch({
      main_prompt: standardPrompt,
      stage_main_prompt: stagePrompt,
      prompt_parts: { ...work.prompt_parts, mode, parts: next },
    });
  }
  function edit(index: number, change: Partial<PromptPart>) {
    apply(parts.map((item, i) => i === index ? { ...item, ...change } : item), 'parts');
  }
  function editLegacySegment(index: number, body: string) {
    const next = parts.map((item, i) => i === index ? { ...item, body } : item);
    apply(next, 'legacy');
  }
  async function removePart(partId: string) {
    if (!await showConfirmDialog('블록을 삭제할까요?', '이 블록의 이름과 본문이 삭제돼요.', '삭제')) return;
    const remaining = parts.filter(p => p.id !== partId);
    if (focusedTarget === partId) {
      const nextVisible = visible
        .map(idx => parts[idx].id)
        .filter(id => id !== partId);
      const nextTarget = focusedVisiblePos >= 0
        ? (nextVisible[focusedVisiblePos] ?? nextVisible[focusedVisiblePos - 1] ?? null)
        : null;
      setFocusedTarget(nextTarget);
    }
    apply(remaining);
  }
  function addPart(type: PromptPart['type']) {
    const created = createPromptPart('', { type });
    setExpandedIds(prev => ({ ...prev, [created.id]: true }));
    apply([...parts, created]);
  }
  function splitBlockAtCursor(index: number, el: HTMLTextAreaElement | null) {
    const part = parts[index];
    if (!part) return;
    const cursorPos = el && el.selectionStart > 0 && el.selectionStart < part.body.length
      ? el.selectionStart
      : Math.floor(part.body.length / 2);
    if (cursorPos <= 0 || cursorPos >= part.body.length) return;
    const result = splitPartAt(parts, index, cursorPos);
    if (!result) return;
    setExpandedIds(prev => ({ ...prev, [part.id]: true, [result.createdId]: true }));
    apply(result.parts);
  }
  function mergeWithNextVisible(index: number, nextIndex: number) {
    const merged = mergeAdjacentParts(parts, index, nextIndex);
    apply(merged);
  }
  function switchMode() {
    setDraft(null);
    setFilter('all');
    setFocusedTarget(null);
    if (active) {
      setPlainLegacy(false);
      setChoosing(false);
      const stagePrompt = hasScopedParts(parts) ? joinPartsForMode(parts, 'stage') : null;
      patch({
        prompt_parts: { ...work.prompt_parts, mode: 'legacy', parts },
        stage_main_prompt: stagePrompt,
      });
      return;
    }
    if (!parts.length) {
      const suggested = detectSuggestedStrategy(text);
      if (suggested !== 'single') {
        setSplitStrategy(suggested);
        setChoosing(true);
      } else {
        apply([createPromptPart(text)]);
      }
      return;
    }
    if (matches) {
      apply(parts);
      return;
    }
    setSplitStrategy(detectSuggestedStrategy(text));
    setChoosing(true);
  }
  function handleSegmentKeyDown(
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
    index: number,
    refsMap: Record<string, HTMLTextAreaElement | null>,
  ) {
    if (event.nativeEvent.isComposing) return;
    const el = event.currentTarget;
    if (el.selectionStart !== el.selectionEnd) return;
    if (event.key === 'ArrowUp' && index > 0) {
      const beforeCursor = el.value.slice(0, el.selectionStart);
      if (!beforeCursor.includes('\n')) {
        const prevPart = parts[index - 1];
        const prevEl = prevPart ? refsMap[prevPart.id] : null;
        if (prevEl) {
          event.preventDefault();
          prevEl.focus();
          const pos = prevEl.value.length;
          prevEl.setSelectionRange(pos, pos);
        }
      }
    } else if (event.key === 'ArrowDown' && index < parts.length - 1) {
      const afterCursor = el.value.slice(el.selectionEnd);
      if (!afterCursor.includes('\n')) {
        const nextPart = parts[index + 1];
        const nextEl = nextPart ? refsMap[nextPart.id] : null;
        if (nextEl) {
          event.preventDefault();
          nextEl.focus();
          nextEl.setSelectionRange(0, 0);
        }
      }
    }
  }
  function toggleCollapsed(partId: string) {
    setExpandedIds(prev => ({ ...prev, [partId]: !prev[partId] }));
  }
  function toggleAllVisible() {
    const nextExpanded = allVisibleCollapsed;
    setExpandedIds(prev => {
      const next = { ...prev };
      for (const i of visible) next[parts[i].id] = nextExpanded;
      return next;
    });
  }
  function counter(value: string, max: number) {
    return <span className={value.length > max ? 'text-amber-400 tabular-nums' : 'text-slate-400 tabular-nums'}>
      {count(value, max)}{value.length > max && ' · 권장 초과'}
    </span>;
  }

  function renderSegmentedLegacyDoc(refsMap: Record<string, HTMLTextAreaElement | null>, isFocus = false) {
    return (
      <div className={isFocus ? 'prompt-focus-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-6 sm:py-4' : 'prompt-legacy-doc rounded-xl bg-surface'}>
        {parts.map((part, i) => {
          const partScope = normalizePromptScope(part.scope);
          const typeLabel = choiceLabelMap[part.type] ?? kinds.other;
          const accent = colors[part.type] ?? defaultColors.other;
          const blockTitle = part.name.trim() || `블록 ${i + 1}`;
          return (
            <div key={part.id} className="prompt-legacy-segment">
              <div
                aria-hidden="true"
                contentEditable={false}
                onMouseDown={event => event.preventDefault()}
                className="prompt-legacy-marker select-none"
                style={{ '--prompt-accent': accent } as CSSProperties}
              >
                <span className="prompt-legacy-marker-dot" style={{ backgroundColor: accent }} />
                <span className="prompt-legacy-marker-prefix">//</span>
                <span className="prompt-legacy-marker-tag">[{typeLabel}{partScope !== 'common' ? ` · ${scopeLabels[partScope]}` : ''}]</span>
                <span className="prompt-legacy-marker-title truncate">{blockTitle}</span>
                <span className="prompt-legacy-marker-line" />
              </div>
              <AutoGrowTextarea
                inputRef={el => { refsMap[part.id] = el; }}
                rows={3}
                minHeight={72}
                unlimitedHeight
                className={isFocus
                  ? 'prompt-legacy-textarea w-full resize-none border-0 bg-transparent px-1 py-2 text-[15px] leading-[1.8]'
                  : 'prompt-legacy-textarea w-full resize-none border-0 bg-transparent px-3 py-2 text-[14.5px] leading-[1.72] sm:px-4'}
                aria-label={`레거시 구간 ${i + 1} (${blockTitle})`}
                value={part.body}
                placeholder="내용을 입력하세요."
                onKeyDown={event => handleSegmentKeyDown(event, i, refsMap)}
                onChange={e => editLegacySegment(i, e.target.value)}
              />
            </div>
          );
        })}
      </div>
    );
  }

  const focusedPart = focusedPartIndex >= 0 ? parts[focusedPartIndex] : null;
  const focusedAccent = focusedPart ? colors[focusedPart.type] : undefined;

  const focusOverlay = focusOpen ? createPortal(
    <div
      className="prompt-focus-backdrop fixed inset-0 z-[90] flex items-stretch justify-center sm:items-center sm:p-4 md:p-6"
      style={mobileViewport ? { height: `${mobileViewport.height}px`, top: `${mobileViewport.offsetTop}px`, bottom: 'auto' } : undefined}
      onClick={event => { if (event.target === event.currentTarget) setFocusedTarget(null); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={focusedPart ? `블록 ${focusedPartIndex + 1} 확대 편집` : '레거시 프롬프트 확대 편집'}
        className="prompt-focus-sheet flex h-full w-full flex-col overflow-hidden sm:h-[min(92dvh,960px)] sm:max-w-[1060px] sm:rounded-2xl"
        style={focusedAccent ? ({ '--prompt-accent': focusedAccent } as CSSProperties) : undefined}
      >
        <header className="prompt-focus-header relative z-20 flex flex-wrap items-center gap-2 border-b px-3 py-2.5 sm:px-5 sm:py-3">
          {focusedPart ? (
            <>
              <div className="order-1 flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: focusedAccent }} />
                <ChoiceDropdown
                  start
                  label={`확대 편집 블록 ${focusedPartIndex + 1} 유형`}
                  triggerClass={compactButton + ' max-w-[124px] sm:max-w-[184px]'}
                  available={choices}
                  value={focusedPart.type}
                  onChange={type => edit(focusedPartIndex, { type })}
                />
                <ChoiceDropdown
                  start
                  label={`확대 편집 블록 ${focusedPartIndex + 1} 적용 모드`}
                  triggerClass={scopeTriggerClass(normalizePromptScope(focusedPart.scope))}
                  available={promptScopes}
                  value={normalizePromptScope(focusedPart.scope)}
                  onChange={scope => edit(focusedPartIndex, { scope })}
                />
              </div>
              <input
                className="order-3 w-full min-w-0 rounded-lg bg-surface px-3 py-2 text-sm font-medium sm:order-2 sm:w-auto sm:flex-1"
                value={focusedPart.name}
                aria-label={`확대 편집 블록 ${focusedPartIndex + 1} 이름`}
                placeholder={`블록 ${focusedPartIndex + 1}`}
                onChange={e => edit(focusedPartIndex, { name: e.target.value })}
              />
            </>
          ) : (
            <strong className="order-1 mr-auto text-sm font-semibold">
              {segmentedLegacy ? '레거시 프롬프트 (경계 유지)' : '레거시 프롬프트'}
            </strong>
          )}
          <div className="order-2 ml-auto flex items-center gap-1.5 sm:order-3">
            {focusedPart && visible.length > 1 && focusedVisiblePos >= 0 && (
              <div className="flex items-center gap-0.5 rounded-lg bg-surface px-1 py-0.5 text-xs text-slate-300">
                <button
                  type="button"
                  aria-label="이전 블록으로"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-slate-500/20 disabled:opacity-35"
                  disabled={focusedVisiblePos <= 0}
                  onClick={() => setFocusedTarget(parts[visible[focusedVisiblePos - 1]].id)}
                >
                  <InterfaceIcon name="prev" />
                </button>
                <span className="px-1 tabular-nums text-[11px] text-slate-400">
                  {focusedVisiblePos + 1}/{visible.length}
                </span>
                <button
                  type="button"
                  aria-label="다음 블록으로"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-slate-500/20 disabled:opacity-35"
                  disabled={focusedVisiblePos >= visible.length - 1}
                  onClick={() => setFocusedTarget(parts[visible[focusedVisiblePos + 1]].id)}
                >
                  <InterfaceIcon name="next" />
                </button>
              </div>
            )}
            <button
              type="button"
              className={compactButton + ' gap-1'}
              onClick={() => void handleCopy('standard')}
            >
              <InterfaceIcon name={copiedTarget === 'standard' ? 'check' : 'copy'} />
              <span className="hidden sm:inline">{copiedTarget === 'standard' ? '복사됨' : '전체 복사'}</span>
            </button>
            {onSave && (
              <button
                type="button"
                disabled={saving}
                onClick={onSave}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 sm:text-sm"
              >
                <InterfaceIcon name={dirty ? 'save' : 'check'} />
                <span>{saving ? '저장 중…' : dirty ? '저장' : '저장됨'}</span>
              </button>
            )}
            <button
              type="button"
              aria-label="확대 편집 닫기"
              className={compactButton + ' gap-1'}
              onClick={() => setFocusedTarget(null)}
            >
              <InterfaceIcon name="close" />
              <span className="hidden sm:inline">닫기</span>
            </button>
          </div>
        </header>

        {focusIsLegacy && segmentedLegacy ? (
          renderSegmentedLegacyDoc(focusLegacySegmentRefs.current, true)
        ) : (
          <textarea
            ref={focusTextareaRef}
            className="prompt-focus-textarea min-h-0 w-full flex-1 resize-none border-0 bg-transparent px-4 py-3.5 text-[15px] leading-[1.8] sm:px-7 sm:py-5"
            aria-label={focusedPart ? `확대 편집 블록 ${focusedPartIndex + 1} 본문` : '확대 편집 레거시 프롬프트 본문'}
            value={focusedPart ? focusedPart.body : text}
            placeholder={focusedPart ? '블록 내용을 입력하세요.' : '롤플레잉 설정, 세계관, 캐릭터 등을 작성하세요.'}
            onChange={e => {
              if (focusedPart) edit(focusedPartIndex, { body: e.target.value });
              else patch({ main_prompt: e.target.value, stage_main_prompt: null, prompt_parts: doc ? { ...work.prompt_parts, mode: 'legacy', parts } : null });
            }}
          />
        )}

        <footer className="prompt-focus-footer flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-[11px] sm:px-6 sm:py-2.5">
          <div className="flex items-center gap-2 text-slate-400">
            <span className="tabular-nums">전체 {text.length.toLocaleString()}/32,000자</span>
            <span className="hidden text-slate-500 sm:inline">· Esc 닫기{onSave ? ' · Ctrl+S 저장' : ''}</span>
          </div>
          <div className="ml-auto flex items-center gap-3">
            {focusedPart ? counter(focusedPart.body, 6000) : counter(text, 32000)}
            {focusedPart && focusedPart.body.trim().length > 1 && (
              <button
                type="button"
                className="text-slate-300 hover:underline"
                onClick={() => splitBlockAtCursor(focusedPartIndex, focusTextareaRef.current)}
              >
                커서에서 나누기
              </button>
            )}
            {focusedPart && (
              <button
                type="button"
                className="text-red-400 hover:underline"
                onClick={() => void removePart(focusedPart.id)}
              >
                블록 삭제
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  ) : null;

  return <div className="prompt-parts-editor space-y-3 text-xs">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="mr-auto text-sm">{active ? '프롬프트 블록' : '레거시 프롬프트'}</strong>
      <button
        type="button"
        className={compactButton + ' gap-1'}
        aria-label="전체 본문 복사"
        title="경계 주석 없이 레거시 형식으로 전체 프롬프트 복사"
        onClick={() => void handleCopy('standard')}
      >
        <InterfaceIcon name={copiedTarget === 'standard' ? 'check' : 'copy'} />
        <span>{copiedTarget === 'standard' ? '복사됨' : '전체 복사'}</span>
      </button>
      {scoped && stageText !== text && (
        <button
          type="button"
          className={compactButton + ' gap-1 text-sky-300'}
          aria-label="시네마 본문 복사"
          title="시네마 모드 기준 전체 프롬프트 복사"
          onClick={() => void handleCopy('stage')}
        >
          <InterfaceIcon name={copiedTarget === 'stage' ? 'check' : 'copy'} />
          <span>{copiedTarget === 'stage' ? '복사됨' : '시네마 복사'}</span>
        </button>
      )}
      {active && visible.length > 1 && (
        <button type="button" className={compactButton} onClick={toggleAllVisible}>
          {allVisibleCollapsed ? '모두 펼치기' : '모두 접기'}
        </button>
      )}
      {!active && (
        <button
          type="button"
          className={compactButton + ' gap-1'}
          aria-label="레거시 프롬프트 확대 편집"
          onClick={() => setFocusedTarget('__legacy__')}
        >
          <InterfaceIcon name="maximize" />
          <span>확대</span>
        </button>
      )}
      {!active && canUseSegmentedLegacy && (
        <button
          type="button"
          className={compactButton}
          onClick={() => {
            setChoosing(false);
            setPlainLegacy(prev => !prev);
          }}
        >
          {plainLegacy ? '경계 주석 보기' : '순수 텍스트 편집'}
        </button>
      )}
      {!active && !segmentedLegacy && text.trim().length > 0 && !choosing && (
        <button
          type="button"
          className={compactButton}
          onClick={() => {
            setSplitStrategy(detectSuggestedStrategy(text));
            setChoosing(true);
          }}
        >
          블록으로 나누기
        </button>
      )}
      <button type="button" className={button} onClick={switchMode}>
        {active ? '레거시로 전환' : '프롬프트 블록으로 전환'}
      </button>
    </div>
    {active && <div role="group" aria-label="블록 유형 필터" className="flex flex-wrap gap-1 sm:gap-1.5">
      {filters.map(({ value, label }) => {
        const selected = filter === value;
        const total = value === 'all' ? parts.length : parts.filter(part => part.type === value).length;
        return <button key={value} type="button" aria-pressed={selected} onClick={() => { setFilter(value); setDraft(null); }}
          className={`inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border px-1.5 transition-colors sm:gap-1.5 sm:px-2.5 ${selected
            ? 'border-brand/60 bg-brand/10 text-brand font-semibold'
            : 'border-transparent bg-surface text-slate-400 hover:bg-surface2'}`}>
          {value !== 'all' && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colors[value] }} />}
          {label}<span className="text-[11px] tabular-nums opacity-80">{total}</span>
        </button>;
      })}
      <button type="button" aria-label="블록 유형 추가" className={button}
        onClick={() => setDraft({ value: `custom-${crypto.randomUUID()}`, label: '', color: '#e879b9' })}>＋</button>
      {current && <button type="button" className={button} onClick={() => setDraft(current)}>유형 편집</button>}
    </div>}
    {active && draft && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-surface2 p-2">
      <input type="color" aria-label="유형 색상" className="h-9 w-9 bg-transparent" value={draft.color}
        onChange={e => setDraft({ ...draft, color: e.target.value })} />
      <input autoFocus aria-label="유형 이름" placeholder="새 유형 이름" value={draft.label}
        className="min-w-0 flex-1 basis-32 rounded-lg bg-surface p-2 text-sm"
        onChange={e => setDraft({ ...draft, label: e.target.value })}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') { e.preventDefault(); commitKind(); }
          if (e.key === 'Escape') setDraft(null);
        }} />
      <button type="button" className="rounded-lg bg-brand px-3 py-2 text-white disabled:opacity-40"
        disabled={!draft.label.trim() || !!duplicate} onClick={commitKind}>{current?.value === draft.value ? '적용' : '추가'}</button>
      <button type="button" className={button} onClick={() => setDraft(null)}>취소</button>
      {current?.value === draft.value && <button type="button" className="p-2 text-red-400" onClick={() => void removeKind(current)}>유형 삭제</button>}
      {duplicate && <span role="alert" className="w-full text-amber-400">이미 사용 중인 이름이에요.</span>}
    </div>}
    {!active && !parts.length && !choosing && (
      <p className="text-slate-400">프롬프트 블록으로 전환하면 현재 본문을 블록으로 정리할 수 있어요.</p>
    )}
    {segmentedLegacy && (
      <p className="text-slate-400">
        경계 주석은 편집·선택되지 않으며 실제 프롬프트에도 포함되지 않아요. 수정 후 언제든 블록으로 바로 전환할 수 있어요.
      </p>
    )}
    <div className="flex flex-wrap items-center justify-between gap-1 text-slate-400">
      <span>전체 32,000자 권장</span>
      {(active || segmentedLegacy) && scoped ? (
        <span className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
          <span className="text-amber-300/90">일반 {text.length.toLocaleString()}자</span>
          <span className="text-slate-600">·</span>
          <span className="text-sky-300/90">시네마 {stageText.length.toLocaleString()}자</span>
        </span>
      ) : counter(text, 32000)}
    </div>
    {!active && choosing && <div className="space-y-3 rounded-xl border border-amber-400/60 bg-surface/40 p-3">
      <div className="space-y-1">
        <strong className="text-xs font-semibold text-amber-300">
          {parts.length > 0 && !matches ? '레거시 본문과 보관된 블록이 달라요' : '프롬프트 블록으로 가져오기'}
        </strong>
        <p className="text-slate-400">
          {parts.length > 0 && !matches
            ? '기존 블록 구조를 유지한 채 수정 내용만 반영하거나, 원하는 기준으로 새로 나눌 수 있어요.'
            : '분할 기준을 선택해 현재 본문을 블록으로 나눠보세요.'}
        </p>
      </div>

      {smartMergePreview && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand/40 bg-brand/10 p-2.5">
          <div className="space-y-0.5">
            <div className="font-medium text-white">기존 블록 구조 유지하며 수정 내용 반영</div>
            <div className="text-[11px] text-slate-300">
              {smartMergePreview.updatedCount > 0
                ? `${smartMergePreview.updatedCount}개 블록 본문이 업데이트돼요.`
                : '기존 블록 구조에 맞춰 반영돼요.'}
              {smartMergePreview.preservedStageCount > 0 && ` (시네마 전용 블록 ${smartMergePreview.preservedStageCount}개 보존)`}
            </div>
          </div>
          <button
            type="button"
            className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white"
            onClick={() => apply(smartMergePreview.parts)}
          >
            기존 블록에 반영
          </button>
        </div>
      )}

      <div className="space-y-2 rounded-lg border border-surface2 p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {promptSplitStrategies.map(option => {
            const selected = splitStrategy === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={selected}
                onClick={() => setSplitStrategy(option.value)}
                className={`rounded-lg border px-2.5 py-1 text-xs transition-colors ${selected
                  ? 'border-brand/60 bg-brand/15 text-brand font-semibold'
                  : 'border-transparent bg-surface text-slate-300 hover:bg-surface2'}`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-slate-400">
          {promptSplitStrategies.find(s => s.value === splitStrategy)?.hint} · 미리보기: <strong className="text-slate-200">{splitPreview.length}개 블록</strong>
        </p>
        {splitPreview.length > 0 && (
          <ul className="max-h-36 space-y-1 overflow-y-auto rounded-lg bg-surface/70 p-2 text-[11px]">
            {splitPreview.map((item, idx) => (
              <li key={item.id} className="flex items-center gap-2 text-slate-300">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colors[item.type] ?? defaultColors.other }} />
                <span className="min-w-0 flex-1 truncate">
                  {item.name.trim() || `블록 ${idx + 1}`}
                  <span className="ml-1.5 text-slate-500">
                    {item.body.trim().replace(/\s+/g, ' ').slice(0, 36)}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-slate-400">{item.body.length.toLocaleString()}자</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className={button}
            onClick={async () => {
              if (parts.length > 0 && !matches) {
                const confirmed = await showConfirmDialog(
                  '기존 블록을 교체할까요?',
                  `보관된 이름과 구성을 삭제하고 현재 본문을 ${splitPreview.length}개 블록으로 가져와요.`,
                  '교체',
                );
                if (!confirmed) return;
              }
              apply(splitPreview);
            }}
          >
            {splitStrategy === 'single'
              ? '현재 본문을 한 블록으로 가져오기'
              : `${splitPreview.length}개 블록으로 가져오기`}
          </button>
          {parts.length > 0 && !matches && (
            <button type="button" className={button} onClick={async () => {
              if (await showConfirmDialog('이전 블록을 복원할까요?', '레거시에서 수정한 내용은 사라져요.', '복원')) apply(parts);
            }}>이전 블록 {parts.length}개 복원</button>
          )}
          <button type="button" className={button} onClick={() => setChoosing(false)}>취소</button>
        </div>
      </div>
    </div>}
    {!active ? (
      segmentedLegacy ? (
        renderSegmentedLegacyDoc(legacySegmentRefs.current, false)
      ) : (
        <AutoGrowTextarea
          rows={18}
          minHeight={360}
          maxViewportRatio={0.72}
          className={area}
          value={text}
          placeholder="롤플레잉 설정, 세계관, 캐릭터 등을 작성하세요."
          onChange={e => patch({ main_prompt: e.target.value, stage_main_prompt: null, prompt_parts: doc ? { ...work.prompt_parts, mode: 'legacy', parts } : null })}
        />
      )
    ) : <>
      {filter !== 'all' && !visible.length && <p className="py-3 text-center text-slate-400">{selectedLabel} 블록이 없어요.</p>}
      {visible.map((i, position) => {
        const part = parts[i];
        const partScope = normalizePromptScope(part.scope);
        const collapsed = !expandedIds[part.id];
        const preview = part.body.trim().replace(/\s+/g, ' ');
        return <section
          key={part.id}
          className="prompt-block-card space-y-2 rounded-xl border border-l-[3px] p-2 sm:p-3"
          style={{ borderColor: colors[part.type], '--prompt-accent': colors[part.type] } as CSSProperties}
        >
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="order-1 flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                className={iconButton}
                aria-expanded={!collapsed}
                aria-label={collapsed ? `블록 ${i + 1} 펼치기` : `블록 ${i + 1} 접기`}
                title={collapsed ? '블록 펼치기' : '블록 접기'}
                onClick={() => toggleCollapsed(part.id)}
              >
                <InterfaceIcon name={collapsed ? 'down' : 'up'} />
              </button>
              <ChoiceDropdown start label={`블록 ${i + 1} 유형`} triggerClass={compactButton + ' max-w-[124px] sm:max-w-[184px]'}
                available={choices} value={part.type} onChange={type => edit(i, { type })} />
              <ChoiceDropdown start label={`블록 ${i + 1} 적용 모드`} triggerClass={scopeTriggerClass(partScope)}
                available={promptScopes} value={partScope} onChange={scope => edit(i, { scope })} />
            </div>
            <input
              className="order-3 w-full min-w-0 rounded-lg bg-surface px-2.5 py-2 text-sm sm:order-2 sm:w-auto sm:flex-1 sm:px-3"
              value={part.name}
              aria-label={`블록 ${i + 1} 이름`}
              placeholder={`블록 ${i + 1}`}
              onChange={e => edit(i, { name: e.target.value })}
            />
            <div className="order-2 ml-auto flex items-center gap-1 sm:order-3">
              <button
                type="button"
                aria-label={`블록 ${i + 1} 확대 편집`}
                title="전체화면으로 넓게 편집"
                className={compactButton + ' gap-1'}
                onClick={() => setFocusedTarget(part.id)}
              >
                <InterfaceIcon name="maximize" />
                <span className="hidden sm:inline">확대</span>
              </button>
              <button type="button" aria-label="위로 이동" className={compactButton} disabled={!position} onClick={() => apply(swapParts(parts, i, visible[position - 1]))}>↑</button>
              <button type="button" aria-label="아래로 이동" className={compactButton} disabled={position === visible.length - 1} onClick={() => apply(swapParts(parts, i, visible[position + 1]))}>↓</button>
              <button type="button" className={compactButton} onClick={() => void removePart(part.id)}>삭제</button>
            </div>
          </div>
          {collapsed ? (
            <button
              type="button"
              onClick={() => toggleCollapsed(part.id)}
              className="flex w-full items-center justify-between gap-3 rounded-lg bg-surface/60 px-3 py-2 text-left hover:bg-surface"
            >
              <span className="min-w-0 flex-1 truncate text-xs text-slate-400">
                {preview || '내용 없음 · 눌러서 펼치기'}
              </span>
              <span className="shrink-0 text-[11px]">{counter(part.body, 6000)}</span>
            </button>
          ) : (
            <>
              <AutoGrowTextarea
                inputRef={el => { partTextareaRefs.current[part.id] = el; }}
                rows={8}
                minHeight={164}
                maxViewportRatio={0.62}
                className={area}
                aria-label={`블록 ${i + 1} 본문`}
                value={part.body}
                placeholder="블록 내용을 입력하세요."
                onChange={e => edit(i, { body: e.target.value })}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2 text-slate-400">
                  {part.body.trim().length > 1 && (
                    <button
                      type="button"
                      className="hover:text-slate-200 hover:underline"
                      onClick={() => splitBlockAtCursor(i, partTextareaRefs.current[part.id])}
                    >
                      커서에서 나누기
                    </button>
                  )}
                  {position < visible.length - 1 && (
                    <button
                      type="button"
                      className="hover:text-slate-200 hover:underline"
                      onClick={() => mergeWithNextVisible(i, visible[position + 1])}
                    >
                      아래 블록과 합치기
                    </button>
                  )}
                </div>
                <div className="ml-auto">{counter(part.body, 6000)}</div>
              </div>
            </>
          )}
        </section>;
      })}
      <button type="button" className={button + ' w-full'} onClick={() => addPart(filter === 'all' ? 'system' : filter)}>
        ＋ {filter === 'all' ? '프롬프트' : selectedLabel} 블록 추가</button>
    </>}
    {focusOverlay}
  </div>;
}
