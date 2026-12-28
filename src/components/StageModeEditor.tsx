import { useEffect, useState, type CSSProperties } from 'react';
import CachedImage, { useCachedImageUrl } from './CachedImage';
import { CODE_BLOCK_STYLES, type CodeBlockStyle } from '@/lib/codeBlockStyles';
import {
  clampOffsetY,
  clampScale,
  DEFAULT_STAGE_UI,
  getDefaultLocation,
  isValidExternalImageUrl,
  normalizeStageConfig,
  resolveCharacterImageUrl,
  resolveCharacterScale,
  resolveLocationImageUrl,
  resolveStageColorCss,
  shouldAutoFlipForPosition,
  STAGE_AFFINITY_ICONS,
  STAGE_CUTSCENE_CATEGORIES,
  STAGE_DIALOGUE_SHAPES,
  STAGE_FALLBACK_ASSETS,
  STAGE_THEME_COLOR,
  type StageAffinityIcon,
  type StageCharacter,
  type StageCutscene,
  type StageDialogueShape,
  type StageLocation,
  type StageUiAppearance,
  type StageWorkConfig,
} from '@/lib/stageConfig';
import ChoiceDropdown from './ChoiceDropdown';
import InterfaceIcon from './InterfaceIcon';
import StageNameColorPicker from './StageNameColorPicker';
import Toggle from './Toggle';
import './StageModeEditor.css';

type SubTab = 'general' | 'characters' | 'locations' | 'cutscenes';

interface Props {
  config: StageWorkConfig | null | undefined;
  onChange: (next: StageWorkConfig) => void;
}

function ImagePreviewBox({
  url,
  alt,
  aspectClass = 'aspect-video',
  contain = false,
  emptyLabel = '외부 이미지 링크를 입력하면 미리보기가 표시돼요',
}: {
  url: string;
  alt: string;
  aspectClass?: string;
  contain?: boolean;
  emptyLabel?: string;
}) {
  const [failed, setFailed] = useState(false);
  const trimmed = url.trim();
  const valid = isValidExternalImageUrl(trimmed);

  useEffect(() => {
    setFailed(false);
  }, [trimmed]);

  return (
    <div className={`relative overflow-hidden rounded-lg border border-surface2 bg-surface2/60 ${aspectClass}`}>
      {!trimmed ? (
        <div className="flex h-full w-full items-center justify-center p-2 text-center text-[11px] text-slate-500">
          {emptyLabel}
        </div>
      ) : !valid ? (
        <div className="flex h-full w-full items-center justify-center p-2 text-center text-[11px] text-amber-400">
          http:// 또는 https://로 시작하는 이미지 링크를 입력해 주세요
        </div>
      ) : failed ? (
        <div className="flex h-full w-full items-center justify-center p-2 text-center text-[11px] text-red-400">
          이미지를 불러오지 못했어요. 외부 링크가 공개되어 있는지 확인해 주세요.
        </div>
      ) : (
        <CachedImage
          src={trimmed}
          alt={alt}
          onError={() => setFailed(true)}
          className={`h-full w-full ${contain ? 'object-contain object-bottom' : 'object-cover'}`}
        />
      )}
    </div>
  );
}

function CharacterScaleComparison({
  character,
  allCharacters,
  locations,
  breathingEnabled,
  previewEmotion,
  ui,
}: {
  character: StageCharacter;
  allCharacters: StageCharacter[];
  locations: StageLocation[];
  breathingEnabled: boolean;
  previewEmotion: string;
  ui: StageUiAppearance;
}) {
  const peers = allCharacters.filter(c => c.id !== character.id);
  const [compareId, setCompareId] = useState<string>('__guide__');
  const [ratio, setRatio] = useState<'landscape' | 'portrait'>('landscape');

  const comparePeer = peers.find(c => c.id === compareId) ?? null;
  const activeUrl = resolveCharacterImageUrl(character, previewEmotion);
  const peerUrl = comparePeer ? resolveCharacterImageUrl(comparePeer, '') : '';
  const defaultLoc = getDefaultLocation(locations);
  const rawSampleBg = (defaultLoc ? resolveLocationImageUrl(defaultLoc, 'day') : '')
    || locations.map(l => resolveLocationImageUrl(l, 'day')).find(Boolean)
    || (ratio === 'portrait' ? STAGE_FALLBACK_ASSETS.bgPortrait : STAGE_FALLBACK_ASSETS.bgLandscape);
  const sampleBg = useCachedImageUrl(rawSampleBg);

  const compareChoices = [
    { value: '__guide__', label: '기본 실루엣 (100% 기준)' },
    ...peers.map(c => ({ value: c.id, label: c.name.trim() || c.aliases.find(a => a.trim())?.trim() || c.full_name.trim() || '이름 없는 인물' })),
  ];

  const activeScale = resolveCharacterScale(character, previewEmotion);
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
            onChange={setCompareId}
            triggerClass="rounded-lg bg-surface px-2.5 py-1.5 text-xs text-slate-200"
          />
          <div className="flex rounded-lg bg-surface p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setRatio('landscape')}
              className={`rounded-md px-2 py-1 ${ratio === 'landscape' ? 'bg-brand text-white' : 'text-slate-400'}`}
            >
              가로형
            </button>
            <button
              type="button"
              onClick={() => setRatio('portrait')}
              className={`rounded-md px-2 py-1 ${ratio === 'portrait' ? 'bg-brand text-white' : 'text-slate-400'}`}
            >
              세로형
            </button>
          </div>
        </div>
      </div>

      <div
        className={`stage-preview-stage mx-auto w-full ${ratio === 'portrait' ? 'aspect-[9/14] max-w-[260px]' : 'aspect-[16/9]'}`}
        style={{
          ...dialoguePreviewStyle,
          backgroundImage: `linear-gradient(to top, rgba(9,13,22,0.72), rgba(9,13,22,0.22)), url(${sampleBg})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        <div className="stage-preview-grid" />

        {/* Top corner scale pills so they never cover the dialogue box */}
        <div className="pointer-events-none absolute inset-x-2.5 top-2 z-10 flex items-center justify-between gap-2">
          <span className="whitespace-nowrap rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-slate-300">
            {comparePeer ? `${comparePeer.name || '비교 인물'} (${comparePeer.scale}%)` : '기준 100%'}
          </span>
          <span
            className="whitespace-nowrap rounded bg-black/75 px-2 py-0.5 text-[10px] font-medium text-white"
            style={{ borderLeft: `3px solid ${charColorCss}` }}
          >
            {character.name || '현재 인물'} ({activeScale}%)
          </span>
        </div>

        {/* Standing figures */}
        <div className="relative flex h-full w-full items-end justify-center gap-2 px-3 pt-4">
          {comparePeer ? (
            <div className="relative flex h-[86%] w-[44%] items-end justify-center">
              <CachedImage
                src={isValidExternalImageUrl(peerUrl) ? peerUrl : STAGE_FALLBACK_ASSETS.char2}
                alt={comparePeer.name || '비교 인물'}
                className={`stage-standing-figure max-h-full max-w-full object-contain object-bottom opacity-75 brightness-75 ${comparePeer.bottom_fade ? 'is-bottom-fade' : ''} ${breathingEnabled ? 'is-breathing' : ''}`}
                style={{
                  '--stage-scale': comparePeer.scale / 100,
                  '--stage-offset-y': `${comparePeer.offset_y}%`,
                  '--stage-flip': peerFlipped ? -1 : 1,
                  '--stage-breathe-delay': '-1.7s',
                } as CSSProperties}
              />
            </div>
          ) : (
            <div className="relative flex h-[86%] w-[40%] items-end justify-center">
              <CachedImage
                src={STAGE_FALLBACK_ASSETS.char1}
                alt="기준 실루엣"
                className="stage-standing-figure max-h-full max-w-full object-contain object-bottom opacity-65"
                style={{ '--stage-scale': 1, '--stage-offset-y': '0%', '--stage-flip': 1 } as CSSProperties}
              />
            </div>
          )}

          <div className="relative flex h-[86%] w-[48%] items-end justify-center">
            <CachedImage
              src={isValidExternalImageUrl(activeUrl) ? activeUrl : STAGE_FALLBACK_ASSETS.char2}
              alt={character.name || '현재 인물'}
              className={`stage-standing-figure max-h-full max-w-full object-contain object-bottom ${character.bottom_fade ? 'is-bottom-fade' : ''} ${breathingEnabled ? 'is-breathing' : ''}`}
              style={{
                '--stage-scale': activeScale / 100,
                '--stage-offset-y': `${character.offset_y}%`,
                '--stage-flip': charFlipped ? -1 : 1,
                '--stage-breathe-delay': '0s',
              } as CSSProperties}
            />
          </div>
        </div>

        {/* Bottom dialogue box overlay matching actual stage chat box */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10">
          <div className={`stage-dialogue-preview is-compact shape-${ui.dialogue_shape}`}>
            <div className="mb-0.5 flex items-center gap-1.5">
              <span
                className="h-3 w-[2.5px] rounded-full"
                style={{ backgroundColor: charColorCss }}
              />
              <span className="truncate text-[11px] font-bold tracking-wide">
                {character.name.trim() || '현재 인물'}
              </span>
            </div>
            <p className="line-clamp-2 text-[10px] leading-snug opacity-90">
              대사창이 이 높이까지 올라와요. 얼굴과 상체가 잘 보이도록 크기와 위치를 맞춰 보세요.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function StageModeEditor({ config, onChange }: Props) {
  const stage = normalizeStageConfig(config);
  const [subTab, setSubTab] = useState<SubTab>('general');
  const [previewEmotions, setPreviewEmotions] = useState<Record<string, string>>({});
  const [expandedLocationIds, setExpandedLocationIds] = useState<Record<string, boolean>>({});
  const [showLocationPreviews, setShowLocationPreviews] = useState(true);

  function update(patch: Partial<StageWorkConfig>) {
    onChange({ ...stage, ...patch });
  }

  function updateUi(patch: Partial<StageUiAppearance>) {
    onChange({ ...stage, ui: { ...stage.ui, ...patch } });
  }

  function addCharacter() {
    const next: StageCharacter = {
      id: crypto.randomUUID(),
      name: '',
      full_name: '',
      aliases: [],
      color: STAGE_THEME_COLOR,
      default_image_url: '',
      scale: 100,
      offset_y: 0,
      auto_flip: false,
      facing: 'right',
      bottom_fade: false,
      emotions: [],
    };
    update({ characters: [...stage.characters, next] });
  }

  function patchCharacter(id: string, change: Partial<StageCharacter>) {
    update({
      characters: stage.characters.map(ch => (ch.id === id ? { ...ch, ...change } : ch)),
    });
  }

  function addCharacterAlias(charId: string) {
    update({
      characters: stage.characters.map(ch =>
        ch.id === charId ? { ...ch, full_name: '', aliases: [...ch.aliases, ''] } : ch,
      ),
    });
  }

  function patchCharacterAlias(charId: string, aliasIdx: number, value: string) {
    update({
      characters: stage.characters.map(ch =>
        ch.id === charId
          ? { ...ch, full_name: '', aliases: ch.aliases.map((a, i) => (i === aliasIdx ? value : a)) }
          : ch,
      ),
    });
  }

  function removeCharacterAlias(charId: string, aliasIdx: number) {
    update({
      characters: stage.characters.map(ch =>
        ch.id === charId
          ? { ...ch, full_name: '', aliases: ch.aliases.filter((_, i) => i !== aliasIdx) }
          : ch,
      ),
    });
  }

  function removeCharacter(id: string) {
    update({ characters: stage.characters.filter(ch => ch.id !== id) });
  }

  function addEmotion(charId: string) {
    update({
      characters: stage.characters.map(ch =>
        ch.id === charId
          ? { ...ch, emotions: [...ch.emotions, { id: crypto.randomUUID(), name: '', image_url: '' }] }
          : ch,
      ),
    });
  }

  function patchEmotion(charId: string, emoId: string, change: { name?: string; image_url?: string; description?: string; scale?: number }) {
    update({
      characters: stage.characters.map(ch =>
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
                return next;
              }),
            }
          : ch,
      ),
    });
  }

  function removeEmotion(charId: string, emoId: string) {
    update({
      characters: stage.characters.map(ch =>
        ch.id === charId
          ? { ...ch, emotions: ch.emotions.filter(em => em.id !== emoId) }
          : ch,
      ),
    });
  }

  function addLocation() {
    const next: StageLocation = {
      id: crypto.randomUUID(),
      name: '',
      description: '',
      is_default: false,
      day_image_url: '',
      night_image_url: '',
      day_portrait_url: '',
      night_portrait_url: '',
    };
    setExpandedLocationIds(prev => ({ ...prev, [next.id]: true }));
    update({ locations: [...stage.locations, next] });
  }

  function patchLocation(id: string, change: Partial<StageLocation>) {
    update({
      locations: stage.locations.map(loc => (loc.id === id ? { ...loc, ...change } : loc)),
    });
  }

  function removeLocation(id: string) {
    setExpandedLocationIds(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    update({ locations: stage.locations.filter(loc => loc.id !== id) });
  }

  function moveLocation(fromIndex: number, toIndex: number) {
    if (toIndex < 0 || toIndex >= stage.locations.length || fromIndex === toIndex) return;
    const next = [...stage.locations];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    update({ locations: next });
  }

  function toggleDefaultLocation(id: string) {
    const target = stage.locations.find(loc => loc.id === id);
    if (!target) return;
    const nextDefault = !target.is_default;
    update({
      locations: stage.locations.map(loc => ({
        ...loc,
        is_default: nextDefault ? loc.id === id : false,
      })),
    });
  }

  const allLocationsCollapsed = stage.locations.length > 0 && stage.locations.every(loc => !expandedLocationIds[loc.id]);

  function toggleLocationCollapsed(id: string) {
    setExpandedLocationIds(prev => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleAllLocations() {
    const nextExpanded = allLocationsCollapsed;
    setExpandedLocationIds(prev => {
      const next = { ...prev };
      for (const loc of stage.locations) next[loc.id] = nextExpanded;
      return next;
    });
  }

  function addCutscene() {
    const next: StageCutscene = {
      id: crypto.randomUUID(),
      name: '',
      category: 'event',
      description: '',
      image_url: '',
    };
    update({ cutscenes: [...stage.cutscenes, next] });
  }

  function patchCutscene(id: string, change: Partial<StageCutscene>) {
    update({
      cutscenes: stage.cutscenes.map(cg => (cg.id === id ? { ...cg, ...change } : cg)),
    });
  }

  function removeCutscene(id: string) {
    update({ cutscenes: stage.cutscenes.filter(cg => cg.id !== id) });
  }

  const previewStyle = (stage.ui.use_theme_colors
    ? {
        '--stage-accent': 'rgb(var(--color-brand))',
        '--stage-panel': 'rgb(var(--color-bg))',
        '--stage-text': 'var(--page-text, #f8fafc)',
      }
    : {
        '--stage-accent': stage.ui.accent_color,
        '--stage-panel': stage.ui.panel_bg_color,
        '--stage-text': stage.ui.text_color,
      }) as CSSProperties;

  const dialogueShapeChoices = STAGE_DIALOGUE_SHAPES.map(item => ({ value: item.value as StageDialogueShape, label: item.label }));
  const currentShapeInfo = STAGE_DIALOGUE_SHAPES.find(item => item.value === stage.ui.dialogue_shape) ?? STAGE_DIALOGUE_SHAPES[0];
  const statusStyleChoices = CODE_BLOCK_STYLES.map(item => ({ value: item.value as CodeBlockStyle, label: item.label }));
  const affinitySymbol = STAGE_AFFINITY_ICONS.find(item => item.value === stage.affinity_icon)?.symbol ?? '♥';
  const firstChar = stage.characters[0];
  const sampleSpeaker = firstChar?.name.trim() || '세라';
  const sampleSpeakerColor = firstChar ? resolveStageColorCss(firstChar.color) : 'var(--stage-accent)';
  const sampleCharImg = (firstChar && isValidExternalImageUrl(resolveCharacterImageUrl(firstChar, '')))
    ? resolveCharacterImageUrl(firstChar, '')
    : STAGE_FALLBACK_ASSETS.char2;
  const defaultLoc = getDefaultLocation(stage.locations);
  const rawSampleBgImg = (defaultLoc ? resolveLocationImageUrl(defaultLoc, 'day') : '')
    || stage.locations.map(l => resolveLocationImageUrl(l, 'day')).find(Boolean)
    || STAGE_FALLBACK_ASSETS.bgLandscape;
  const sampleBgImg = useCachedImageUrl(rawSampleBgImg);

  return (
    <div className="stage-mode-editor flex flex-col gap-4">
      <div className="rounded-xl border border-surface2 bg-surface p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">스테이지 모드</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              외부 이미지 링크로 인물·장소·특수 컷신을 등록해 비주얼 노벨처럼 연출해요. 채팅방에서 언제든 일반 채팅과 자유롭게 전환할 수 있습니다.
            </p>
          </div>
          <Toggle
            checked={stage.enabled}
            onChange={enabled => update({ enabled })}
            aria-label="스테이지 모드 설정 활성화"
          />
        </div>
      </div>

      {/* 하위 탭 */}
      <div className="flex flex-wrap gap-1.5" aria-label="스테이지 모드 설정 분류">
        {([
          ['general', '기본 · 디자인', null],
          ['characters', '인물', stage.characters.length],
          ['locations', '장소', stage.locations.length],
          ['cutscenes', '특수 컷신', stage.cutscenes.length],
        ] as [SubTab, string, number | null][]).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            aria-pressed={subTab === key}
            onClick={() => setSubTab(key)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              subTab === key
                ? 'bg-brand/15 text-brand ring-1 ring-brand/50'
                : 'bg-surface text-slate-400 hover:bg-surface2'
            }`}
          >
            <span>{label}</span>
            {count !== null && <span className="tabular-nums opacity-75">{count}</span>}
          </button>
        ))}
      </div>

      {/* 1. 기본 & 디자인 */}
      {subTab === 'general' && (
        <div className="flex flex-col gap-4">
          <section className="space-y-3 rounded-xl bg-surface p-4">
            <h3 className="text-sm font-semibold text-white">플레이 기본 설정</h3>

            <div>
              <label className="mb-1.5 block text-xs text-slate-400">새 채팅방 기본 화면</label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ['standard', '일반 채팅', '기존 텍스트·이미지 화면으로 시작'],
                  ['stage', '스테이지 모드', '비주얼 노벨 연출 화면으로 시작'],
                ] as const).map(([value, title, desc]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={stage.default_mode === value}
                    onClick={() => update({ default_mode: value, enabled: value === 'stage' ? true : stage.enabled })}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      stage.default_mode === value
                        ? 'border-brand bg-brand/10 text-white'
                        : 'border-surface2 bg-surface2/40 text-slate-300 hover:bg-surface2'
                    }`}
                  >
                    <p className="text-xs font-semibold">{title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-slate-400">기본 대사 끊기 방식</label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ['paragraph', '문단 단위 (기본)', '빈 줄 기준으로 한 컷씩 진행'],
                  ['sentence', '문장 단위', '마침표(. ? !)마다 한 컷씩 진행'],
                ] as const).map(([value, title, desc]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={stage.default_cut_mode === value}
                    onClick={() => update({ default_cut_mode: value })}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      stage.default_cut_mode === value
                        ? 'border-brand bg-brand/10 text-white'
                        : 'border-surface2 bg-surface2/40 text-slate-300 hover:bg-surface2'
                    }`}
                  >
                    <p className="text-xs font-semibold">{title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg bg-surface2/50 p-3">
              <div>
                <p className="text-xs font-medium text-white">스탠딩 미세 호흡 효과</p>
                <p className="mt-0.5 text-[11px] text-slate-400">캐릭터가 정지 화면에 머물 때 아주 살짝 숨 쉬듯 움직여 생동감을 줘요.</p>
              </div>
              <Toggle
                checked={stage.breathing_enabled}
                onChange={breathing_enabled => update({ breathing_enabled })}
                aria-label="스탠딩 미세 호흡 효과"
              />
            </div>

            <div className="space-y-2.5 rounded-lg bg-surface2/50 p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-white">이름표 옆 호감도 표시</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    AI가 <code className="rounded bg-surface px-1 py-0.5 text-[10px]">{'{{aff::인물:수치}}'}</code> 태그로 호감도를 전달하면 대사창 이름표 옆에 배지로 띄워요.
                  </p>
                </div>
                <Toggle
                  checked={stage.affinity_enabled}
                  onChange={affinity_enabled => update({ affinity_enabled })}
                  aria-label="이름표 옆 호감도 표시"
                />
              </div>
              {stage.affinity_enabled && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2">
                  <span className="text-[11px] text-slate-400">호감도 아이콘</span>
                  <div className="flex flex-wrap gap-1">
                    {STAGE_AFFINITY_ICONS.map(item => (
                      <button
                        key={item.value}
                        type="button"
                        aria-pressed={stage.affinity_icon === item.value}
                        onClick={() => update({ affinity_icon: item.value as StageAffinityIcon })}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs transition-colors ${
                          stage.affinity_icon === item.value
                            ? 'bg-brand text-white'
                            : 'bg-surface text-slate-300 hover:text-white'
                        }`}
                      >
                        <span aria-hidden="true">{item.symbol}</span>
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="space-y-4 rounded-xl bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">스테이지 UI 모양 & 색상</h3>
                <p className="mt-0.5 text-xs text-slate-400">대사창 모양과 상태창 스타일, 포인트 색상을 취향에 맞게 조합해 보세요.</p>
              </div>
              <button
                type="button"
                onClick={() => updateUi({ ...DEFAULT_STAGE_UI })}
                className="shrink-0 rounded-lg bg-surface2 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white"
              >
                기본값 복원
              </button>
            </div>

            {/* 실시간 미니 미리보기 */}
            <div
              className="stage-preview-stage flex aspect-[16/10] w-full flex-col justify-between sm:aspect-[16/9]"
              style={{
                ...previewStyle,
                ...(sampleBgImg
                  ? {
                      backgroundImage: `linear-gradient(to bottom, rgba(9,13,22,0.45), rgba(9,13,22,0.12) 45%, rgba(9,13,22,0.65)), url(${sampleBgImg})`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }
                  : {}),
              }}
            >
              <div className="relative z-10 flex items-start justify-between p-3">
                <div className="stage-comm-inset flex h-12 w-12 items-center justify-center rounded-sm text-[9px] font-semibold text-sky-200/90">
                  COMM
                </div>
                <div className="stage-hud-strip">
                  <span>HIDE</span>
                  <span>LOG</span>
                  <span>SKIP</span>
                  <span style={{ color: 'var(--stage-accent)' }}>STATUS</span>
                </div>
              </div>

              <CachedImage
                src={sampleCharImg}
                alt={sampleSpeaker}
                className={`stage-standing-figure pointer-events-none absolute bottom-0 left-1/2 h-[82%] -translate-x-1/2 object-contain object-bottom ${firstChar?.bottom_fade ? 'is-bottom-fade' : ''} ${stage.breathing_enabled ? 'is-breathing' : ''}`}
                style={{ '--stage-scale': 1, '--stage-offset-y': '0%', '--stage-flip': firstChar?.flip ? -1 : 1 } as CSSProperties}
              />

              <div className={`stage-dialogue-preview relative z-10 shape-${stage.ui.dialogue_shape}`}>
                <div className="mb-1 flex items-center gap-2">
                  <span className="h-3.5 w-[3px] rounded-full" style={{ backgroundColor: sampleSpeakerColor }} />
                  <span className="text-xs font-bold tracking-wide">{sampleSpeaker}</span>
                  {stage.affinity_enabled && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/40 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white/95">
                      <span style={{ color: 'var(--stage-accent)' }} aria-hidden="true">{affinitySymbol}</span>
                      <span>95</span>
                    </span>
                  )}
                </div>
                <p className="text-xs leading-relaxed opacity-95">
                  안개가 생각보다 빠르게 내려오고 있어요. 등불이 꺼지기 전에 안쪽으로 들어가죠.
                </p>
                <span className="mt-1 block text-right text-[10px] opacity-75" style={{ color: 'var(--stage-accent)' }}>▼</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface2/40 p-3">
              <div>
                <p className="text-xs font-medium text-white">대사창 모양</p>
                <p className="mt-0.5 text-[11px] text-slate-400">{currentShapeInfo.desc}</p>
              </div>
              <ChoiceDropdown
                label="대사창 모양"
                available={dialogueShapeChoices}
                value={stage.ui.dialogue_shape}
                onChange={dialogue_shape => updateUi({ dialogue_shape })}
                triggerClass="rounded-lg bg-surface px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface2/40 p-3">
              <div>
                <p className="text-xs font-medium text-white">상태창(STATUS) · 연출 패널 모양</p>
                <p className="mt-0.5 text-[11px] text-slate-400">기존 상태창 디자인 테마를 스테이지 상태창과 해킹/단말기 패널에 그대로 적용해요.</p>
              </div>
              <ChoiceDropdown
                label="스테이지 상태창 모양"
                available={statusStyleChoices}
                value={stage.ui.status_style}
                onChange={status_style => updateUi({ status_style })}
                triggerClass="rounded-lg bg-surface px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg bg-surface2/40 p-3">
              <div>
                <p className="text-xs font-medium text-white">채팅 테마 색상 따라가기</p>
                <p className="mt-0.5 text-[11px] text-slate-400">켜면 아래 지정 색 대신 현재 채팅방 테마의 색상을 우선 사용해요.</p>
              </div>
              <Toggle
                checked={stage.ui.use_theme_colors}
                onChange={use_theme_colors => updateUi({ use_theme_colors })}
                aria-label="채팅 테마 색상 따라가기"
              />
            </div>

            {!stage.ui.use_theme_colors && (
              <div className="grid grid-cols-3 gap-2">
                {([
                  ['accent_color', '포인트 색'],
                  ['panel_bg_color', '대사창 배경'],
                  ['text_color', '글자 색'],
                ] as const).map(([field, label]) => (
                  <label key={field} className="flex flex-col gap-1.5 rounded-lg bg-surface2/40 p-2.5 text-xs text-slate-300">
                    <span>{label}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label={label}
                        value={stage.ui[field]}
                        onChange={e => updateUi({ [field]: e.target.value })}
                        className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-[11px] text-slate-400">{stage.ui[field]}</span>
                    </div>
                  </label>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2 rounded-xl bg-surface p-4">
            <label className="block text-xs font-medium text-slate-300">
              스테이지 연출 참고 메모 (선택 · 스테이지 모드 AI에게 함께 전달)
            </label>
            <textarea
              rows={3}
              value={stage.stage_prompt_note}
              onChange={e => update({ stage_prompt_note: e.target.value })}
              placeholder="예: 긴박한 장면에서는 shake나 danger 효과를 적극 사용하고, 원격 무전 시 comm 태그를 사용해 주세요."
              className="w-full resize-y rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
            />
            <p className="text-[11px] text-slate-500">
              일반 모드와 스테이지 모드의 시스템 프롬프트 자체를 분리하려면 <strong>메인 프롬프트</strong> 탭의 블록별 적용 모드(공통 / 일반 / 스테이지)를 사용해 주세요.
            </p>
          </section>
        </div>
      )}

      {/* 2. 인물 탭 */}
      {subTab === 'characters' && (
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-slate-300">
                대사의 <code className="rounded bg-surface2 px-1 py-0.5 text-[11px]">**이름** | &quot;대사&quot;</code>에서 대표 이름과 추가 이름(풀네임·가명·별칭)을 모두 자동 인식해요.
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                연출 태그가 없어도 인물이 등록돼 있으면 기본 이미지가 자동으로 나옵니다. 카우보이 샷(무릎~허벅지 위 구도) 투명 PNG/WebP 링크를 권장해요.
              </p>
            </div>
            <button
              type="button"
              onClick={addCharacter}
              className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white"
            >
              + 인물 추가
            </button>
          </div>

          {stage.characters.length === 0 && (
            <div className="rounded-xl border border-dashed border-surface2 p-6 text-center text-xs text-slate-500">
              등록된 인물이 없습니다.<br />인물을 추가해 기본 스탠딩과 상태 슬롯 링크를 연결해 보세요.
            </div>
          )}

          {stage.characters.map((ch, idx) => {
            const activeEmotion = previewEmotions[ch.id] ?? '';
            const aliasPreview = ch.aliases.map(a => a.trim()).filter(Boolean);
            return (
              <section key={ch.id} className="flex flex-col gap-3 rounded-xl bg-surface p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="h-3.5 w-1 shrink-0 rounded-full" style={{ backgroundColor: resolveStageColorCss(ch.color) }} />
                    <span className="text-sm font-semibold text-white">
                      {ch.name.trim() || `인물 ${idx + 1}`}
                    </span>
                    {aliasPreview.length > 0 && (
                      <span className="truncate text-xs text-slate-400">({aliasPreview.join(', ')})</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeCharacter(ch.id)}
                    className="shrink-0 text-xs text-red-400 hover:underline"
                  >
                    삭제
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">대표 이름 *</label>
                  <input
                    value={ch.name}
                    onChange={e => patchCharacter(ch.id, { name: e.target.value })}
                    placeholder="예: 루시"
                    className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
                  />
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

                {/* 위치별 자동 좌우 반전 & 하단부 페이드 */}
                <div className="flex flex-col gap-2 rounded-lg bg-surface2/50 px-3 py-2.5">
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
                  <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2">
                    <div>
                      <span className="text-xs font-medium text-slate-200">하단부 페이드</span>
                      <p className="text-[11px] text-slate-400">
                        스탠딩 이미지 아래쪽 경계를 자연스럽게 투명 페이드 처리해요.
                      </p>
                    </div>
                    <Toggle
                      checked={ch.bottom_fade === true}
                      onChange={bottom_fade => patchCharacter(ch.id, { bottom_fade })}
                      aria-label={`${ch.name || `인물 ${idx + 1}`} 하단부 페이드`}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-400">기본 스탠딩 이미지 (외부 URL · 미등록 상태 폴백용)</label>
                  <input
                    value={ch.default_image_url}
                    onChange={e => patchCharacter(ch.id, { default_image_url: e.target.value })}
                    placeholder="https://example.com/character_default.png"
                    className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
                  />
                </div>

                {/* 크기 & 높이 조절 + 실시간 비교 미리보기 */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex justify-between text-xs text-slate-400">
                      <span>이미지 크기 (비율)</span>
                      <span className="tabular-nums text-slate-200">{ch.scale}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={150}
                      step={1}
                      value={ch.scale}
                      aria-label={`${ch.name || `인물 ${idx + 1}`} 이미지 크기`}
                      onChange={e => patchCharacter(ch.id, { scale: clampScale(Number(e.target.value)) })}
                      className="w-full"
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>50% (작게)</span>
                      <span>100%</span>
                      <span>150% (크게)</span>
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-xs text-slate-400">
                      <span>상하 위치 미세조정</span>
                      <span className="tabular-nums text-slate-200">{ch.offset_y > 0 ? `+${ch.offset_y}%` : `${ch.offset_y}%`}</span>
                    </div>
                    <input
                      type="range"
                      min={-30}
                      max={30}
                      step={1}
                      value={ch.offset_y}
                      aria-label={`${ch.name || `인물 ${idx + 1}`} 상하 위치`}
                      onChange={e => patchCharacter(ch.id, { offset_y: clampOffsetY(Number(e.target.value)) })}
                      className="w-full"
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>위로</span>
                      <span>0%</span>
                      <span>아래로</span>
                    </div>
                  </div>
                </div>

                <CharacterScaleComparison
                  character={ch}
                  allCharacters={stage.characters}
                  locations={stage.locations}
                  breathingEnabled={stage.breathing_enabled}
                  previewEmotion={activeEmotion}
                  ui={stage.ui}
                />

                {/* 상태 슬롯 */}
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
                      {ch.emotions.map(em => {
                        const isPreviewing = activeEmotion === em.name && !!em.name.trim();
                        const effectiveScale = typeof em.scale === 'number' ? em.scale : ch.scale;
                        const hasCustomScale = typeof em.scale === 'number';
                        return (
                          <div key={em.id} className="flex flex-col gap-2 rounded-lg bg-surface2/50 p-2.5">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <input
                                value={em.name}
                                onChange={e => patchEmotion(ch.id, em.id, { name: e.target.value })}
                                placeholder="상태 (예: 웃음, 교복)"
                                className="w-full rounded-lg bg-surface px-2.5 py-1.5 text-xs text-white outline-none sm:w-32"
                              />
                              <input
                                value={em.image_url}
                                onChange={e => patchEmotion(ch.id, em.id, { image_url: e.target.value })}
                                placeholder="https://example.com/state.png"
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
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* 3. 장소 탭 */}
      {subTab === 'locations' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-300">장소별로 낮·밤 배경 또는 단일 시간대 배경의 가로형·세로형 이미지를 등록해요.</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                <strong>기본 설정</strong>한 장소는 시작 화면과 배경 태그가 없거나 일치하지 않을 때 폴백으로 사용돼요. 장소를 <strong>1개만</strong> 등록하면 별도 설정 없이도 기본 배경으로 자동 고정됩니다.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {stage.locations.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowLocationPreviews(prev => !prev)}
                  className="inline-flex min-h-8 items-center justify-center rounded-lg bg-surface px-2.5 py-1.5 text-xs text-slate-300 hover:bg-surface2"
                >
                  {showLocationPreviews ? '미리보기 접기' : '미리보기 펼치기'}
                </button>
              )}
              {stage.locations.length > 1 && (
                <button
                  type="button"
                  onClick={toggleAllLocations}
                  className="inline-flex min-h-8 items-center justify-center rounded-lg bg-surface px-2.5 py-1.5 text-xs text-slate-300 hover:bg-surface2"
                >
                  {allLocationsCollapsed ? '모두 펼치기' : '모두 접기'}
                </button>
              )}
              <button
                type="button"
                onClick={addLocation}
                className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white"
              >
                + 장소 추가
              </button>
            </div>
          </div>

          {stage.locations.length === 0 && (
            <div className="rounded-xl border border-dashed border-surface2 p-6 text-center text-xs text-slate-500">
              등록된 장소가 없습니다.<br />주요 배경의 외부 이미지 링크를 추가해 보세요.
            </div>
          )}

          {stage.locations.map((loc, idx) => {
            const collapsed = !expandedLocationIds[loc.id];
            const isSoleLocation = stage.locations.length === 1;
            const isEffectiveDefault = isSoleLocation || loc.is_default === true;
            const thumbUrl = [loc.day_image_url, loc.night_image_url, loc.day_portrait_url, loc.night_portrait_url]
              .map(u => u.trim())
              .find(u => isValidExternalImageUrl(u)) ?? '';
            const imageSlotCount = loc.single_period
              ? [loc.day_image_url, loc.day_portrait_url].filter(u => u.trim()).length
              : [loc.day_image_url, loc.day_portrait_url, loc.night_image_url, loc.night_portrait_url].filter(u => u.trim()).length;
            const totalSlots = loc.single_period ? 2 : 4;
            const locLabel = loc.name.trim() || `장소 ${idx + 1}`;

            return (
              <section
                key={loc.id}
                className={`flex flex-col gap-3 rounded-xl bg-surface p-3 sm:p-4 ${
                  isEffectiveDefault ? 'ring-1 ring-brand/40' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface2 text-slate-300 hover:bg-slate-500/20"
                      aria-expanded={!collapsed}
                      aria-label={collapsed ? `${locLabel} 펼치기` : `${locLabel} 접기`}
                      title={collapsed ? '장소 펼치기' : '장소 접기'}
                      onClick={() => toggleLocationCollapsed(loc.id)}
                    >
                      <InterfaceIcon name={collapsed ? 'down' : 'up'} />
                    </button>
                    <span className="truncate text-sm font-semibold text-white">{locLabel}</span>
                    {isSoleLocation ? (
                      <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-medium text-brand">
                        ★ 기본 배경 (단일 자동)
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-pressed={loc.is_default === true}
                        onClick={() => toggleDefaultLocation(loc.id)}
                        title={loc.is_default ? '기본 장소 해제' : '기본 장소로 설정 (시작 화면 및 태그 폴백)'}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          loc.is_default
                            ? 'bg-brand/20 text-brand ring-1 ring-brand/50'
                            : 'bg-surface2 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span aria-hidden="true">{loc.is_default ? '★' : '☆'}</span>
                        <span>{loc.is_default ? '기본 장소' : '기본 설정'}</span>
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`${locLabel} 위로 이동`}
                      title="위로 이동"
                      disabled={idx === 0}
                      onClick={() => moveLocation(idx, idx - 1)}
                      className="inline-flex min-h-8 items-center justify-center rounded-lg bg-surface2 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`${locLabel} 아래로 이동`}
                      title="아래로 이동"
                      disabled={idx === stage.locations.length - 1}
                      onClick={() => moveLocation(idx, idx + 1)}
                      className="inline-flex min-h-8 items-center justify-center rounded-lg bg-surface2 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-500/20 disabled:opacity-40"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => removeLocation(loc.id)}
                      className="inline-flex min-h-8 items-center justify-center rounded-lg bg-surface2 px-2.5 py-1.5 text-xs text-red-400 hover:bg-red-500/15"
                    >
                      삭제
                    </button>
                  </div>
                </div>

                {collapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleLocationCollapsed(loc.id)}
                    className="flex w-full items-center gap-3 rounded-lg bg-surface2/50 px-3 py-2 text-left transition-colors hover:bg-surface2"
                  >
                    {thumbUrl ? (
                      <div className="h-9 w-16 shrink-0 overflow-hidden rounded border border-white/10 bg-surface">
                        <CachedImage
                          src={thumbUrl}
                          alt={locLabel}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="flex h-9 w-16 shrink-0 items-center justify-center rounded border border-dashed border-white/10 bg-surface text-[10px] text-slate-500">
                        미등록
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs text-slate-300">
                        {loc.description.trim() || '설명 없음 · 눌러서 펼치기'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {loc.single_period ? '단일 시간대' : '낮 · 밤'} · 이미지 {imageSlotCount}/{totalSlots}
                      </p>
                    </div>
                  </button>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">장소 이름 *</label>
                        <input
                          value={loc.name}
                          onChange={e => patchLocation(loc.id, { name: e.target.value })}
                          placeholder="예: 연구 기지"
                          className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-slate-400">설명 (선택 · AI 참고용)</label>
                        <input
                          value={loc.description}
                          onChange={e => patchLocation(loc.id, { description: e.target.value })}
                          placeholder="예: 지휘 본부 복도 및 브리핑실"
                          className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg bg-surface2/50 px-3 py-2">
                      <div>
                        <span className="text-xs font-medium text-slate-200">단일 시간대 사용 (낮·밤 구분 없음)</span>
                        <p className="text-[11px] text-slate-400">켜면 낮·밤 구분 없이 하나의 배경 이미지만 사용해요.</p>
                      </div>
                      <Toggle
                        checked={loc.single_period === true}
                        onChange={single_period => patchLocation(loc.id, { single_period })}
                        aria-label={`${locLabel} 단일 시간대 사용`}
                      />
                    </div>

                    {loc.single_period ? (
                      /* 단일 시간대 배경 (가로형 / 세로형) */
                      <div className="space-y-2 rounded-xl border border-surface2 p-3">
                        <span className="text-xs font-medium text-slate-200">배경 이미지 (단일 시간대)</span>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="space-y-2">
                            <label className="block text-[11px] text-slate-400">가로형 이미지 (PC · 가로 화면)</label>
                            <input
                              value={loc.day_image_url}
                              onChange={e => patchLocation(loc.id, { day_image_url: e.target.value })}
                              placeholder="https://example.com/bg_wide.jpg"
                              className="w-full rounded-lg bg-surface2 px-3 py-2 text-xs text-white outline-none"
                            />
                            {showLocationPreviews && (
                              <ImagePreviewBox url={loc.day_image_url} alt={`${loc.name || '장소'} 가로형`} emptyLabel="가로형 미리보기" />
                            )}
                          </div>
                          <div className="space-y-2">
                            <label className="block text-[11px] text-slate-400">세로형 이미지 (모바일 · 세로 화면)</label>
                            <input
                              value={loc.day_portrait_url}
                              onChange={e => patchLocation(loc.id, { day_portrait_url: e.target.value })}
                              placeholder="https://example.com/bg_tall.jpg"
                              className="w-full rounded-lg bg-surface2 px-3 py-2 text-xs text-white outline-none"
                            />
                            {showLocationPreviews && (
                              <ImagePreviewBox url={loc.day_portrait_url} alt={`${loc.name || '장소'} 세로형`} aspectClass="aspect-[9/14] max-w-[140px]" emptyLabel="세로형 미리보기" />
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* 낮 배경 (가로형 / 세로형) */}
                        <div className="space-y-2 rounded-xl border border-surface2 p-3">
                          <span className="text-xs font-medium text-amber-200/90">☀ 낮 배경</span>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-2">
                              <label className="block text-[11px] text-slate-400">가로형 이미지 (PC · 가로 화면)</label>
                              <input
                                value={loc.day_image_url}
                                onChange={e => patchLocation(loc.id, { day_image_url: e.target.value })}
                                placeholder="https://example.com/base_day_wide.jpg"
                                className="w-full rounded-lg bg-surface2 px-3 py-2 text-xs text-white outline-none"
                              />
                              {showLocationPreviews && (
                                <ImagePreviewBox url={loc.day_image_url} alt={`${loc.name || '장소'} 낮 가로형`} emptyLabel="낮 가로형 미리보기" />
                              )}
                            </div>
                            <div className="space-y-2">
                              <label className="block text-[11px] text-slate-400">세로형 이미지 (모바일 · 세로 화면)</label>
                              <input
                                value={loc.day_portrait_url}
                                onChange={e => patchLocation(loc.id, { day_portrait_url: e.target.value })}
                                placeholder="https://example.com/base_day_tall.jpg"
                                className="w-full rounded-lg bg-surface2 px-3 py-2 text-xs text-white outline-none"
                              />
                              {showLocationPreviews && (
                                <ImagePreviewBox url={loc.day_portrait_url} alt={`${loc.name || '장소'} 낮 세로형`} aspectClass="aspect-[9/14] max-w-[140px]" emptyLabel="낮 세로형 미리보기" />
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 밤 배경 (가로형 / 세로형) */}
                        <div className="space-y-2 rounded-xl border border-surface2 p-3">
                          <span className="text-xs font-medium text-sky-200/90">🌙 밤 배경</span>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-2">
                              <label className="block text-[11px] text-slate-400">가로형 이미지 (PC · 가로 화면)</label>
                              <input
                                value={loc.night_image_url}
                                onChange={e => patchLocation(loc.id, { night_image_url: e.target.value })}
                                placeholder="https://example.com/base_night_wide.jpg"
                                className="w-full rounded-lg bg-surface2 px-3 py-2 text-xs text-white outline-none"
                              />
                              {showLocationPreviews && (
                                <ImagePreviewBox url={loc.night_image_url} alt={`${loc.name || '장소'} 밤 가로형`} emptyLabel="밤 가로형 미리보기" />
                              )}
                            </div>
                            <div className="space-y-2">
                              <label className="block text-[11px] text-slate-400">세로형 이미지 (모바일 · 세로 화면)</label>
                              <input
                                value={loc.night_portrait_url}
                                onChange={e => patchLocation(loc.id, { night_portrait_url: e.target.value })}
                                placeholder="https://example.com/base_night_tall.jpg"
                                className="w-full rounded-lg bg-surface2 px-3 py-2 text-xs text-white outline-none"
                              />
                              {showLocationPreviews && (
                                <ImagePreviewBox url={loc.night_portrait_url} alt={`${loc.name || '장소'} 밤 세로형`} aspectClass="aspect-[9/14] max-w-[140px]" emptyLabel="밤 세로형 미리보기" />
                              )}
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* 4. 특수 컷신 탭 */}
      {subTab === 'cutscenes' && (
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-slate-300">이벤트, H씬, 사망 등 특수한 풀스크린 컷신(CG)을 등록해요.</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                AI가 <code className="rounded bg-surface2 px-1 py-0.5">{'{{cg::컷신이름}}'}</code>을 출력하면 스탠딩 대신 화면 전체에 표시됩니다.
              </p>
            </div>
            <button
              type="button"
              onClick={addCutscene}
              className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white"
            >
              + 컷신 추가
            </button>
          </div>

          {stage.cutscenes.length === 0 && (
            <div className="rounded-xl border border-dashed border-surface2 p-6 text-center text-xs text-slate-500">
              등록된 특수 컷신이 없습니다.<br />결정적인 장면이나 이벤트 CG 링크를 등록해 보세요.
            </div>
          )}

          {stage.cutscenes.map((cg, idx) => (
            <section key={cg.id} className="flex flex-col gap-3 rounded-xl bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{cg.name.trim() || `컷신 ${idx + 1}`}</span>
                <button type="button" onClick={() => removeCutscene(cg.id)} className="text-xs text-red-400 hover:underline">
                  삭제
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">컷신 이름 *</label>
                  <input
                    value={cg.name}
                    onChange={e => patchCutscene(cg.id, { name: e.target.value })}
                    placeholder="예: 고별의_비"
                    className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">분류</label>
                  <ChoiceDropdown
                    start
                    label={`컷신 ${idx + 1} 분류`}
                    available={STAGE_CUTSCENE_CATEGORIES}
                    value={cg.category}
                    onChange={category => patchCutscene(cg.id, { category })}
                    triggerClass="rounded-lg bg-surface2 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">사용 시점 설명 (선택 · AI 참고용)</label>
                <input
                  value={cg.description}
                  onChange={e => patchCutscene(cg.id, { description: e.target.value })}
                  placeholder="예: 비 오는 밤 옥상에서 마지막 작별을 고할 때"
                  className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs text-slate-400">풀스크린 이미지 (외부 URL)</label>
                <input
                  value={cg.image_url}
                  onChange={e => patchCutscene(cg.id, { image_url: e.target.value })}
                  placeholder="https://example.com/cg_event.jpg"
                  className="w-full rounded-lg bg-surface2 px-3 py-2 text-xs text-white outline-none"
                />
                <ImagePreviewBox url={cg.image_url} alt={cg.name || '특수 컷신'} emptyLabel="풀스크린 컷신 미리보기" />
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
