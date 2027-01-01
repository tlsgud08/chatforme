import { measureCast } from '@/lib/castLineup';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import CachedImage, { useCachedImageUrl } from './CachedImage';
import {
  buildLegacyImageUrl,
  clampEmoteOffsetX,
  clampEmoteOffsetY,
  clampOffsetY,
  clampStageLayerPriority,
  clampScale,
  clampSideFade,
  extractSharedEmotionsFromCharacters,
  findStageCharacterBySpeaker,
  getEffectiveCharacterEmotions,
  resolveCharacterDefaultImageUrl,
  stageStandingFadeMaskStyle,
  stageStandingRenderScale,
  DEFAULT_STAGE_UI,
  getDefaultLocation,
  isValidExternalImageUrl,
  moveStageListItem,
  resolveCharacterImageUrl,
  resolveCharacterScale,
  resolveLocationImageUrl,
  resolveStageColorCss,
  shouldAutoFlipForPosition,
  STAGE_FALLBACK_ASSETS,
  STAGE_THEME_COLOR,
  type StageCharacter,
  type StageCharacterResolutionContext,
  type StageLegacyImageLinkConfig,
  type StageLocation,
  type StageSharedEmotionOverride,
  type StageSharedEmotionSlot,
  type StageUiAppearance,
  type StageWorkConfig,
} from '@/lib/stageConfig';
import ChoiceDropdown from './ChoiceDropdown';
import InterfaceIcon from './InterfaceIcon';
import StageEmoteBadge from './stage/StageEmoteBadge';
import StageNameColorPicker from './StageNameColorPicker';
import StageSlotSharingPanels from './StageSlotSharingPanels';
import Toggle from './Toggle';
import StageVirtualPreview, {
  StagePreviewChrome,
  initialStageVirtualSize,
  stagePreviewSlotStyle,
  useStageVirtualOrientation,
  type StageVirtualSize,
} from './StageVirtualPreview';
import './StageModeEditor.css';

interface Props {
  workCast?: boolean;
  characters: StageCharacter[];
  onChange: (next: StageCharacter[]) => void;
  sharedEmotionsEnabled?: boolean;
  sharedEmotions?: StageSharedEmotionSlot[];
  legacyImageLink?: StageLegacyImageLinkConfig;
  onConfigPatch?: (
    patch: Partial<Pick<StageWorkConfig, 'characters' | 'shared_emotions_enabled' | 'shared_emotions' | 'legacy_image_link'>>,
  ) => void;
  locations?: StageLocation[];
  breathingEnabled?: boolean;
  ui?: StageUiAppearance;
}

export function CharacterScaleComparison({
  character,
  allCharacters,
  locations,
  breathingEnabled,
  previewEmotion,
  resolutionContext,
  ui,
  virtualSize,
  onVirtualSizeChange,
  showEmotePreview,
  onToggleEmotePreview,
}: {
  character: StageCharacter;
  allCharacters: StageCharacter[];
  locations: StageLocation[];
  breathingEnabled: boolean;
  previewEmotion: string;
  resolutionContext?: StageCharacterResolutionContext | null;
  ui: StageUiAppearance;
  virtualSize: StageVirtualSize;
  onVirtualSizeChange: (next: StageVirtualSize) => void;
  showEmotePreview: boolean;
  onToggleEmotePreview: () => void;
}) {
  const ratio = useStageVirtualOrientation(virtualSize);
  const peers = allCharacters.filter(c => c.id !== character.id);
  const [compareId, setCompareId] = useState<string>('__guide__');
  const [dimComparison, setDimComparison] = useState(false);

  const comparePeer = peers.find(c => c.id === compareId) ?? null;
  const activeUrl = resolveCharacterImageUrl(character, previewEmotion, resolutionContext);
  const peerUrl = comparePeer ? resolveCharacterImageUrl(comparePeer, '', resolutionContext) : '';
  const defaultLoc = getDefaultLocation(locations);
  const rawSampleBg = (defaultLoc ? resolveLocationImageUrl(defaultLoc, 'day') : '')
    || locations.map(l => resolveLocationImageUrl(l, 'day')).find(Boolean)
    || (ratio === 'portrait' ? STAGE_FALLBACK_ASSETS.bgPortrait : STAGE_FALLBACK_ASSETS.bgLandscape);
  const sampleBg = useCachedImageUrl(rawSampleBg);

  const compareChoices = [
    { value: '__guide__', label: '기본 실루엣 (100% 기준)' },
    ...peers.map(c => ({ value: c.id, label: c.name.trim() || c.aliases.find(a => a.trim())?.trim() || c.full_name.trim() || '이름 없는 인물' })),
  ];

  const usePortraitTransform = ratio === 'portrait' && character.sync_orientation === false;
  const effectiveCharForScale = usePortraitTransform
    ? { ...character, scale: character.portrait_scale ?? character.scale }
    : character;
  const activeScale = resolveCharacterScale(effectiveCharForScale, previewEmotion, resolutionContext);
  const activeOffsetY = usePortraitTransform ? (character.portrait_offset_y ?? character.offset_y) : character.offset_y;
  const activeEdge = usePortraitTransform ? (character.portrait_edge_offset ?? character.edge_offset ?? 0) : (character.edge_offset ?? 0);

  const peerUsePortrait = comparePeer && ratio === 'portrait' && comparePeer.sync_orientation === false;
  const peerScale = comparePeer ? (peerUsePortrait ? (comparePeer.portrait_scale ?? comparePeer.scale) : comparePeer.scale) : 100;
  const peerOffsetY = comparePeer ? (peerUsePortrait ? (comparePeer.portrait_offset_y ?? comparePeer.offset_y) : comparePeer.offset_y) : 0;
  const peerEdge = comparePeer ? (peerUsePortrait ? (comparePeer.portrait_edge_offset ?? comparePeer.edge_offset ?? 0) : (comparePeer.edge_offset ?? 0)) : 0;

  const peerFlipped = comparePeer
    ? (comparePeer.auto_flip ? shouldAutoFlipForPosition(comparePeer, 'left') : comparePeer.flip === true)
    : false;
  const charFlipped = character.auto_flip
    ? shouldAutoFlipForPosition(character, 'right')
    : character.flip === true;

  const dialoguePreviewStyle = (ui.use_theme_colors
    ? {
        '--stage-accent': 'rgb(var(--color-brand))',
        '--stage-panel': 'rgb(var(--color-bg))',
        '--stage-text': 'var(--page-text, #f8fafc)',
      }
    : {
        '--stage-accent': ui.accent_color,
        '--stage-panel': ui.panel_bg_color,
        '--stage-text': ui.text_color,
      }) as CSSProperties;
  const charColorCss = resolveStageColorCss(character.color);

  return (
    <div className="space-y-2 rounded-xl border border-surface2 bg-surface2/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-200">크기 · 높이 비교 미리보기</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <ChoiceDropdown
            label="비교 대상 선택"
            available={compareChoices}
            value={comparePeer ? comparePeer.id : '__guide__'}
            onChange={id => { setCompareId(id); setDimComparison(false); }}
            triggerClass="rounded-lg bg-surface px-2.5 py-1.5 text-xs text-slate-200"
          />
          <button
            type="button"
            aria-pressed={showEmotePreview}
            onClick={onToggleEmotePreview}
            className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
              showEmotePreview ? 'bg-pink-500/25 text-pink-200 ring-1 ring-pink-400/50' : 'bg-surface text-slate-400 hover:text-slate-200'
            }`}
          >
            ♥ 아이콘
          </button>
        </div>
      </div>

      <StageVirtualPreview
        size={virtualSize}
        onSizeChange={onVirtualSizeChange}
        style={dialoguePreviewStyle}
        backgroundImage={`url(${sampleBg})`}
        previewToggle={comparePeer ? {
          label: '비화자 어둡게 미리보기',
          pressed: dimComparison,
          onToggle: () => setDimComparison(previous => !previous),
        } : undefined}
      >

        {/* Top corner scale pills so they never cover the dialogue box */}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-center justify-between gap-2">
          <span className="whitespace-nowrap rounded bg-black/65 px-1.5 py-0.5 text-xs text-slate-300">
            {comparePeer ? `${comparePeer.name || '비교 인물'} (${peerScale}%)` : '기준 100%'}
          </span>
          <span
            className="whitespace-nowrap rounded bg-black/75 px-2 py-0.5 text-xs font-medium text-white"
            style={{ borderLeft: `3px solid ${charColorCss}` }}
          >
            {character.name || '현재 인물'} ({activeScale}%)
          </span>
        </div>

        {/* Standing figures — real StageView slot geometry at the virtual size */}
          {comparePeer ? (
            <div style={stagePreviewSlotStyle('left', ratio, comparePeer.layer_priority)}>
              <div
                className={`stage-breathe-wrap stage-preview-standing ${breathingEnabled ? 'is-breathing' : ''} ${dimComparison ? 'is-dimmed' : ''}`}
                style={{ '--stage-breathe-delay': '-1.7s' } as CSSProperties}
              >
                <CachedImage
                  src={isValidExternalImageUrl(peerUrl) ? peerUrl : STAGE_FALLBACK_ASSETS.char2}
                  alt={comparePeer.name || '비교 인물'}
                  className="stage-standing-figure h-full w-auto max-w-none object-contain object-bottom"
                  style={{
                    ...stageStandingFadeMaskStyle(comparePeer),
                    '--stage-scale': stageStandingRenderScale(peerScale),
                    '--stage-offset-x': `${-peerEdge}%`,
                    '--stage-offset-y': `${peerOffsetY}%`,
                    '--stage-flip': peerFlipped ? -1 : 1,
                  } as CSSProperties}
                />
              </div>
            </div>
          ) : (
            <div style={stagePreviewSlotStyle('left', ratio)}>
              <CachedImage
                src={STAGE_FALLBACK_ASSETS.char1}
                alt="기준 실루엣"
                className="stage-standing-figure h-full w-auto max-w-none object-contain object-bottom opacity-65"
                style={{ '--stage-scale': 1, '--stage-offset-x': '0%', '--stage-offset-y': '0%', '--stage-flip': 1 } as CSSProperties}
              />
            </div>
          )}

          <div style={stagePreviewSlotStyle('right', ratio, character.layer_priority, true)}>
            <div
              className={`stage-breathe-wrap stage-preview-standing ${breathingEnabled ? 'is-breathing' : ''}`}
              style={{ '--stage-breathe-delay': '0s' } as CSSProperties}
            >
              <CachedImage
                src={isValidExternalImageUrl(activeUrl) ? activeUrl : STAGE_FALLBACK_ASSETS.char2}
                alt={character.name || '현재 인물'}
                className="stage-standing-figure h-full w-auto max-w-none object-contain object-bottom"
                style={{
                  ...stageStandingFadeMaskStyle(character),
                  '--stage-scale': stageStandingRenderScale(activeScale),
                  '--stage-offset-x': `${activeEdge}%`,
                  '--stage-offset-y': `${activeOffsetY}%`,
                  '--stage-flip': charFlipped ? -1 : 1,
                } as CSSProperties}
              />
            </div>
            {showEmotePreview && (
              <StageEmoteBadge
                emote="heart"
                anchor="left"
                offsetX={character.emote_offset_x ?? 0}
                offsetY={character.emote_offset_y ?? 0}
                staticPreview
              />
            )}
          </div>

        <StagePreviewChrome
          size={virtualSize}
          shape={ui.dialogue_shape}
          name={character.name.trim() || '현재 인물'}
          nameColor={charColorCss}
          text="대사창이 이 높이까지 올라와요. 얼굴과 상체가 잘 보이도록 크기와 위치를 맞춰 보세요."
        />
      </StageVirtualPreview>
    </div>
  );
}

export default function StageCharactersEditor({
  workCast = false,
  characters,
  onChange,
  sharedEmotionsEnabled = false,
  sharedEmotions = [],
  legacyImageLink,
  onConfigPatch,
  locations = [],
  breathingEnabled = true,
  ui = DEFAULT_STAGE_UI,
}: Props) {
  const [previewEmotions, setPreviewEmotions] = useState<Record<string, string>>({});
  const [virtualSize, setVirtualSize] = useState<StageVirtualSize>(() => initialStageVirtualSize());
  const ratio = useStageVirtualOrientation(virtualSize);
  const [emotePreviews, setEmotePreviews] = useState<Record<string, boolean>>({});
  // Collapse state is editor-only UI state (like locations / prompt blocks):
  // it is never written into the saved stage config.
  const [expandedCharacterIds, setExpandedCharacterIds] = useState<Record<string, boolean>>({});
  const [expandedEmotionIds, setExpandedEmotionIds] = useState<Record<string, boolean>>({});

  const legacyEnabled = legacyImageLink?.enabled === true;
  const resolutionContext = useMemo<StageCharacterResolutionContext>(
    () => ({
      shared_emotions_enabled: sharedEmotionsEnabled,
      shared_emotions: sharedEmotions,
      legacy_image_link: legacyImageLink,
    }),
    [sharedEmotionsEnabled, sharedEmotions, legacyImageLink],
  );

  // Precompute on the editor tab without making the draft dirty or blocking save.
  const sources = workCast
    ? JSON.stringify(characters.map(c => [resolveCharacterDefaultImageUrl(c, resolutionContext), c.hide_from_cast]))
    : '';
  useEffect(() => {
    if (!sources) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => void measureCast(characters, controller.signal, resolutionContext), 450);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [sources]);

  function makeEmptyCharacter(name = '', legacyCode?: string): StageCharacter {
    return {
      id: crypto.randomUUID(),
      name,
      full_name: '',
      aliases: [],
      color: STAGE_THEME_COLOR,
      default_image_url: '',
      scale: 100,
      offset_y: 0,
      edge_offset: 0,
      sync_orientation: true,
      portrait_scale: 100,
      portrait_offset_y: 0,
      portrait_edge_offset: 0,
      auto_flip: false,
      facing: 'right',
      layer_priority: 3,
      bottom_fade: true,
      left_fade: 0,
      right_fade: 0,
      emote_offset_x: 0,
      emote_offset_y: 0,
      ...(legacyCode?.trim() ? { legacy_code: legacyCode.trim() } : {}),
      emotions: [],
    };
  }

  function addCharacter() {
    const next = makeEmptyCharacter();
    setExpandedCharacterIds(prev => ({ ...prev, [next.id]: true }));
    onChange([...characters, next]);
  }

  function toggleCharacterCollapsed(id: string) {
    setExpandedCharacterIds(prev => ({ ...prev, [id]: !prev[id] }));
  }

  const allCharactersCollapsed = characters.length > 0 && characters.every(ch => !expandedCharacterIds[ch.id]);

  function toggleAllCharacters() {
    const nextExpanded = allCharactersCollapsed;
    setExpandedCharacterIds(prev => {
      const next = { ...prev };
      for (const ch of characters) next[ch.id] = nextExpanded;
      return next;
    });
  }

  function moveCharacter(fromIndex: number, toIndex: number) {
    onChange(moveStageListItem(characters, fromIndex, toIndex));
  }

  function toggleEmotionCollapsed(id: string) {
    setExpandedEmotionIds(prev => ({ ...prev, [id]: !prev[id] }));
  }

  function moveEmotion(charId: string, fromIndex: number, toIndex: number) {
    onChange(
      characters.map(ch =>
        ch.id === charId ? { ...ch, emotions: moveStageListItem(ch.emotions, fromIndex, toIndex) } : ch,
      ),
    );
  }

  function patchCharacter(id: string, change: Partial<StageCharacter>) {
    onChange(
      characters.map(ch => {
        if (ch.id !== id) return ch;
        const next: StageCharacter = { ...ch, ...change };
        if ('legacy_code' in change && !change.legacy_code?.trim()) {
          delete next.legacy_code;
        }
        return next;
      }),
    );
  }

  function patchSharedEmotionOverride(
    charId: string,
    slotId: string,
    change: Partial<StageSharedEmotionOverride>,
  ) {
    onChange(
      characters.map(ch => {
        if (ch.id !== charId) return ch;
        const currentMap = { ...(ch.shared_emotion_overrides ?? {}) };
        const prevEntry = currentMap[slotId] ?? {};
        const nextEntry: StageSharedEmotionOverride = { ...prevEntry, ...change };
        if ('image_url' in change && !change.image_url?.trim()) delete nextEntry.image_url;
        if ('scale' in change && change.scale === undefined) delete nextEntry.scale;
        if ('disabled' in change && change.disabled !== true) delete nextEntry.disabled;
        if (Object.keys(nextEntry).length === 0) {
          delete currentMap[slotId];
        } else {
          currentMap[slotId] = nextEntry;
        }
        const nextChar: StageCharacter = { ...ch };
        if (Object.keys(currentMap).length > 0) {
          nextChar.shared_emotion_overrides = currentMap;
        } else {
          delete nextChar.shared_emotion_overrides;
        }
        return nextChar;
      }),
    );
  }

  function handleImportSharedEmotions() {
    if (!onConfigPatch) return;
    const importedSlots = extractSharedEmotionsFromCharacters(characters);
    if (importedSlots.length === 0) return;
    const slotIdByName = new Map(
      importedSlots.map(slot => [slot.name.trim().replace(/\s+/g, ' ').toLowerCase(), slot.id]),
    );
    const migratedCharacters = characters.map(ch => {
      const nextOverrides: Record<string, StageSharedEmotionOverride> = {
        ...(ch.shared_emotion_overrides ?? {}),
      };
      for (const em of ch.emotions) {
        const key = em.name.trim().replace(/\s+/g, ' ').toLowerCase();
        const targetSlotId = slotIdByName.get(key);
        if (!targetSlotId) continue;
        const existing = nextOverrides[targetSlotId] ?? {};
        const entry: StageSharedEmotionOverride = {
          ...existing,
          ...(em.image_url.trim() && !existing.image_url ? { image_url: em.image_url.trim() } : {}),
          ...(typeof em.scale === 'number' && existing.scale === undefined ? { scale: em.scale } : {}),
        };
        if (Object.keys(entry).length > 0) {
          nextOverrides[targetSlotId] = entry;
        }
      }
      return Object.keys(nextOverrides).length > 0
        ? { ...ch, shared_emotion_overrides: nextOverrides }
        : ch;
    });
    onConfigPatch({
      shared_emotions_enabled: true,
      shared_emotions: importedSlots,
      characters: migratedCharacters,
    });
  }

  function handleApplyBulkLegacyCodes(entries: { name: string; code: string }[], createMissing: boolean) {
    if (entries.length === 0) return;
    const nextCharacters = [...characters];
    const indexById = new Map(nextCharacters.map((ch, idx) => [ch.id, idx]));

    for (const entry of entries) {
      const matched = findStageCharacterBySpeaker(nextCharacters, entry.name);
      if (matched) {
        const idx = indexById.get(matched.id);
        if (idx !== undefined) {
          const prev = nextCharacters[idx];
          nextCharacters[idx] = {
            ...prev,
            legacy_code: entry.code,
            ...(prev.legacy_code !== entry.code ? { standing_bounds: undefined } : {}),
          };
        }
      } else if (createMissing) {
        const created = makeEmptyCharacter(entry.name, entry.code);
        indexById.set(created.id, nextCharacters.length);
        nextCharacters.push(created);
      }
    }

    if (onConfigPatch) {
      onConfigPatch({ characters: nextCharacters });
    } else {
      onChange(nextCharacters);
    }
  }

  function addCharacterAlias(charId: string) {
    onChange(
      characters.map(ch =>
        ch.id === charId ? { ...ch, full_name: '', aliases: [...ch.aliases, ''] } : ch,
      ),
    );
  }

  function patchCharacterAlias(charId: string, aliasIdx: number, value: string) {
    onChange(
      characters.map(ch =>
        ch.id === charId
          ? { ...ch, full_name: '', aliases: ch.aliases.map((a, i) => (i === aliasIdx ? value : a)) }
          : ch,
      ),
    );
  }

  function removeCharacterAlias(charId: string, aliasIdx: number) {
    onChange(
      characters.map(ch =>
        ch.id === charId
          ? { ...ch, full_name: '', aliases: ch.aliases.filter((_, i) => i !== aliasIdx) }
          : ch,
      ),
    );
  }

  function removeCharacter(id: string) {
    setExpandedCharacterIds(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    onChange(characters.filter(ch => ch.id !== id));
  }

  function addEmotion(charId: string) {
    const nextEmotion = { id: crypto.randomUUID(), name: '', image_url: '' };
    setExpandedEmotionIds(prev => ({ ...prev, [nextEmotion.id]: true }));
    onChange(
      characters.map(ch =>
        ch.id === charId ? { ...ch, emotions: [...ch.emotions, nextEmotion] } : ch,
      ),
    );
  }

  function patchEmotion(
    charId: string,
    emoId: string,
    change: { name?: string; image_url?: string; description?: string; scale?: number; legacy_code?: string },
  ) {
    onChange(
      characters.map(ch =>
        ch.id === charId
          ? {
              ...ch,
              emotions: ch.emotions.map(em => {
                if (em.id !== emoId) return em;
                const next = { ...em, ...change };
                if ('scale' in change && change.scale === undefined) {
                  delete next.scale;
                }
                if ('description' in change && !change.description?.trim()) {
                  delete next.description;
                }
                if ('legacy_code' in change && !change.legacy_code?.trim()) {
                  delete next.legacy_code;
                }
                return next;
              }),
            }
          : ch,
      ),
    );
  }

  function removeEmotion(charId: string, emoId: string) {
    setExpandedEmotionIds(prev => {
      if (!(emoId in prev)) return prev;
      const next = { ...prev };
      delete next[emoId];
      return next;
    });
    onChange(
      characters.map(ch =>
        ch.id === charId
          ? { ...ch, emotions: ch.emotions.filter(em => em.id !== emoId) }
          : ch,
      ),
    );
  }

  return (
    <div className="stage-mode-editor flex flex-col gap-4">
      {onConfigPatch && (
        <StageSlotSharingPanels
          characters={characters}
          sharedEmotionsEnabled={sharedEmotionsEnabled}
          sharedEmotions={sharedEmotions}
          legacyImageLink={legacyImageLink}
          onToggleSharedEmotions={enabled => onConfigPatch({ shared_emotions_enabled: enabled })}
          onChangeSharedEmotions={next => onConfigPatch({ shared_emotions: next })}
          onImportSharedEmotions={handleImportSharedEmotions}
          onChangeLegacyImageLink={next => onConfigPatch({ legacy_image_link: next })}
          onApplyBulkLegacyCodes={handleApplyBulkLegacyCodes}
        />
      )}

      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-slate-300">
            대사의 <code className="rounded bg-surface2 px-1 py-0.5 text-[11px]">**이름** | &quot;대사&quot;</code>에서 대표 이름과 추가 이름(풀네임·가명·별칭)을 모두 자동 인식해요.
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            연출 태그가 없어도 인물이 등록돼 있으면 기본 이미지가 자동으로 나옵니다. 카우보이 샷(무릎~허벅지 위 구도) 투명 PNG/WebP 링크를 권장해요.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {characters.length > 1 && (
            <button
              type="button"
              onClick={toggleAllCharacters}
              className="rounded-lg bg-surface px-2.5 py-1.5 text-xs text-slate-300 hover:bg-surface2"
            >
              {allCharactersCollapsed ? '모두 펼치기' : '모두 접기'}
            </button>
          )}
          <button
            type="button"
            onClick={addCharacter}
            className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white"
          >
            + 인물 추가
          </button>
        </div>
      </div>

      {characters.length === 0 && (
        <div className="rounded-xl border border-dashed border-surface2 p-6 text-center text-xs text-slate-500">
          등록된 인물이 없습니다.<br />인물을 추가해 기본 스탠딩과 상태 슬롯 링크를 연결해 보세요.
        </div>
      )}

      {characters.map((ch, idx) => {
        const activeEmotion = previewEmotions[ch.id] ?? '';
        const aliasPreview = ch.aliases.map(a => a.trim()).filter(Boolean);
        const collapsed = !expandedCharacterIds[ch.id];
        const charLabel = ch.name.trim() || `인물 ${idx + 1}`;
        const effectiveEmotions = getEffectiveCharacterEmotions(ch, resolutionContext);
        const resolvedDefaultUrl = resolveCharacterDefaultImageUrl(ch, resolutionContext);
        const isLegacyDefaultUrl = !ch.default_image_url.trim() && legacyEnabled && !!resolvedDefaultUrl;
        const thumbUrl = [resolvedDefaultUrl, ...effectiveEmotions.map(em => em.resolved_image_url)]
          .map(u => u.trim())
          .find(u => isValidExternalImageUrl(u)) ?? '';
        const sharedResolvedSlots = effectiveEmotions.filter(em => em.is_shared);
        const connectedSharedCount = sharedResolvedSlots.filter(em => !!em.resolved_image_url).length;
        const extraIndividualEmotions = sharedEmotionsEnabled
          ? (() => {
              const sharedNameSet = new Set(
                sharedEmotions.map(s => s.name.trim().replace(/\s+/g, ' ').toLowerCase()).filter(Boolean),
              );
              return ch.emotions.filter(em => {
                const key = em.name.trim().replace(/\s+/g, ' ').toLowerCase();
                return !key || !sharedNameSet.has(key);
              });
            })()
          : ch.emotions;
        const activeSlotNames = sharedEmotionsEnabled
          ? effectiveEmotions.filter(em => em.name.trim() && (!em.is_shared || !!em.resolved_image_url)).map(em => em.name.trim())
          : ch.emotions.map(em => em.name.trim()).filter(Boolean);
        return (
          <section key={ch.id} className="flex flex-col gap-3 rounded-xl bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface2 text-slate-300 hover:bg-slate-500/20"
                  aria-expanded={!collapsed}
                  aria-label={collapsed ? `${charLabel} 펼치기` : `${charLabel} 접기`}
                  title={collapsed ? '인물 펼치기' : '인물 접기'}
                  onClick={() => toggleCharacterCollapsed(ch.id)}
                >
                  <InterfaceIcon name={collapsed ? 'down' : 'up'} />
                </button>
                <span className="h-3.5 w-1 shrink-0 rounded-full" style={{ backgroundColor: resolveStageColorCss(ch.color) }} />
                <span className="text-sm font-semibold text-white">{charLabel}</span>
                {legacyEnabled && ch.legacy_code?.trim() && (
                  <span className="stage-char-code-badge rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium">
                    {ch.legacy_code.trim()}
                  </span>
                )}
                {aliasPreview.length > 0 && (
                  <span className="truncate text-xs text-slate-400">({aliasPreview.join(', ')})</span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-label={`${charLabel} 위로 이동`}
                  title="위로 이동"
                  disabled={idx === 0}
                  onClick={() => moveCharacter(idx, idx - 1)}
                  className="inline-flex min-h-8 items-center justify-center rounded-lg bg-surface2 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`${charLabel} 아래로 이동`}
                  title="아래로 이동"
                  disabled={idx === characters.length - 1}
                  onClick={() => moveCharacter(idx, idx + 1)}
                  className="inline-flex min-h-8 items-center justify-center rounded-lg bg-surface2 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => removeCharacter(ch.id)}
                  className="inline-flex min-h-8 items-center justify-center rounded-lg bg-surface2 px-2.5 py-1.5 text-xs text-red-400 hover:bg-red-500/15"
                >
                  삭제
                </button>
              </div>
            </div>

            {collapsed ? (
              <button
                type="button"
                onClick={() => toggleCharacterCollapsed(ch.id)}
                className="flex w-full items-center gap-3 rounded-lg bg-surface2/50 px-3 py-2 text-left transition-colors hover:bg-surface2"
              >
                {thumbUrl ? (
                  <div className="h-12 w-10 shrink-0 overflow-hidden rounded border border-white/10 bg-surface">
                    <CachedImage src={thumbUrl} alt={charLabel} className="h-full w-full object-cover object-top" />
                  </div>
                ) : (
                  <div className="flex h-12 w-10 shrink-0 items-center justify-center rounded border border-dashed border-white/10 bg-surface text-[10px] text-slate-500">
                    미등록
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-slate-300">
                    {activeSlotNames.join(' · ')
                      || (sharedEmotionsEnabled
                        ? '연결된 공용 슬롯 없음 (기본 스탠딩) · 눌러서 펼치기'
                        : '상태 슬롯 없음 · 눌러서 펼치기')}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {sharedEmotionsEnabled
                      ? `공용 ${connectedSharedCount}/${sharedEmotions.length}개${extraIndividualEmotions.length > 0 ? ` · 전용 ${extraIndividualEmotions.length}개` : ''} · 크기 ${ch.scale}%`
                      : `상태 ${ch.emotions.length}개 · 크기 ${ch.scale}%`}
                  </p>
                </div>
              </button>
            ) : (
            <>

            <div className={legacyEnabled ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_minmax(0,11rem)]' : ''}>
              <div>
                <label className="mb-1 block text-xs text-slate-400">대표 이름 *</label>
                <input
                  value={ch.name}
                  onChange={e => patchCharacter(ch.id, { name: e.target.value })}
                  placeholder="예: 루시"
                  className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
                />
              </div>
              {legacyEnabled && (
                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    인물 코드 <span className="stage-char-code-badge rounded px-1 font-mono text-[10px]">{'{char}'}</span>
                  </label>
                  <input
                    value={ch.legacy_code ?? ''}
                    onChange={e => patchCharacter(ch.id, { legacy_code: e.target.value, standing_bounds: undefined })}
                    placeholder="예: ak (대소문자 구별)"
                    aria-label={`${charLabel} 인물 코드`}
                    className="w-full rounded-lg bg-surface2 px-3 py-2 font-mono text-sm text-white placeholder-slate-500 outline-none focus:ring-1 focus:ring-brand/60"
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">추가 이름 (풀네임 · 가명 · 별칭)</span>
                <button
                  type="button"
                  onClick={() => addCharacterAlias(ch.id)}
                  className="rounded-md bg-surface2 px-2 py-1 text-[11px] font-medium text-brand hover:bg-surface2/80"
                >
                  + 이름 추가
                </button>
              </div>
              {ch.aliases.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {ch.aliases.map((alias, aliasIdx) => (
                    <div key={aliasIdx} className="flex items-center gap-1.5">
                      <input
                        value={alias}
                        onChange={e => patchCharacterAlias(ch.id, aliasIdx, e.target.value)}
                        placeholder="예: 루시 하퍼트, 꼬마, 코드명 L"
                        aria-label={`${ch.name || `인물 ${idx + 1}`} 추가 이름 ${aliasIdx + 1}`}
                        className="min-w-0 flex-1 rounded-lg bg-surface2 px-3 py-1.5 text-sm text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => removeCharacterAlias(ch.id, aliasIdx)}
                        aria-label={`추가 이름 ${aliasIdx + 1} 삭제`}
                        className="shrink-0 rounded-lg bg-surface2 px-2.5 py-1.5 text-xs text-slate-400 hover:text-red-400"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <StageNameColorPicker
              value={ch.color}
              onChange={color => patchCharacter(ch.id, { color })}
              labelPrefix={ch.name || `인물 ${idx + 1}`}
            />

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-400">
                기본 스탠딩 이미지 (외부 URL · 미등록 상태 폴백용)
              </label>
              <input
                value={ch.default_image_url}
                onChange={e => patchCharacter(ch.id, { default_image_url: e.target.value, standing_bounds: undefined })}
                placeholder={
                  isLegacyDefaultUrl
                    ? '직접 URL 덮어쓰기 (비워두면 아래 자동 조합 URL 사용)'
                    : 'https://example.com/character_default.png'
                }
                className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
              />
              {isLegacyDefaultUrl && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-surface2/55 px-2.5 py-1.5">
                  <div className="h-8 w-7 shrink-0 overflow-hidden rounded border border-white/10 bg-surface">
                    <CachedImage src={resolvedDefaultUrl} alt={`${charLabel} 기본 스탠딩`} className="h-full w-full object-cover object-top" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="stage-legacy-badge inline-block rounded px-1.5 py-0.5 text-[10px] font-medium">
                      자동 조합
                    </span>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-300">{resolvedDefaultUrl}</p>
                  </div>
                </div>
              )}
            </div>

            {workCast && (
              <label className="flex items-center justify-between gap-2 text-xs text-slate-300">
                작품 소개에 표시
                <Toggle aria-label={charLabel + ' 작품 소개에 표시'} checked={!ch.hide_from_cast}
                  onChange={visible => patchCharacter(ch.id, { hide_from_cast: !visible })} />
              </label>
            )}

            {/* 크기 · 위치 조절 (가로/세로 동기화 토글 + 모서리 밀착도 + 감정 아이콘 위치) */}
            {(() => {
              const syncOrientation = ch.sync_orientation !== false;
              const editingPortrait = !syncOrientation && ratio === 'portrait';
              const activeScaleVal = editingPortrait ? (ch.portrait_scale ?? ch.scale) : ch.scale;
              const activeOffsetYVal = editingPortrait ? (ch.portrait_offset_y ?? ch.offset_y) : ch.offset_y;
              const activeEdgeVal = editingPortrait ? (ch.portrait_edge_offset ?? ch.edge_offset ?? 0) : (ch.edge_offset ?? 0);
              const emoteX = ch.emote_offset_x ?? 0;
              const emoteY = ch.emote_offset_y ?? 0;
              const hasCustomEmote = emoteX !== 0 || emoteY !== 0;
              const showEmote = emotePreviews[ch.id] === true;

              return (
                <>
                  <div className="space-y-3 rounded-xl border border-surface2 bg-surface2/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-medium text-slate-200">가로형 · 세로형 크기/위치 동기화</span>
                        <p className="text-[11px] text-slate-400">
                          끄면 가로형(PC)과 세로형(모바일)의 크기·상하·모서리 위치를 각각 따로 조정할 수 있어요.
                        </p>
                      </div>
                      <Toggle
                        checked={syncOrientation}
                        onChange={nextSync => {
                          if (!nextSync) {
                            patchCharacter(ch.id, {
                              sync_orientation: false,
                              portrait_scale: ch.portrait_scale ?? ch.scale,
                              portrait_offset_y: ch.portrait_offset_y ?? ch.offset_y,
                              portrait_edge_offset: ch.portrait_edge_offset ?? ch.edge_offset ?? 0,
                            });
                          } else {
                            patchCharacter(ch.id, { sync_orientation: true });
                          }
                        }}
                        aria-label={`${ch.name || `인물 ${idx + 1}`} 가로형 세로형 동기화`}
                      />
                    </div>

              {/* 위치별 자동 좌우 반전 & 하단부 페이드 */}
              <div className="flex flex-col gap-2 border-t border-white/5 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-medium text-slate-200">위치별 자동 좌우 반전</span>
                    <p className="text-[11px] text-slate-400">
                      좌·우 배치 시 화면 중앙(상대방 쪽)을 바라보도록 자동으로 반전해요.
                    </p>
                  </div>
                  <Toggle
                    checked={ch.auto_flip === true}
                    onChange={auto_flip => patchCharacter(ch.id, { auto_flip, flip: false })}
                    aria-label={`${ch.name || `인물 ${idx + 1}`} 위치별 자동 좌우 반전`}
                  />
                </div>
                {ch.auto_flip && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2">
                    <span className="text-[11px] text-slate-400">이미지 기본 방향</span>
                    <div className="flex rounded-lg bg-surface p-0.5 text-[11px]">
                      {([
                        ['right', '오른쪽 봄 →'],
                        ['left', '← 왼쪽 봄'],
                      ] as const).map(([dir, label]) => (
                        <button
                          key={dir}
                          type="button"
                          aria-pressed={(ch.facing ?? 'right') === dir}
                          onClick={() => patchCharacter(ch.id, { facing: dir })}
                          className={`rounded-md px-2.5 py-1 transition-colors ${
                            (ch.facing ?? 'right') === dir ? 'bg-brand text-white' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2">
                  <span className="text-[11px] text-slate-400">레이어 우선순위 (0~8, 높을수록 앞)</span>
                  <div className="flex rounded-lg bg-surface p-0.5 text-[11px]">
                    <input
                      key={`${ch.id}:${clampStageLayerPriority(ch.layer_priority)}`}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-8]"
                      maxLength={1}
                      defaultValue={clampStageLayerPriority(ch.layer_priority)}
                      aria-label={`${ch.name || `인물 ${idx + 1}`} 레이어 우선순위`}
                      onChange={e => {
                        const raw = e.target.value.trim();
                        if (/^[0-8]$/.test(raw)) patchCharacter(ch.id, { layer_priority: clampStageLayerPriority(raw) });
                      }}
                      onBlur={e => { e.currentTarget.value = String(clampStageLayerPriority(ch.layer_priority)); }}
                      className="w-10 rounded-md bg-transparent px-2.5 py-1 text-center text-slate-100 outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2">
                  <div>
                    <span className="text-xs font-medium text-slate-200">하단부 페이드</span>
                    <p className="text-[11px] text-slate-400">
                      스탠딩 이미지 아래쪽 경계를 자연스럽게 투명 페이드 처리해요.
                    </p>
                  </div>
                  <Toggle
                    checked={ch.bottom_fade !== false}
                    onChange={bottom_fade => patchCharacter(ch.id, { bottom_fade })}
                    aria-label={`${ch.name || `인물 ${idx + 1}`} 하단부 페이드`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-white/5 pt-2">
                  {([
                    ['left_fade', '좌측 페이드'],
                    ['right_fade', '우측 페이드'],
                  ] as const).map(([key, label]) => (
                    <div key={key}>
                      <div className="mb-0.5 flex justify-between text-[11px] text-slate-400">
                        <span>{label}</span>
                        <span className="tabular-nums text-slate-200">{ch[key] ?? 0}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={50}
                        step={1}
                        value={ch[key] ?? 0}
                        aria-label={`${ch.name || `인물 ${idx + 1}`} ${label} 영역`}
                        onChange={e => patchCharacter(ch.id, { [key]: clampSideFade(Number(e.target.value)) })}
                        className="w-full"
                      />
                    </div>
                  ))}
                  <p className="col-span-2 text-[11px] text-slate-400">
                    넓은 스탠딩 이미지의 좌·우 경계를 지정한 폭만큼만 투명 페이드 처리해요. 0%면 꺼져요.
                  </p>
                </div>
              </div>

                    {!syncOrientation && (
                      <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2 text-[11px]">
                        <span className="text-slate-400">현재 편집 대상 (미리보기 크기에서 자동 결정)</span>
                        <span className="rounded-md bg-brand px-2.5 py-1 font-medium text-white">
                          {ratio === 'landscape' ? '가로형 (PC)' : '세로형 (모바일)'}
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 border-t border-white/5 pt-2.5 sm:grid-cols-3">
                      <div>
                        <div className="mb-1 flex justify-between text-xs text-slate-400">
                          <span>이미지 크기</span>
                          <span className="tabular-nums text-slate-200">{activeScaleVal}%</span>
                        </div>
                        <input
                          type="range"
                          min={50}
                          max={150}
                          step={1}
                          value={activeScaleVal}
                          aria-label={`${ch.name || `인물 ${idx + 1}`} 이미지 크기`}
                          onChange={e => {
                            const val = clampScale(Number(e.target.value));
                            patchCharacter(ch.id, editingPortrait ? { portrait_scale: val } : { scale: val });
                          }}
                          className="w-full"
                        />
                        <div className="flex justify-between text-[10px] text-slate-500">
                          <span>50%</span>
                          <span>100%</span>
                          <span>150%</span>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between text-xs text-slate-400">
                          <span>상하 위치 미세조정</span>
                          <span className="tabular-nums text-slate-200">{activeOffsetYVal > 0 ? `+${activeOffsetYVal}%` : `${activeOffsetYVal}%`}</span>
                        </div>
                        <input
                          type="range"
                          min={-30}
                          max={30}
                          step={1}
                          value={activeOffsetYVal}
                          aria-label={`${ch.name || `인물 ${idx + 1}`} 상하 위치`}
                          onChange={e => {
                            const val = clampOffsetY(Number(e.target.value));
                            patchCharacter(ch.id, editingPortrait ? { portrait_offset_y: val } : { offset_y: val });
                          }}
                          className="w-full"
                        />
                        <div className="flex justify-between text-[10px] text-slate-500">
                          <span>위로</span>
                          <span>0%</span>
                          <span>아래로</span>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between text-xs text-slate-400">
                          <span>모서리 밀착도</span>
                          <span className="tabular-nums text-slate-200">{activeEdgeVal > 0 ? `+${activeEdgeVal}%` : `${activeEdgeVal}%`}</span>
                        </div>
                        <input
                          type="range"
                          min={-30}
                          max={30}
                          step={1}
                          value={activeEdgeVal}
                          aria-label={`${ch.name || `인물 ${idx + 1}`} 모서리 밀착도`}
                          onChange={e => {
                            const val = clampOffsetY(Number(e.target.value));
                            patchCharacter(ch.id, editingPortrait ? { portrait_edge_offset: val } : { edge_offset: val });
                          }}
                          className="w-full"
                        />
                        <div className="flex justify-between text-[10px] text-slate-500">
                          <span>중앙 쪽</span>
                          <span>0%</span>
                          <span>모서리 쪽</span>
                        </div>
                      </div>
                    </div>

                    {/* 감정 아이콘(이모트) 위치 미세조정 */}
                    <div className="space-y-2 border-t border-white/5 pt-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-200">감정 아이콘 위치 미세조정</span>
                        {hasCustomEmote && (
                          <button
                            type="button"
                            onClick={() => patchCharacter(ch.id, { emote_offset_x: 0, emote_offset_y: 0 })}
                            className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-white"
                          >
                            기본값
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                            <span>아이콘 좌우</span>
                            <span className="tabular-nums text-slate-200">{emoteX > 0 ? `+${emoteX}%` : `${emoteX}%`}</span>
                          </div>
                          <input
                            type="range"
                            min={-30}
                            max={30}
                            step={1}
                            value={emoteX}
                            aria-label={`${ch.name || `인물 ${idx + 1}`} 감정 아이콘 좌우 위치`}
                            onChange={e => {
                              setEmotePreviews(prev => ({ ...prev, [ch.id]: true }));
                              patchCharacter(ch.id, { emote_offset_x: clampEmoteOffsetX(Number(e.target.value)) });
                            }}
                            className="w-full"
                          />
                          <div className="flex justify-between text-[10px] text-slate-500">
                            <span>안쪽</span>
                            <span>0%</span>
                            <span>바깥쪽</span>
                          </div>
                        </div>
                        <div>
                          <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                            <span>아이콘 상하</span>
                            <span className="tabular-nums text-slate-200">{emoteY > 0 ? `+${emoteY}%` : `${emoteY}%`}</span>
                          </div>
                          <input
                            type="range"
                            min={-25}
                            max={40}
                            step={1}
                            value={emoteY}
                            aria-label={`${ch.name || `인물 ${idx + 1}`} 감정 아이콘 상하 위치`}
                            onChange={e => {
                              setEmotePreviews(prev => ({ ...prev, [ch.id]: true }));
                              patchCharacter(ch.id, { emote_offset_y: clampEmoteOffsetY(Number(e.target.value)) });
                            }}
                            className="w-full"
                          />
                          <div className="flex justify-between text-[10px] text-slate-500">
                            <span>위로</span>
                            <span>0%</span>
                            <span>아래로</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <CharacterScaleComparison
                    character={ch}
                    allCharacters={characters}
                    locations={locations}
                    breathingEnabled={breathingEnabled}
                    previewEmotion={activeEmotion}
                    resolutionContext={resolutionContext}
                    ui={ui}
                    virtualSize={virtualSize}
                    onVirtualSizeChange={setVirtualSize}
                    showEmotePreview={showEmote}
                    onToggleEmotePreview={() => setEmotePreviews(prev => ({ ...prev, [ch.id]: !prev[ch.id] }))}
                  />
                </>
              );
            })()}

            {/* 상태 슬롯 */}
            {sharedEmotionsEnabled ? (
              <div className="space-y-3">
                <div className="space-y-2 rounded-xl border border-brand/25 bg-surface2/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-200">
                        공용 상태 슬롯 ({connectedSharedCount}/{sharedEmotions.length})
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">비워두면 기본 스탠딩으로 표시</span>
                  </div>

                  {sharedEmotions.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      상단 &lsquo;공용 상태 슬롯&rsquo;에서 상태를 추가하면 여기 모든 인물에 자동으로 표시돼요.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {sharedEmotions.map((def, defIdx) => {
                        const override = ch.shared_emotion_overrides?.[def.id];
                        const isDisabled = override?.disabled === true;
                        const directUrl = override?.image_url ?? '';
                        const autoLegacyUrl = legacyEnabled
                          ? buildLegacyImageUrl(legacyImageLink, ch.legacy_code, def.legacy_code)
                          : '';
                        const resolvedUrl = isDisabled
                          ? ''
                          : (directUrl.trim() || autoLegacyUrl);
                        const isLegacyAuto = !isDisabled && !directUrl.trim() && !!autoLegacyUrl;
                        const isPreviewing = activeEmotion === def.name && !!def.name.trim();
                        const effectiveScale = typeof override?.scale === 'number' ? override.scale : ch.scale;
                        const hasCustomScale = typeof override?.scale === 'number';
                        const rowKey = `shared:${ch.id}:${def.id}`;
                        const slotCollapsed = !expandedEmotionIds[rowKey];
                        const slotLabel = def.name.trim() || `공용 상태 ${defIdx + 1}`;
                        const thumb = isValidExternalImageUrl(resolvedUrl) ? resolvedUrl : '';

                        return (
                          <div key={def.id} className="flex flex-col gap-2 rounded-lg bg-surface2/55 p-2.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-slate-300 hover:bg-slate-500/20"
                                aria-expanded={!slotCollapsed}
                                aria-label={slotCollapsed ? `${slotLabel} 펼치기` : `${slotLabel} 접기`}
                                title={slotCollapsed ? '상태 펼치기' : '상태 접기'}
                                onClick={() => toggleEmotionCollapsed(rowKey)}
                              >
                                <InterfaceIcon name={slotCollapsed ? 'down' : 'up'} />
                              </button>
                              {thumb ? (
                                <div className="h-9 w-8 shrink-0 overflow-hidden rounded border border-white/10 bg-surface">
                                  <CachedImage src={thumb} alt={slotLabel} className="h-full w-full object-cover object-top" />
                                </div>
                              ) : (
                                <div className="flex h-9 w-8 shrink-0 items-center justify-center rounded border border-dashed border-white/10 bg-surface text-[9px] text-slate-500">
                                  기본
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => toggleEmotionCollapsed(rowKey)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-xs font-medium text-slate-200">{slotLabel}</span>
                                  {legacyEnabled && def.legacy_code?.trim() && (
                                    <span className="stage-legacy-code rounded bg-surface px-1.5 py-0.5 font-mono text-[10px]">
                                      {def.legacy_code.trim()}
                                    </span>
                                  )}
                                  {directUrl.trim() && !isDisabled ? (
                                    <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-medium text-brand">
                                      직접 지정
                                    </span>
                                  ) : isLegacyAuto ? (
                                    <span className="stage-legacy-badge rounded px-1.5 py-0.5 text-[10px] font-medium">
                                      자동 조합
                                    </span>
                                  ) : (
                                    <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-slate-500">
                                      기본 폴백
                                    </span>
                                  )}
                                  <span className="text-[11px] font-normal text-slate-500">크기 {effectiveScale}%</span>
                                </div>
                              </button>
                              {def.name.trim() && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewEmotions(prev => ({ ...prev, [ch.id]: isPreviewing ? '' : def.name }))}
                                  className={`shrink-0 rounded-md px-2 py-1 text-[11px] transition-colors ${
                                    isPreviewing ? 'bg-brand text-white' : 'bg-surface text-slate-300 hover:text-white'
                                  }`}
                                >
                                  {isPreviewing ? '미리보기 중' : '보기'}
                                </button>
                              )}
                            </div>

                            {!slotCollapsed && (
                              <div className="space-y-2 border-t border-white/5 pt-2">
                                {def.description?.trim() && (
                                  <p className="text-[11px] text-slate-400">
                                    공용 설명: <span className="text-slate-300">{def.description.trim()}</span>
                                  </p>
                                )}

                                <div className="space-y-1">
                                  <input
                                    value={directUrl}
                                    disabled={isDisabled}
                                    onChange={e => patchSharedEmotionOverride(ch.id, def.id, { image_url: e.target.value })}
                                    placeholder={
                                      isDisabled
                                        ? '기본 스탠딩으로 표시되도록 비워둠'
                                        : autoLegacyUrl
                                          ? '직접 URL 덮어쓰기 (비워두면 아래 자동 조합 URL 사용)'
                                          : 'https://example.com/state.png (비워두면 기본 스탠딩)'
                                    }
                                    aria-label={`${charLabel} ${slotLabel} 이미지 URL`}
                                    className="w-full rounded-lg bg-surface px-2.5 py-1.5 text-xs text-white placeholder-slate-500 outline-none disabled:opacity-45"
                                  />
                                  {isLegacyAuto && (
                                    <p className="stage-legacy-code truncate font-mono text-[10px]">
                                      자동 조합: {autoLegacyUrl}
                                    </p>
                                  )}
                                </div>

                                {legacyEnabled && (!!autoLegacyUrl || isDisabled) && (
                                  <label className="flex items-center justify-between gap-2 rounded-lg bg-surface/70 px-2.5 py-1.5 text-[11px] text-slate-300">
                                    <span>이 인물에서는 비우기 (기본 스탠딩 사용)</span>
                                    <Toggle
                                      checked={isDisabled}
                                      onChange={disabled => patchSharedEmotionOverride(ch.id, def.id, { disabled })}
                                      aria-label={`${charLabel} ${slotLabel} 비우기`}
                                    />
                                  </label>
                                )}

                                <div className="flex items-center gap-2 border-t border-white/5 pt-1.5 text-[11px]">
                                  <span className="shrink-0 text-slate-400">개별 크기</span>
                                  <input
                                    type="range"
                                    min={50}
                                    max={150}
                                    step={1}
                                    value={effectiveScale}
                                    aria-label={`${slotLabel} 이미지 크기`}
                                    onChange={e => patchSharedEmotionOverride(ch.id, def.id, { scale: clampScale(Number(e.target.value)) })}
                                    className="min-w-0 flex-1"
                                  />
                                  <span className="w-9 shrink-0 text-right tabular-nums text-slate-200">{effectiveScale}%</span>
                                  {hasCustomScale && (
                                    <button
                                      type="button"
                                      onClick={() => patchSharedEmotionOverride(ch.id, def.id, { scale: undefined })}
                                      className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-white"
                                    >
                                      기본값
                                    </button>
                                  )}
                                </div>

                                <p className="text-[10px] text-slate-500">
                                  이름·설명·순서{legacyEnabled ? '·슬롯 코드' : ''}는 상단 공용 상태 슬롯에서 일괄 관리돼요.
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 이 인물 전용 추가 상태 슬롯 */}
                <div className="space-y-2 rounded-xl border border-surface2/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300">
                      이 인물 전용 상태 ({extraIndividualEmotions.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => addEmotion(ch.id)}
                      className="rounded-lg bg-surface2 px-2.5 py-1 text-xs text-slate-300 hover:bg-brand/15 hover:text-brand"
                    >
                      + 전용 상태 추가
                    </button>
                  </div>
                  {extraIndividualEmotions.length > 0 && (
                    <div className="space-y-2">
                      {extraIndividualEmotions.map((em, extraIdx) => {
                        const rawIdx = ch.emotions.findIndex(item => item.id === em.id);
                        const isPreviewing = activeEmotion === em.name && !!em.name.trim();
                        const effectiveScale = typeof em.scale === 'number' ? em.scale : ch.scale;
                        const hasCustomScale = typeof em.scale === 'number';
                        const emoCollapsed = !expandedEmotionIds[em.id];
                        const emoLabel = em.name.trim() || `전용 상태 ${extraIdx + 1}`;
                        const autoLegacyUrl = !em.image_url.trim() && legacyEnabled
                          ? buildLegacyImageUrl(legacyImageLink, ch.legacy_code, em.legacy_code)
                          : '';
                        const resolvedEmoUrl = em.image_url.trim() || autoLegacyUrl;
                        const emoThumb = isValidExternalImageUrl(resolvedEmoUrl) ? resolvedEmoUrl : '';
                        return (
                          <div key={em.id} className="flex flex-col gap-2 rounded-lg bg-surface2/50 p-2.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-slate-300 hover:bg-slate-500/20"
                                aria-expanded={!emoCollapsed}
                                aria-label={emoCollapsed ? `${emoLabel} 펼치기` : `${emoLabel} 접기`}
                                onClick={() => toggleEmotionCollapsed(em.id)}
                              >
                                <InterfaceIcon name={emoCollapsed ? 'down' : 'up'} />
                              </button>
                              {emoThumb ? (
                                <div className="h-9 w-8 shrink-0 overflow-hidden rounded border border-white/10 bg-surface">
                                  <CachedImage src={emoThumb} alt={emoLabel} className="h-full w-full object-cover object-top" />
                                </div>
                              ) : (
                                <div className="flex h-9 w-8 shrink-0 items-center justify-center rounded border border-dashed border-white/10 bg-surface text-[9px] text-slate-500">
                                  미등록
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => toggleEmotionCollapsed(em.id)}
                                className="min-w-0 flex-1 truncate text-left text-xs font-medium text-slate-200"
                              >
                                {emoLabel}
                                {legacyEnabled && em.legacy_code?.trim() && (
                                  <span className="ml-1.5 rounded bg-surface px-1 py-0.5 font-mono text-[10px] stage-legacy-code">
                                    {em.legacy_code.trim()}
                                  </span>
                                )}
                                <span className="ml-1.5 text-[11px] font-normal text-slate-500">크기 {effectiveScale}%</span>
                              </button>
                              <button
                                type="button"
                                aria-label={`${emoLabel} 위로 이동`}
                                disabled={rawIdx <= 0}
                                onClick={() => moveEmotion(ch.id, rawIdx, rawIdx - 1)}
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                aria-label={`${emoLabel} 아래로 이동`}
                                disabled={rawIdx < 0 || rawIdx === ch.emotions.length - 1}
                                onClick={() => moveEmotion(ch.id, rawIdx, rawIdx + 1)}
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                              >
                                ↓
                              </button>
                            </div>
                            {!emoCollapsed && (
                              <>
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                  <input
                                    value={em.name}
                                    onChange={e => patchEmotion(ch.id, em.id, { name: e.target.value })}
                                    placeholder="상태 (예: 각성)"
                                    className="w-full rounded-lg bg-surface px-2.5 py-1.5 text-xs text-white outline-none sm:w-32"
                                  />
                                  {legacyEnabled && (
                                    <input
                                      value={em.legacy_code ?? ''}
                                      onChange={e => patchEmotion(ch.id, em.id, { legacy_code: e.target.value })}
                                      placeholder="코드"
                                      aria-label={`${emoLabel} 슬롯 코드`}
                                      className="w-full rounded-lg bg-surface px-2.5 py-1.5 font-mono text-xs stage-legacy-code placeholder-slate-500 outline-none sm:w-24"
                                    />
                                  )}
                                  <input
                                    value={em.image_url}
                                    onChange={e => patchEmotion(ch.id, em.id, { image_url: e.target.value })}
                                    placeholder={autoLegacyUrl ? '직접 URL 덮어쓰기 (비워두면 자동 조합)' : 'https://example.com/state.png'}
                                    className="min-w-0 flex-1 rounded-lg bg-surface px-2.5 py-1.5 text-xs text-white outline-none"
                                  />
                                  <div className="flex items-center justify-end gap-1.5">
                                    {em.name.trim() && (
                                      <button
                                        type="button"
                                        onClick={() => setPreviewEmotions(prev => ({ ...prev, [ch.id]: isPreviewing ? '' : em.name }))}
                                        className={`rounded-md px-2 py-1 text-[11px] ${isPreviewing ? 'bg-brand text-white' : 'bg-surface text-slate-300'}`}
                                      >
                                        {isPreviewing ? '미리보기 중' : '보기'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => removeEmotion(ch.id, em.id)}
                                      aria-label="상태 슬롯 삭제"
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-surface text-red-400 hover:bg-red-500/15"
                                    >
                                      <InterfaceIcon name="close" />
                                    </button>
                                  </div>
                                </div>
                                {autoLegacyUrl && (
                                  <p className="truncate font-mono text-[10px] stage-legacy-code">
                                    자동 조합: {autoLegacyUrl}
                                  </p>
                                )}
                                <input
                                  value={em.description ?? ''}
                                  onChange={e => patchEmotion(ch.id, em.id, { description: e.target.value })}
                                  placeholder="설명 (선택 · 비워두면 생략)"
                                  aria-label={`${em.name || '상태'} 설명`}
                                  className="w-full rounded-lg bg-surface px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 outline-none"
                                />
                                <div className="flex items-center gap-2 border-t border-white/5 pt-1.5 text-[11px]">
                                  <span className="shrink-0 text-slate-400">개별 크기</span>
                                  <input
                                    type="range"
                                    min={50}
                                    max={150}
                                    step={1}
                                    value={effectiveScale}
                                    aria-label={`${em.name || '상태'} 이미지 크기`}
                                    onChange={e => patchEmotion(ch.id, em.id, { scale: clampScale(Number(e.target.value)) })}
                                    className="min-w-0 flex-1"
                                  />
                                  <span className="w-9 shrink-0 text-right tabular-nums text-slate-200">{effectiveScale}%</span>
                                  {hasCustomScale && (
                                    <button
                                      type="button"
                                      onClick={() => patchEmotion(ch.id, em.id, { scale: undefined })}
                                      className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-white"
                                    >
                                      기본값
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
            <div className="space-y-2 rounded-xl border border-surface2 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-200">상태 슬롯 ({ch.emotions.length})</span>
                <button
                  type="button"
                  onClick={() => addEmotion(ch.id)}
                  className="rounded-lg bg-surface2 px-2.5 py-1 text-xs text-brand hover:bg-brand/15"
                >
                  + 상태 추가
                </button>
              </div>
              {ch.emotions.length === 0 ? (
                <p className="text-[11px] text-slate-500">상태 슬롯을 추가하면 표정·복장·전투 상태 등 상황별 스탠딩을 전환할 수 있어요.</p>
              ) : (
                <div className="space-y-2">
                  {ch.emotions.map((em, emoIdx) => {
                    const isPreviewing = activeEmotion === em.name && !!em.name.trim();
                    const effectiveScale = typeof em.scale === 'number' ? em.scale : ch.scale;
                    const hasCustomScale = typeof em.scale === 'number';
                    const emoCollapsed = !expandedEmotionIds[em.id];
                    const emoLabel = em.name.trim() || `상태 ${emoIdx + 1}`;
                    const autoLegacyUrl = !em.image_url.trim() && legacyEnabled
                      ? buildLegacyImageUrl(legacyImageLink, ch.legacy_code, em.legacy_code)
                      : '';
                    const resolvedEmoUrl = em.image_url.trim() || autoLegacyUrl;
                    const emoThumb = isValidExternalImageUrl(resolvedEmoUrl) ? resolvedEmoUrl : '';
                    return (
                      <div key={em.id} className="flex flex-col gap-2 rounded-lg bg-surface2/50 p-2.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-slate-300 hover:bg-slate-500/20"
                            aria-expanded={!emoCollapsed}
                            aria-label={emoCollapsed ? `${emoLabel} 펼치기` : `${emoLabel} 접기`}
                            title={emoCollapsed ? '상태 펼치기' : '상태 접기'}
                            onClick={() => toggleEmotionCollapsed(em.id)}
                          >
                            <InterfaceIcon name={emoCollapsed ? 'down' : 'up'} />
                          </button>
                          {emoThumb ? (
                            <div className="h-9 w-8 shrink-0 overflow-hidden rounded border border-white/10 bg-surface">
                              <CachedImage src={emoThumb} alt={emoLabel} className="h-full w-full object-cover object-top" />
                            </div>
                          ) : (
                            <div className="flex h-9 w-8 shrink-0 items-center justify-center rounded border border-dashed border-white/10 bg-surface text-[9px] text-slate-500">
                              미등록
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleEmotionCollapsed(em.id)}
                            className="min-w-0 flex-1 truncate text-left text-xs font-medium text-slate-200"
                          >
                            {emoLabel}
                            {legacyEnabled && em.legacy_code?.trim() && (
                              <span className="ml-1.5 rounded bg-surface px-1 py-0.5 font-mono text-[10px] stage-legacy-code">
                                {em.legacy_code.trim()}
                              </span>
                            )}
                            <span className="ml-1.5 text-[11px] font-normal text-slate-500">크기 {effectiveScale}%</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`${emoLabel} 위로 이동`}
                            title="위로 이동"
                            disabled={emoIdx === 0}
                            onClick={() => moveEmotion(ch.id, emoIdx, emoIdx - 1)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            aria-label={`${emoLabel} 아래로 이동`}
                            title="아래로 이동"
                            disabled={emoIdx === ch.emotions.length - 1}
                            onClick={() => moveEmotion(ch.id, emoIdx, emoIdx + 1)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                          >
                            ↓
                          </button>
                        </div>
                        {!emoCollapsed && (
                        <>
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <input
                            value={em.name}
                            onChange={e => patchEmotion(ch.id, em.id, { name: e.target.value })}
                            placeholder="상태 (예: 웃음, 교복)"
                            className="w-full rounded-lg bg-surface px-2.5 py-1.5 text-xs text-white outline-none sm:w-32"
                          />
                          {legacyEnabled && (
                            <input
                              value={em.legacy_code ?? ''}
                              onChange={e => patchEmotion(ch.id, em.id, { legacy_code: e.target.value })}
                              placeholder="코드"
                              aria-label={`${emoLabel} 슬롯 코드`}
                              className="w-full rounded-lg bg-surface px-2.5 py-1.5 font-mono text-xs stage-legacy-code placeholder-slate-500 outline-none sm:w-24"
                            />
                          )}
                          <input
                            value={em.image_url}
                            onChange={e => patchEmotion(ch.id, em.id, { image_url: e.target.value })}
                            placeholder={autoLegacyUrl ? '직접 URL 덮어쓰기 (비워두면 자동 조합)' : 'https://example.com/state.png'}
                            className="min-w-0 flex-1 rounded-lg bg-surface px-2.5 py-1.5 text-xs text-white outline-none"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            {em.name.trim() && (
                              <button
                                type="button"
                                onClick={() => setPreviewEmotions(prev => ({ ...prev, [ch.id]: isPreviewing ? '' : em.name }))}
                                className={`rounded-md px-2 py-1 text-[11px] ${isPreviewing ? 'bg-brand text-white' : 'bg-surface text-slate-300'}`}
                              >
                                {isPreviewing ? '미리보기 중' : '보기'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeEmotion(ch.id, em.id)}
                              aria-label="상태 슬롯 삭제"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-surface text-red-400 hover:bg-red-500/15"
                            >
                              <InterfaceIcon name="close" />
                            </button>
                          </div>
                        </div>
                        {autoLegacyUrl && (
                          <p className="truncate font-mono text-[10px] stage-legacy-code">
                            자동 조합: {autoLegacyUrl}
                          </p>
                        )}
                        <input
                          value={em.description ?? ''}
                          onChange={e => patchEmotion(ch.id, em.id, { description: e.target.value })}
                          placeholder="설명 (선택 · 비워두면 생략, 예: 학교 교복 차림일 때)"
                          aria-label={`${em.name || '상태'} 설명`}
                          className="w-full rounded-lg bg-surface px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 outline-none"
                        />
                        <div className="flex items-center gap-2 border-t border-white/5 pt-1.5 text-[11px]">
                          <span className="shrink-0 text-slate-400">개별 크기</span>
                          <input
                            type="range"
                            min={50}
                            max={150}
                            step={1}
                            value={effectiveScale}
                            aria-label={`${em.name || '상태'} 이미지 크기`}
                            onChange={e => patchEmotion(ch.id, em.id, { scale: clampScale(Number(e.target.value)) })}
                            className="min-w-0 flex-1"
                          />
                          <span className="w-9 shrink-0 text-right tabular-nums text-slate-200">{effectiveScale}%</span>
                          {hasCustomScale && (
                            <button
                              type="button"
                              onClick={() => patchEmotion(ch.id, em.id, { scale: undefined })}
                              className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-white"
                            >
                              기본값
                            </button>
                          )}
                        </div>
                        </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}
            </>
            )}
          </section>
        );
      })}
      {characters.length > 0 && (
        <button type="button" onClick={addCharacter}
          className="w-full rounded-xl border border-dashed border-brand/50 bg-brand/5 py-3 text-sm font-semibold text-brand hover:bg-brand/15">
          + 인물 추가
        </button>
      )}
    </div>
  );
}
