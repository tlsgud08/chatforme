import { useMemo, useState } from 'react';
import {
  buildLegacyImageUrl,
  findStageCharacterBySpeaker,
  getEffectiveCharacterEmotions,
  hasLegacyTemplatePlaceholders,
  moveStageListItem,
  parseBulkLegacyCharacterCodes,
  type StageCharacter,
  type StageCharacterResolutionContext,
  type StageLegacyImageLinkConfig,
  type StageSharedEmotionSlot,
} from '@/lib/stageConfig';
import InterfaceIcon from './InterfaceIcon';
import Toggle from './Toggle';

interface Props {
  characters: StageCharacter[];
  sharedEmotionsEnabled: boolean;
  sharedEmotions: StageSharedEmotionSlot[];
  legacyImageLink: StageLegacyImageLinkConfig | undefined;
  onToggleSharedEmotions: (enabled: boolean) => void;
  onChangeSharedEmotions: (next: StageSharedEmotionSlot[]) => void;
  onImportSharedEmotions: () => void;
  onChangeLegacyImageLink: (next: StageLegacyImageLinkConfig) => void;
  onApplyBulkLegacyCodes: (entries: { name: string; code: string }[], createMissing: boolean) => void;
}

export default function StageSlotSharingPanels({
  characters,
  sharedEmotionsEnabled,
  sharedEmotions,
  legacyImageLink,
  onToggleSharedEmotions,
  onChangeSharedEmotions,
  onImportSharedEmotions,
  onChangeLegacyImageLink,
  onApplyBulkLegacyCodes,
}: Props) {
  const legacyEnabled = legacyImageLink?.enabled === true;
  const legacyTemplate = legacyImageLink?.url_template ?? '';
  const legacyDefaultSlotCode = legacyImageLink?.default_slot_code ?? '';

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkCreateMissing, setBulkCreateMissing] = useState(true);
  const [bulkFeedback, setBulkFeedback] = useState('');

  const hasExistingIndividualEmotions = useMemo(
    () => characters.some(ch => ch.emotions.some(em => em.name.trim())),
    [characters],
  );

  const resolutionContext: StageCharacterResolutionContext = useMemo(
    () => ({
      shared_emotions_enabled: sharedEmotionsEnabled,
      shared_emotions: sharedEmotions,
      legacy_image_link: legacyImageLink,
    }),
    [sharedEmotionsEnabled, sharedEmotions, legacyImageLink],
  );

  // Count how many characters resolve an active image for each shared slot.
  const sharedSlotCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!sharedEmotionsEnabled || sharedEmotions.length === 0) return counts;
    for (const def of sharedEmotions) counts[def.id] = 0;
    for (const ch of characters) {
      const effective = getEffectiveCharacterEmotions(ch, resolutionContext);
      for (const slot of effective) {
        if (slot.is_shared && slot.resolved_image_url) {
          counts[slot.id] = (counts[slot.id] ?? 0) + 1;
        }
      }
    }
    return counts;
  }, [characters, sharedEmotionsEnabled, sharedEmotions, resolutionContext]);

  const templateStatus = useMemo(() => {
    const trimmed = legacyTemplate.trim();
    if (!trimmed) return { kind: 'empty' as const, previewUrl: '', sampleChar: 'ak', sampleSlot: '1' };
    const { hasChar, hasSlot } = hasLegacyTemplatePlaceholders(trimmed);
    const sampleChar = characters.find(c => c.legacy_code?.trim())?.legacy_code?.trim() || 'ak';
    const sampleSlot = (sharedEmotionsEnabled
      ? sharedEmotions.find(s => s.legacy_code?.trim())?.legacy_code?.trim()
      : characters.flatMap(c => c.emotions).find(e => e.legacy_code?.trim())?.legacy_code?.trim())
      || legacyDefaultSlotCode.trim()
      || '1';
    if (!hasChar || !hasSlot) {
      return { kind: 'missing-placeholder' as const, previewUrl: '', sampleChar, sampleSlot, hasChar, hasSlot };
    }
    const previewUrl = buildLegacyImageUrl(
      { enabled: true, url_template: trimmed, default_slot_code: legacyDefaultSlotCode },
      sampleChar,
      sampleSlot,
    );
    if (!previewUrl) {
      return { kind: 'invalid-url' as const, previewUrl: '', sampleChar, sampleSlot };
    }
    return { kind: 'valid' as const, previewUrl, sampleChar, sampleSlot };
  }, [legacyTemplate, legacyDefaultSlotCode, characters, sharedEmotionsEnabled, sharedEmotions]);

  const parsedBulk = useMemo(() => parseBulkLegacyCharacterCodes(bulkText), [bulkText]);
  const bulkMatchSummary = useMemo(() => {
    let matched = 0;
    let missing = 0;
    for (const entry of parsedBulk) {
      if (findStageCharacterBySpeaker(characters, entry.name)) matched += 1;
      else missing += 1;
    }
    return { matched, missing };
  }, [parsedBulk, characters]);

  function updateLegacy(patch: Partial<StageLegacyImageLinkConfig>) {
    onChangeLegacyImageLink({
      enabled: legacyEnabled,
      url_template: legacyTemplate,
      ...(legacyDefaultSlotCode ? { default_slot_code: legacyDefaultSlotCode } : {}),
      ...patch,
    });
  }

  function insertPlaceholder(token: '{char}' | '{slot}') {
    const trimmed = legacyTemplate;
    if (!trimmed) {
      updateLegacy({
        url_template: 'https://example.com/{char}/{slot}.webp',
      });
      return;
    }
    const needsSlash = !trimmed.endsWith('/') && !trimmed.endsWith('=') && !trimmed.endsWith('_') && !trimmed.endsWith('-');
    updateLegacy({ url_template: `${trimmed}${needsSlash ? '/' : ''}${token}` });
  }

  function addSharedSlot() {
    const next: StageSharedEmotionSlot = {
      id: crypto.randomUUID(),
      name: '',
    };
    onChangeSharedEmotions([...sharedEmotions, next]);
  }

  function patchSharedSlot(id: string, change: Partial<StageSharedEmotionSlot>) {
    onChangeSharedEmotions(
      sharedEmotions.map(slot => {
        if (slot.id !== id) return slot;
        const next: StageSharedEmotionSlot = { ...slot, ...change };
        if ('description' in change && !change.description?.trim()) delete next.description;
        if ('legacy_code' in change && !change.legacy_code?.trim()) delete next.legacy_code;
        return next;
      }),
    );
  }

  function removeSharedSlot(id: string) {
    onChangeSharedEmotions(sharedEmotions.filter(slot => slot.id !== id));
  }

  function moveSharedSlot(fromIndex: number, toIndex: number) {
    onChangeSharedEmotions(moveStageListItem(sharedEmotions, fromIndex, toIndex));
  }

  function handleApplyBulk() {
    if (parsedBulk.length === 0) return;
    onApplyBulkLegacyCodes(parsedBulk, bulkCreateMissing);
    const addedCount = bulkCreateMissing ? bulkMatchSummary.missing : 0;
    setBulkFeedback(
      `기존 인물 ${bulkMatchSummary.matched}명 적용${addedCount > 0 ? ` · 새 인물 ${addedCount}명 추가` : ''} 완료`,
    );
    setBulkText('');
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Compact two-toggle control card */}
      <div className="overflow-hidden rounded-xl border border-surface2 bg-surface divide-y divide-surface2/80">
        <div className="flex items-center justify-between gap-3 px-3.5 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-white">인물 간 상태 슬롯 공유</span>
              {sharedEmotionsEnabled && (
                <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-medium text-brand">
                  공용 {sharedEmotions.length}개
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
              상태 이름·설명을 한 번만 정의해 모든 인물이 공유해요. 비워둔 슬롯은 기본 스탠딩으로 표시됩니다.
            </p>
          </div>
          <Toggle
            checked={sharedEmotionsEnabled}
            onChange={onToggleSharedEmotions}
            aria-label="인물 간 상태 슬롯 공유"
          />
        </div>

        <div className="flex items-center justify-between gap-3 px-3.5 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-white">레거시 이미지 링크</span>
              {legacyEnabled && (
                <span className="stage-legacy-badge rounded-full px-2 py-0.5 text-[10px] font-medium">
                  패턴 조합
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
              URL 템플릿과 인물 코드·슬롯 코드로 이미지 링크를 자동 조합해요.
            </p>
          </div>
          <Toggle
            checked={legacyEnabled}
            onChange={enabled => updateLegacy({ enabled })}
            aria-label="레거시 이미지 링크 사용"
          />
        </div>
      </div>

      {/* Legacy URL Template Panel — strictly hidden when toggle is OFF */}
      {legacyEnabled && (
        <section
          aria-label="레거시 이미지 링크 설정"
          className="space-y-3 rounded-xl border border-emerald-500/30 bg-surface p-3.5 sm:p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-semibold text-white">레거시 이미지 링크 패턴</h3>
              {templateStatus.kind === 'valid' && (
                <span className="stage-legacy-badge rounded-full px-2 py-0.5 text-[10px] font-medium">
                  패턴 정상
                </span>
              )}
              {templateStatus.kind === 'missing-placeholder' && (
                <span className="stage-warn-badge rounded-full px-2 py-0.5 text-[10px] font-medium">
                  {!templateStatus.hasChar && !templateStatus.hasSlot
                    ? '{char} · {slot} 필요'
                    : !templateStatus.hasChar
                      ? '{char} 필요'
                      : '{slot} 필요'}
                </span>
              )}
              {templateStatus.kind === 'invalid-url' && (
                <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-medium text-red-400">
                  http(s):// 형식 확인
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => { setBulkOpen(prev => !prev); setBulkFeedback(''); }}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                bulkOpen
                  ? 'bg-brand/15 text-brand ring-1 ring-brand/40'
                  : 'bg-surface2 text-slate-300 hover:text-white'
              }`}
            >
              {bulkOpen ? '일괄 입력 닫기' : '이름=코드 일괄 입력'}
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-slate-300">URL 템플릿</label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => insertPlaceholder('{char}')}
                  className="stage-char-code-badge rounded-md px-2 py-0.5 font-mono text-[10px] font-medium hover:opacity-85"
                >
                  + {'{char}'}
                </button>
                <button
                  type="button"
                  onClick={() => insertPlaceholder('{slot}')}
                  className="stage-legacy-badge rounded-md px-2 py-0.5 font-mono text-[10px] font-medium hover:opacity-85"
                >
                  + {'{slot}'}
                </button>
              </div>
            </div>
            <input
              value={legacyTemplate}
              onChange={e => updateLegacy({ url_template: e.target.value })}
              placeholder="https://cyberpunk.cheongwon2.uk/{char}/{slot}.webp"
              aria-label="레거시 이미지 URL 템플릿"
              className="w-full rounded-lg bg-surface2 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 outline-none focus:ring-1 focus:ring-brand/60"
            />
            <p className="text-[11px] text-slate-500">
              <code className="stage-char-code-badge rounded px-1">{'{char}'}</code>는 인물 코드,{' '}
              <code className="stage-legacy-badge rounded px-1">{'{slot}'}</code>(또는 <code className="stage-legacy-badge rounded px-1">{'{var}'}</code>)는 슬롯 코드로 치환되며 대소문자를 구별해요.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,11rem)_1fr]">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                기본 스탠딩 슬롯 코드 <span className="font-normal text-slate-500">(선택)</span>
              </label>
              <input
                value={legacyDefaultSlotCode}
                onChange={e => updateLegacy({ default_slot_code: e.target.value })}
                placeholder="예: 0 또는 1"
                aria-label="기본 스탠딩 슬롯 코드"
                className="w-full rounded-lg bg-surface2 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 outline-none focus:ring-1 focus:ring-brand/60"
              />
            </div>

            <div className="flex flex-col justify-center rounded-lg border border-surface2 bg-surface2/55 px-3 py-2">
              <span className="text-[10px] font-medium text-slate-400">
                조합 미리보기 ({templateStatus.sampleChar} / {templateStatus.sampleSlot})
              </span>
              {templateStatus.kind === 'valid' ? (
                <code className="stage-legacy-code mt-0.5 break-all font-mono text-[11px]">
                  {templateStatus.previewUrl}
                </code>
              ) : (
                <span className="mt-0.5 text-[11px] text-slate-500">
                  {templateStatus.kind === 'empty'
                    ? '위 템플릿을 입력하면 자동 조합 예시가 표시돼요.'
                    : templateStatus.kind === 'missing-placeholder'
                      ? '템플릿에 {char}와 {slot}(또는 {var}) 변수를 모두 포함해 주세요.'
                      : 'http:// 또는 https://로 시작하는 올바른 URL 형식을 입력해 주세요.'}
                </span>
              )}
            </div>
          </div>

          {bulkOpen && (
            <div className="space-y-2 rounded-lg border border-surface2 bg-surface2/50 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-200">인물 코드 목록 붙여넣기</span>
                <span className="text-[11px] text-slate-400">
                  {parsedBulk.length > 0
                    ? `인식 ${parsedBulk.length}명 (기존 ${bulkMatchSummary.matched} · 신규 ${bulkMatchSummary.missing})`
                    : '이름=코드 형식'}
                </span>
              </div>
              <textarea
                rows={4}
                value={bulkText}
                onChange={e => { setBulkText(e.target.value); setBulkFeedback(''); }}
                placeholder={'# 예시 (# 주석은 자동 무시)\n아리사카 쿠즈노하=ak\n아리사카 미키오=am\n아리사카 미야코=ay'}
                aria-label="인물 코드 일괄 입력 목록"
                className="w-full resize-y rounded-lg bg-surface px-3 py-2 font-mono text-xs text-white placeholder-slate-500 outline-none focus:ring-1 focus:ring-brand/60"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={bulkCreateMissing}
                    onChange={e => setBulkCreateMissing(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-brand"
                  />
                  <span>등록되지 않은 인물도 자동으로 추가</span>
                </label>
                <button
                  type="button"
                  disabled={parsedBulk.length === 0}
                  onClick={handleApplyBulk}
                  className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white transition-opacity disabled:opacity-40"
                >
                  코드 일괄 적용
                </button>
              </div>
              {bulkFeedback && (
                <p className="stage-legacy-code text-[11px] font-medium">{bulkFeedback}</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Shared Status Slots Panel — strictly hidden when toggle is OFF */}
      {sharedEmotionsEnabled && (
        <section
          aria-label="공용 상태 슬롯 관리"
          className="space-y-3 rounded-xl border border-brand/30 bg-surface p-3.5 sm:p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-white">
                공용 상태 슬롯 ({sharedEmotions.length})
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-400">
                여기서 등록한 상태 이름·설명{legacyEnabled ? '·슬롯 코드' : ''}가 모든 인물 카드에 자동으로 반영돼요.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {sharedEmotions.length === 0 && hasExistingIndividualEmotions && (
                <button
                  type="button"
                  onClick={onImportSharedEmotions}
                  className="rounded-lg bg-surface2 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-surface2/80"
                >
                  기존 슬롯 가져오기
                </button>
              )}
              <button
                type="button"
                onClick={addSharedSlot}
                className="rounded-lg bg-brand px-2.5 py-1.5 text-xs font-semibold text-white"
              >
                + 공용 상태 추가
              </button>
            </div>
          </div>

          {sharedEmotions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-surface2 bg-surface2/25 px-3 py-4 text-center text-[11px] text-slate-400">
              공용 상태 슬롯이 아직 없어요.{' '}
              <strong className="font-medium text-slate-200">+ 공용 상태 추가</strong>로 표정·복장·상황 슬롯을 한 번만 만들어 두세요.
            </div>
          ) : (
            <div className="space-y-2">
              {sharedEmotions.map((slot, idx) => {
                const connected = sharedSlotCounts[slot.id] ?? 0;
                const total = characters.length;
                const slotLabel = slot.name.trim() || `공용 상태 ${idx + 1}`;
                return (
                  <div
                    key={slot.id}
                    className="flex flex-col gap-2 rounded-lg border border-surface2/80 bg-surface2/50 p-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
                      <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-surface px-1.5 font-mono text-[10px] font-semibold text-slate-400">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <input
                        value={slot.name}
                        onChange={e => patchSharedSlot(slot.id, { name: e.target.value })}
                        placeholder="상태 이름 (예: 웃음, 분노, 교복)"
                        aria-label={`공용 상태 ${idx + 1} 이름`}
                        className="min-w-[120px] flex-1 rounded-lg bg-surface px-2.5 py-1.5 text-xs text-white outline-none focus:ring-1 focus:ring-brand/60"
                      />
                      {legacyEnabled && (
                        <input
                          value={slot.legacy_code ?? ''}
                          onChange={e => patchSharedSlot(slot.id, { legacy_code: e.target.value })}
                          placeholder="코드 (예: 1)"
                          aria-label={`${slotLabel} 슬롯 코드`}
                          className="stage-legacy-code w-24 shrink-0 rounded-lg bg-surface px-2.5 py-1.5 font-mono text-xs placeholder-slate-500 outline-none focus:ring-1 focus:ring-emerald-500/60 sm:w-28"
                        />
                      )}
                      {total > 0 && (
                        <span
                          className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-medium tabular-nums ${
                            connected > 0
                              ? 'bg-brand/15 text-brand'
                              : 'bg-surface text-slate-500'
                          }`}
                          title={`전체 ${total}명 중 ${connected}명의 이미지가 연결되어 있어요`}
                        >
                          {connected}/{total}명
                        </span>
                      )}
                      <div className="ml-auto flex shrink-0 items-center gap-1 sm:ml-0">
                        <button
                          type="button"
                          aria-label={`${slotLabel} 위로 이동`}
                          title="위로 이동"
                          disabled={idx === 0}
                          onClick={() => moveSharedSlot(idx, idx - 1)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-surface text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={`${slotLabel} 아래로 이동`}
                          title="아래로 이동"
                          disabled={idx === sharedEmotions.length - 1}
                          onClick={() => moveSharedSlot(idx, idx + 1)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-surface text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          aria-label={`${slotLabel} 삭제`}
                          title="삭제"
                          onClick={() => removeSharedSlot(slot.id)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-surface text-red-400 hover:bg-red-500/15"
                        >
                          <InterfaceIcon name="close" />
                        </button>
                      </div>
                    </div>
                    <input
                      value={slot.description ?? ''}
                      onChange={e => patchSharedSlot(slot.id, { description: e.target.value })}
                      placeholder="설명 (선택 · AI 프롬프트에 공용으로 전달, 예: 화가 나거나 적대적인 표정)"
                      aria-label={`${slotLabel} 설명`}
                      className="w-full rounded-lg bg-surface px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 outline-none focus:ring-1 focus:ring-brand/60"
                    />
                  </div>
                );
              })}

              {sharedEmotions.length >= 3 && (
                <button
                  type="button"
                  onClick={addSharedSlot}
                  className="w-full rounded-lg border border-dashed border-brand/40 bg-brand/5 py-2 text-xs font-medium text-brand hover:bg-brand/10"
                >
                  + 공용 상태 추가
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
