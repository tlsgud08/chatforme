import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUp, Bug, ChevronDown, ChevronUp, EyeOff, FastForward, FileText, Play, RotateCcw, ScrollText, Square, Activity, MessageSquareText, ChevronLeft, CornerDownRight, X } from 'lucide-react';
import type { Command, Message } from '@/types/db';
import type { GenerationProgress } from '@/lib/generationProgress';
import { stageOrientation, getDefaultLocation, isValidStageImageUrl, normalizeStageConfig, resolveCharacterImageUrl, resolveLocationBackground, resolveStageColorCss, shouldAutoFlipForPosition, stageStandingFadeMaskStyle, stageStandingLayerZIndex, stageStandingRenderScale, STAGE_AFFINITY_ICONS, STAGE_FALLBACK_ASSETS, type PersonaStageImageConfig, type StageCutMode, type StageWorkConfig } from '@/lib/stageConfig';
import { DEFAULT_STAGE_LAYOUT_SETTINGS, fetchStageLayoutSettings, stageLayoutCssVars, stageLayoutSettingsQueryKey, stageLayoutSettingsStaleTime } from '@/lib/stageLayoutSettings';
import { buildStagePreviewSlot, toggleStagePreviewSide, type StagePreviewSides, buildLocationBackground, buildPersonaStageSlot, parseStageConversation, type StageBeat, type StageSceneState, type StageSlotCharacter, type StageSlotPosition } from '@/lib/stageScript';
import { STAGE_EMOTES, STAGE_INSTANT_EFFECTS, STAGE_PARTICLE_EFFECTS, STAGE_PERSISTENT_EFFECTS, type StageEmote, type StageInstantEffect, type StageParticleEffect, type StagePersistentEffect } from '@/lib/stageTags';
import { sliceMarkdownForTypewriter, STAGE_TYPEWRITER_CHAR_MS } from '@/lib/stageTypewriter';
import CachedImage from '../CachedImage';
import { useStageBackgroundPrefix } from '@/hooks/useStageBackgroundPrefix';
import MessageContent from '../MessageContent';
import StatusCodeBlock from '../StatusCodeBlock';
import InterfaceIcon from '../InterfaceIcon';
import GenerationStatus from '../GenerationStatus';
import StageEmoteBadge from './StageEmoteBadge';
import StageParticles from './StageParticles';
import './StageView.css';

interface Props {
  title: string;
  sessionId?: string | null;
  personaName?: string | null;
  personaStageImage?: PersonaStageImageConfig | null;
  stageConfig: StageWorkConfig | null | undefined;
  cutMode: StageCutMode;
  breathingEnabled: boolean;
  messages: Message[];
  hasOlderMessages?: boolean;
  loadingOlderMessages?: boolean;
  jumpingToStart?: boolean;
  jumpLoadedPages?: number;
  onLoadOlderMessages?: () => void;
  onJumpToStart?: () => void;
  onAbortJumpToStart?: () => void;
  assistantTurnNumbers?: Map<string, number>;
  totalTurnCount?: number;
  sending: boolean;
  streamingContent: string;
  liveMessageId: string | null;
  generationProgress?: GenerationProgress;
  contextReady: boolean;
  disabledSend: boolean;
  input: string;
  onInputChange: (value: string) => void;
  selectedCommand: Command | null;
  onClearCommand: () => void;
  onOpenCommandMenu: () => void;
  onSend: () => void;
  onInterruptSend: (messageId: string, rawEndOffset: number) => Promise<void>;
  onStop: () => void;
  onReroll: () => void;
  onDeleteMessage?: (messageId: string) => void;
  deletingMessageId?: string | null;
  onBack: () => void;
  onTitleClick: () => void;
  onOpenMenu: () => void;
  onExitStage: () => void;
  onChangeCutMode: (mode: StageCutMode) => void;
  showImages?: boolean;
  debugMode?: boolean;
  disableMutedEmphasis?: boolean;
  emotesEnabled?: boolean;
  typewriterEnabled?: boolean;
  pcPriorityVisible?: boolean;
}

interface StageDebugOverride {
  instant: { name: StageInstantEffect; seq: number } | null;
  filters: StagePersistentEffect[];
  charMotion: { motion: 'hop' | 'shiver' | 'nod'; seq: number } | null;
  charEmote: { emote: StageEmote; seq: number } | null;
  charCloseup: boolean;
  charSilhouette: boolean;
  charFlip: boolean;
  commTest: boolean;
  previewSides: StagePreviewSides;
  cutsceneId: string | null;
  locationOverride: { locationId: string; period: 'day' | 'night' } | null;
}

interface ActiveStageEntry {
  position: StageSlotPosition;
  align: 'left' | 'center' | 'right';
  isSolo: boolean;
  side: 'left' | 'right';
  slot: StageSlotCharacter;
}

interface ExitingStageEntry extends ActiveStageEntry {
  exitKey: string;
}

const EMPTY_DEBUG_OVERRIDE: StageDebugOverride = {
  instant: null,
  filters: [],
  charMotion: null,
  charEmote: null,
  charCloseup: false,
  charSilhouette: false,
  charFlip: false,
  commTest: false,
  previewSides: { left: null, right: null },
  cutsceneId: null,
  locationOverride: null,
};

const INSTANT_LABELS: Record<StageInstantEffect, string> = {
  shake: '흔들림 (shake)',
  flash: '섬광 (flash)',
  fade: '암전 깜빡임 (fade)',
  fadein: '페이드 인 (밝아짐)',
};

const SCREEN_FILTER_EFFECTS: readonly StagePersistentEffect[] = STAGE_PERSISTENT_EFFECTS.filter(
  eff => !(STAGE_PARTICLE_EFFECTS as readonly string[]).includes(eff),
);

const FILTER_LABELS: Record<StagePersistentEffect, string> = {
  fadeout: '페이드 아웃 (암전)',
  dim: '어둡게',
  danger: '위험',
  glitch: '글리치',
  mono: '흑백',
  sepia: '세피아',
  blur: '흐림',
  closeup: '확대',
  rain: '비 (rain)',
  snow: '눈 (snow)',
  petals: '꽃잎 (petals)',
  fog: '안개 (fog)',
  embers: '불티 (embers)',
  sparkle: '빛 입자 (sparkle)',
};

const EMOTE_BUTTON_LABELS: Record<StageEmote, string> = {
  bang: '! 놀람',
  question: '? 의문',
  heart: '♥ 설렘',
  sweat: '💧 당황',
  anger: '💢 화남',
  dots: '… 침묵',
};

const SLOT_BREATHE_DELAYS: Record<StageSlotPosition, string> = {
  left: '-1.3s',
  center: '0s',
  right: '-2.5s',
};

function CrossfadeStandingImg({
  src,
  alt,
  className,
  style,
  dimmed = false,
  silhouette = false,
  breathing = false,
  breatheDelay = '0s',
}: {
  src: string;
  alt: string;
  className: string;
  style: CSSProperties;
  dimmed?: boolean;
  silhouette?: boolean;
  breathing?: boolean;
  breatheDelay?: string;
}) {
  const prevSrcRef = useRef(src);
  const [ghostSrc, setGhostSrc] = useState<string | null>(null);

  useEffect(() => {
    if (src === prevSrcRef.current) return;
    const oldSrc = prevSrcRef.current;
    prevSrcRef.current = src;
    setGhostSrc(oldSrc);
    const timer = window.setTimeout(() => setGhostSrc(null), 200);
    return () => window.clearTimeout(timer);
  }, [src]);

  return (
    <div
      className={`stage-img-stack ${breathing ? 'is-breathing' : ''} ${dimmed ? 'is-dimmed' : ''} ${silhouette ? 'is-silhouette' : ''}`}
      style={{ '--slot-breathe-delay': breatheDelay } as CSSProperties}
    >
      {ghostSrc && (
        <CachedImage
          src={ghostSrc}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={`${className} stage-crossfade-out`}
          style={style}
        />
      )}
      <CachedImage
        key={src}
        src={src}
        alt={alt}
        draggable={false}
        className={`${className} ${ghostSrc ? 'stage-crossfade-in' : ''}`}
        style={style}
      />
    </div>
  );
}

function CrossfadeCardImg({ src, alt }: { src: string; alt: string }) {
  const prevSrcRef = useRef(src);
  const [ghostSrc, setGhostSrc] = useState<string | null>(null);

  useEffect(() => {
    if (src === prevSrcRef.current) return;
    const oldSrc = prevSrcRef.current;
    prevSrcRef.current = src;
    setGhostSrc(oldSrc);
    const timer = window.setTimeout(() => setGhostSrc(null), 200);
    return () => window.clearTimeout(timer);
  }, [src]);

  return (
    <>
      {ghostSrc && (
        <CachedImage
          src={ghostSrc}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="stage-card-crossfade-out"
        />
      )}
      <CachedImage
        key={src}
        src={src}
        alt={alt}
        draggable={false}
        className={`stage-card-img ${ghostSrc ? 'stage-crossfade-in' : ''}`}
      />
    </>
  );
}

function renderStandingEntry(
  entry: ActiveStageEntry,
  activeSpeakerId: string | null,
  breathingEnabled: boolean,
  emotesEnabled: boolean,
  orientation: 'landscape' | 'portrait',
  isSoloStanding: boolean,
  beatId: string,
  emoteKey: string,
  exitingKey?: string,
) {
  const { position, side, slot } = entry;
  if (slot.displayStyle === 'card' || !isValidStageImageUrl(slot.imageUrl)) return null;
  const isExiting = !!exitingKey;
  const hasActiveSpeaker = !!activeSpeakerId;
  const isSpeaking = !isExiting && hasActiveSpeaker && slot.characterId === activeSpeakerId;
  const isDimmed = !isExiting && hasActiveSpeaker && !isSpeaking && !slot.silhouette;
  const motionClass = !isExiting && slot.motion && ['hop', 'shiver', 'nod'].includes(slot.motion) ? `motion-${slot.motion}` : '';
  const flipValue = slot.flip ? -1 : 1;
  const presenceClass = isExiting ? `exit-${side}` : `enter-${side}`;
  const emoteAnchor: 'left' | 'right' = position === 'right' ? 'left' : 'right';
  const usePortraitTransform = orientation === 'portrait' && slot.syncOrientation === false;
  const effectiveScale = usePortraitTransform ? slot.portraitScale : slot.scale;
  const effectiveOffsetY = usePortraitTransform ? slot.portraitOffsetY : slot.offsetY;
  const effectiveEdge = usePortraitTransform ? slot.portraitEdgeOffset : slot.edgeOffset;
  const effectiveOffsetX = position === 'left' ? -effectiveEdge : position === 'right' ? effectiveEdge : 0;
  const isBreathing = !isExiting && breathingEnabled && !slot.closeup;
  const imgClassName = [
    'stage-slot-img',
    slot.closeup ? 'is-closeup' : '',
    slot.silhouette ? 'is-silhouette' : '',
  ].filter(Boolean).join(' ');
  const imgStyle = {
    ...stageStandingFadeMaskStyle({ bottom_fade: slot.bottomFade, left_fade: slot.leftFade, right_fade: slot.rightFade }),
    '--slot-scale': stageStandingRenderScale(effectiveScale),
    '--slot-offset-x': `${effectiveOffsetX}%`,
    '--slot-offset-y': `${effectiveOffsetY}%`,
    '--slot-flip': flipValue,
  } as CSSProperties;

  return (
    <div
      key={exitingKey ?? slot.characterId}
      aria-hidden={isExiting || undefined}
      className={`stage-slot pos-${position} ${isSoloStanding ? 'is-solo' : ''} ${isSpeaking ? 'is-speaking' : ''} ${isExiting ? 'is-exiting' : ''}`}
      style={{ zIndex: stageStandingLayerZIndex(slot.layerPriority, { center: position === 'center', speaking: isSpeaking, exiting: isExiting }) }}
    >
      <div className={`stage-slot-presence ${presenceClass}`}>
        <div
          key={`${slot.characterId}:${!isExiting && slot.motion ? beatId : 'still'}`}
          className={`stage-slot-motion ${motionClass}`}
        >
          <CrossfadeStandingImg
            src={slot.imageUrl}
            alt={isExiting ? '' : slot.name}
            className={imgClassName}
            style={imgStyle}
            dimmed={isDimmed}
            silhouette={slot.silhouette}
            breathing={isBreathing}
            breatheDelay={SLOT_BREATHE_DELAYS[position]}
          />
          {emotesEnabled && !isExiting && slot.emote && (
            <StageEmoteBadge
              key={`${slot.characterId}:${slot.emote}:${emoteKey}`}
              emote={slot.emote}
              anchor={emoteAnchor}
              offsetX={slot.emoteOffsetX}
              offsetY={slot.emoteOffsetY}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function renderCardEntry(
  entry: ActiveStageEntry,
  activeSpeakerId: string | null,
  emotesEnabled: boolean,
  hasBothCards: boolean,
  beatId: string,
  emoteKey: string,
  exitingKey?: string,
) {
  const { align, isSolo, side, slot } = entry;
  if (slot.displayStyle !== 'card' || !isValidStageImageUrl(slot.imageUrl)) return null;
  const isExiting = !!exitingKey;
  const hasActiveSpeaker = !!activeSpeakerId;
  const isSpeaking = !isExiting && hasActiveSpeaker && slot.characterId === activeSpeakerId;
  const isDimmed = !isExiting && hasActiveSpeaker && !isSpeaking && !slot.silhouette;
  const motionClass = !isExiting && slot.motion && ['hop', 'shiver', 'nod'].includes(slot.motion) ? `motion-${slot.motion}` : '';
  const flipValue = slot.flip ? -1 : 1;
  const edgeClass = align === 'left' ? 'edge-right' : 'edge-left';
  const presenceClass = isExiting ? `exit-${side}` : `enter-${side}`;
  const emoteAnchor: 'left' | 'right' = align === 'right' ? 'left' : 'right';
  const isStaggered = align === 'right' && hasBothCards;

  return (
    <div
      key={exitingKey ?? `card:${slot.characterId}`}
      aria-hidden={isExiting || undefined}
      className={`stage-card-item align-${align} ${isSolo ? 'is-solo' : ''} ${isStaggered ? 'is-staggered' : ''} ${isSpeaking ? 'is-speaking' : ''} ${isExiting ? 'is-exiting' : ''}`}
    >
      <div className={`stage-card-presence ${presenceClass}`}>
        <div
          key={`${slot.characterId}:${!isExiting && slot.motion ? beatId : 'still'}`}
          className={`stage-card-motion ${motionClass}`}
        >
          <div
            className={`stage-card-frame ${edgeClass} ${isDimmed ? 'is-dimmed' : ''}`}
            style={{ '--slot-flip': flipValue } as CSSProperties}
          >
            <CrossfadeCardImg src={slot.imageUrl} alt={isExiting ? '' : slot.name} />
          </div>
          {emotesEnabled && !isExiting && slot.emote && (
            <StageEmoteBadge
              key={`${slot.characterId}:${slot.emote}:${emoteKey}`}
              emote={slot.emote}
              anchor={emoteAnchor}
              offsetX={slot.emoteOffsetX}
              offsetY={slot.emoteOffsetY}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default function StageView({
  title,
  sessionId,
  personaName,
  personaStageImage,
  stageConfig,
  cutMode,
  breathingEnabled,
  messages,
  hasOlderMessages = false,
  loadingOlderMessages = false,
  jumpingToStart = false,
  jumpLoadedPages = 0,
  onLoadOlderMessages,
  onJumpToStart,
  onAbortJumpToStart,
  assistantTurnNumbers,
  totalTurnCount = 0,
  sending,
  streamingContent,
  liveMessageId,
  generationProgress,
  contextReady,
  disabledSend,
  input,
  onInputChange,
  selectedCommand,
  onClearCommand,
  onOpenCommandMenu,
  onSend,
  onInterruptSend,
  onStop,
  onReroll,
  onDeleteMessage,
  deletingMessageId,
  onBack,
  onTitleClick,
  onOpenMenu,
  onExitStage,
  onChangeCutMode,
  showImages = true,
  debugMode = false,
  disableMutedEmphasis = false,
  emotesEnabled = true,
  typewriterEnabled = true,
  pcPriorityVisible = false,
}: Props) {
  const config = useMemo(() => normalizeStageConfig(stageConfig), [stageConfig]);

  const effectiveMessages = useMemo(() => {
    const list = messages.filter(m => !m.is_hidden && m.is_active_variant !== false);
    if (sending && streamingContent) {
      const streamId = liveMessageId ?? '__stage_streaming__';
      const filtered = list.filter(m => m.id !== streamId);
      return [
        ...filtered,
        {
          id: streamId,
          role: 'assistant' as const,
          content: streamingContent,
          generation_status: 'streaming' as const,
          is_hidden: false,
          is_active_variant: true,
        },
      ];
    }
    return list;
  }, [messages, sending, streamingContent, liveMessageId]);

  const initialBackground = useStageBackgroundPrefix(sessionId, messages, hasOlderMessages, config);

  const parsed = useMemo(
    () => parseStageConversation(effectiveMessages, config, cutMode, {
      name: personaName,
      stageImage: personaStageImage ?? null,
    }, initialBackground !== undefined ? { initialBackground } : undefined),
    [effectiveMessages, config, cutMode, personaName, personaStageImage, initialBackground],
  );

  const beats = parsed.allBeats;
  const totalBeats = beats.length;

  // Start on the opening beat of the latest assistant message (or latest beat if empty).
  const initialIndex = useMemo(() => {
    if (totalBeats === 0) return 0;
    const lastAssistant = [...parsed.messages].reverse().find(m => m.beats.length > 0 && m.beats[0].kind !== 'user');
    if (!lastAssistant) return totalBeats - 1;
    const firstId = lastAssistant.beats[0].id;
    const idx = beats.findIndex(b => b.id === firstId);
    return idx >= 0 ? idx : totalBeats - 1;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [beatIndex, setBeatIndex] = useState<number>(initialIndex);
  const [hideUi, setHideUi] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [debugOverride, setDebugOverride] = useState<StageDebugOverride>(EMPTY_DEBUG_OVERRIDE);
  const [logOpen, setLogOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [interruptBusy, setInterruptBusy] = useState(false);
  const [exitingEntries, setExitingEntries] = useState<ExitingStageEntry[]>([]);
  const { data: layoutSettings = DEFAULT_STAGE_LAYOUT_SETTINGS } = useQuery({
    queryKey: stageLayoutSettingsQueryKey,
    queryFn: fetchStageLayoutSettings,
    staleTime: stageLayoutSettingsStaleTime,
  });

  const { landscapePercent } = layoutSettings;
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>(() =>
    typeof window !== 'undefined' ? stageOrientation(window.innerWidth, window.innerHeight, landscapePercent) : 'portrait',
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const logScrollRef = useRef<HTMLDivElement>(null);
  const logScrollMetricsRef = useRef<{ firstMsgId: string | null; scrollHeight: number }>({ firstMsgId: null, scrollHeight: 0 });
  const logJumpToTopPendingRef = useRef(false);
  const prevLastMsgIdRef = useRef<string | null>(parsed.messages[parsed.messages.length - 1]?.messageId ?? null);
  const activeBeatIdRef = useRef<string | null>(beats[initialIndex]?.id ?? null);
  const prevActiveEntriesRef = useRef<ActiveStageEntry[]>([]);
  const exitTimersRef = useRef<number[]>([]);

  // Close & clear debug menu when debugMode is turned off.
  useEffect(() => {
    if (!debugMode) {
      setDebugOpen(false);
      setDebugOverride(EMPTY_DEBUG_OVERRIDE);
    }
  }, [debugMode]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) {
        setOrientation(stageOrientation(width, height, landscapePercent));
      }
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [landscapePercent]);

  // Preserve current beat when older messages are prepended, and clamp safely on deletes/rerolls.
  useEffect(() => {
    if (totalBeats === 0) {
      setBeatIndex(0);
      activeBeatIdRef.current = null;
      return;
    }
    const targetId = activeBeatIdRef.current;
    if (targetId) {
      const preservedIdx = beats.findIndex(b => b.id === targetId);
      if (preservedIdx >= 0) {
        setBeatIndex(prev => (prev === preservedIdx ? prev : preservedIdx));
        return;
      }
    }
    setBeatIndex(prev => Math.max(0, Math.min(prev, totalBeats - 1)));
  }, [beats, totalBeats]);

  // When a new assistant message starts arriving, jump smoothly to its first beat.
  useEffect(() => {
    const lastParsed = parsed.messages[parsed.messages.length - 1];
    const lastId = lastParsed?.messageId ?? null;
    if (lastId && lastId !== prevLastMsgIdRef.current) {
      prevLastMsgIdRef.current = lastId;
      if (lastParsed.beats.length > 0 && lastParsed.beats[0].kind !== 'user') {
        const idx = beats.findIndex(b => b.id === lastParsed.beats[0].id);
        if (idx >= 0) {
          activeBeatIdRef.current = lastParsed.beats[0].id;
          setBeatIndex(idx);
        }
      }
    }
  }, [parsed.messages, beats]);

  const currentBeat: StageBeat | null = totalBeats > 0 ? beats[Math.min(beatIndex, totalBeats - 1)] : null;
  useEffect(() => {
    if (currentBeat?.id) {
      activeBeatIdRef.current = currentBeat.id;
    }
  }, [currentBeat?.id]);

  // Scroll LOG to current turn (or bottom) on open, preserve scroll offset when older messages prepend, and handle jump-to-top.
  useLayoutEffect(() => {
    if (!logOpen) {
      logScrollMetricsRef.current = { firstMsgId: null, scrollHeight: 0 };
      logJumpToTopPendingRef.current = false;
      return;
    }
    const el = logScrollRef.current;
    if (!el) return;
    const firstMsgId = messages[0]?.id ?? null;
    const prev = logScrollMetricsRef.current;

    if (prev.firstMsgId === null) {
      // Freshly opened LOG: jump to current turn item or bottom.
      const currentEl = currentBeat?.messageId
        ? el.querySelector<HTMLElement>(`[data-stage-log-msg="${currentBeat.messageId}"]`)
        : null;
      if (currentEl) {
        currentEl.scrollIntoView({ block: 'center' });
      } else {
        el.scrollTop = el.scrollHeight;
      }
    } else if (logJumpToTopPendingRef.current && !jumpingToStart && !hasOlderMessages) {
      logJumpToTopPendingRef.current = false;
      el.scrollTop = 0;
    } else if (firstMsgId && firstMsgId !== prev.firstMsgId) {
      // Older messages prepended at top: preserve reader's viewport position.
      const delta = el.scrollHeight - prev.scrollHeight;
      if (delta > 0) {
        el.scrollTop += delta;
      }
    }

    logScrollMetricsRef.current = { firstMsgId, scrollHeight: el.scrollHeight };
  }, [logOpen, messages, jumpingToStart, hasOlderMessages, currentBeat?.messageId]);

  const baseState = currentBeat?.state ?? parsed.latestState;

  const fallbackPersonaSlot = useMemo(
    () => buildPersonaStageSlot({ name: personaName, stageImage: personaStageImage ?? null }),
    [personaName, personaStageImage],
  );

  const { previewSides } = debugOverride;
  const [previewLeft, previewRight] = useMemo(() => {
    const resolve = (id: string | null) => {
      if (!debugMode || !id) return null;
      if (id === '__persona__') return fallbackPersonaSlot;
      const character = config.characters.find(c => c.id === id);
      return character ? buildStagePreviewSlot(character) : null;
    };
    return [resolve(previewSides.left), resolve(previewSides.right)];
  }, [debugMode, previewSides, fallbackPersonaSlot, config.characters]);
  const preview = !!(previewLeft || previewRight);

  const currentState: StageSceneState = useMemo(() => {
    if (!debugMode) return baseState;
    const hasSlotMod = !!debugOverride.charMotion || !!debugOverride.charEmote || debugOverride.charCloseup || debugOverride.charSilhouette || debugOverride.charFlip;
    const applySlotMod = (slot: StageSlotCharacter | null): StageSlotCharacter | null => {
      if (!slot || !hasSlotMod) return slot;
      return {
        ...slot,
        motion: debugOverride.charMotion ? debugOverride.charMotion.motion : slot.motion,
        emote: debugOverride.charEmote ? debugOverride.charEmote.emote : slot.emote,
        closeup: debugOverride.charCloseup ? true : slot.closeup,
        silhouette: debugOverride.charSilhouette ? true : slot.silhouette,
        manualFlip: debugOverride.charFlip ? !slot.manualFlip : slot.manualFlip,
        flip: debugOverride.charFlip ? !slot.flip : slot.flip,
      };
    };

    const rawFilters = [...new Set([...baseState.filters, ...debugOverride.filters])];
    const filters = debugOverride.instant?.name === 'fadein'
      ? rawFilters.filter(f => f !== 'fadeout')
      : rawFilters;
    const instantEffects = debugOverride.instant
      ? [...new Set([...baseState.instantEffects, debugOverride.instant.name])]
      : baseState.instantEffects;

    let background = baseState.background;
    if (debugOverride.locationOverride) {
      const loc = config.locations.find(l => l.id === debugOverride.locationOverride?.locationId);
      if (loc) {
        background = buildLocationBackground(loc, debugOverride.locationOverride.period);
      }
    }

    let cutscene = preview ? null : baseState.cutscene;
    if (debugOverride.cutsceneId) {
      const cg = config.cutscenes.find(c => c.id === debugOverride.cutsceneId);
      if (cg && cg.image_url.trim()) {
        cutscene = { name: cg.name.trim() || '컷신', category: cg.category, imageUrl: cg.image_url.trim() };
      }
    }

    let comm = baseState.comm;
    if (debugOverride.commTest && !comm) {
      const firstChar = config.characters.find(c => resolveCharacterImageUrl(c, ''));
      const activeSlot = baseState.slots.center ?? baseState.slots.left ?? baseState.slots.right;
      comm = {
        characterId: firstChar?.id ?? activeSlot?.characterId ?? '__debug_comm__',
        name: firstChar?.name.trim() || activeSlot?.name || '통신 테스트',
        emotion: '기본',
        imageUrl: (firstChar ? resolveCharacterImageUrl(firstChar, '') : '') || activeSlot?.imageUrl || STAGE_FALLBACK_ASSETS.char2,
        color: firstChar?.color ?? activeSlot?.color ?? '#eab308',
      };
    }

    return {
      ...baseState,
      background,
      cutscene,
      comm,
      filters,
      instantEffects,
      activeSpeakerId: preview ? null : baseState.activeSpeakerId,
      slots: preview ? {
        left: applySlotMod(previewLeft),
        center: null,
        right: applySlotMod(previewRight),
      } : {
        left: applySlotMod(baseState.slots.left),
        center: applySlotMod(baseState.slots.center),
        right: applySlotMod(baseState.slots.right),
      },
      cards: preview ? { left: null, right: null } : {
        left: applySlotMod(baseState.cards?.left ?? null),
        right: applySlotMod(baseState.cards?.right ?? null),
      },
    };
  }, [baseState, config.characters, config.cutscenes, config.locations, debugMode, debugOverride, preview, previewLeft, previewRight]);

  const isLastBeat = totalBeats === 0 || beatIndex >= totalBeats - 1;

  // Identify current turn beats for progress indicator & natural mid-turn interruption.
  const currentTurnMeta = useMemo(() => {
    if (!currentBeat) return { indexInTurn: 0, totalInTurn: 0, remainingInTurn: 0, canInterrupt: false };
    const turnBeats = beats.filter(b => b.messageId === currentBeat.messageId);
    const indexInTurn = turnBeats.findIndex(b => b.id === currentBeat.id);
    const remainingInTurn = Math.max(0, turnBeats.length - 1 - indexInTurn);
    const latestAssistantMsg = [...messages].reverse().find(
      m => m.role === 'assistant' && !m.is_hidden && m.is_active_variant !== false,
    );
    const canInterrupt =
      !sending &&
      contextReady &&
      !disabledSend &&
      !!latestAssistantMsg &&
      currentBeat.messageId === latestAssistantMsg.id &&
      remainingInTurn > 0;
    return { indexInTurn, totalInTurn: turnBeats.length, remainingInTurn, canInterrupt };
  }, [beats, currentBeat, messages, sending, contextReady, disabledSend]);

  // Typewriter text reveal (rendering-only toggle from the side menu).
  const prefersReducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const typewriterActive = typewriterEnabled && !prefersReducedMotion;
  const currentBeatId = currentBeat?.id ?? '';
  const currentBeatText = currentBeat?.text ?? '';
  const [revealedChars, setRevealedChars] = useState<number>(Number.POSITIVE_INFINITY);
  const prevBeatRef = useRef<{ id: string; index: number; initialized: boolean }>({ id: '', index: 0, initialized: false });
  const prevTypewriterRef = useRef<boolean>(typewriterActive);
  const skipNextTypeRef = useRef<boolean>(false);

  useEffect(() => {
    const toggledOn = typewriterActive && !prevTypewriterRef.current;
    prevTypewriterRef.current = typewriterActive;
    if (!typewriterActive) {
      skipNextTypeRef.current = false;
      setRevealedChars(Number.POSITIVE_INFINITY);
      prevBeatRef.current = { id: currentBeatId, index: beatIndex, initialized: true };
      return;
    }
    if (toggledOn) {
      skipNextTypeRef.current = false;
      prevBeatRef.current = { id: currentBeatId, index: beatIndex, initialized: true };
      setRevealedChars(0);
      return;
    }
    if (!prevBeatRef.current.initialized) {
      skipNextTypeRef.current = false;
      prevBeatRef.current = { id: currentBeatId, index: beatIndex, initialized: true };
      setRevealedChars(Number.POSITIVE_INFINITY);
      return;
    }
    if (currentBeatId !== prevBeatRef.current.id) {
      const movedBackward = beatIndex < prevBeatRef.current.index;
      const skipAnim = skipNextTypeRef.current;
      skipNextTypeRef.current = false;
      prevBeatRef.current = { id: currentBeatId, index: beatIndex, initialized: true };
      setRevealedChars(movedBackward || skipAnim ? Number.POSITIVE_INFINITY : 0);
    } else {
      prevBeatRef.current.index = beatIndex;
    }
  }, [typewriterActive, currentBeatId, beatIndex]);

  const displayedBeat = useMemo(
    () => (typewriterActive
      ? sliceMarkdownForTypewriter(currentBeatText, revealedChars)
      : { text: currentBeatText, totalChars: currentBeatText.length }),
    [typewriterActive, currentBeatText, revealedChars],
  );
  const isTyping = typewriterActive && revealedChars < displayedBeat.totalChars;

  useEffect(() => {
    if (!isTyping) return;
    let rafId = 0;
    const startTime = performance.now();
    const startChars = revealedChars;
    let lastChars = startChars;
    const target = displayedBeat.totalChars;

    const tick = (now: number) => {
      const next = Math.min(target, startChars + Math.floor((now - startTime) / STAGE_TYPEWRITER_CHAR_MS));
      if (next > lastChars) {
        lastChars = next;
        setRevealedChars(next);
      }
      if (lastChars < target) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isTyping, displayedBeat.totalChars, currentBeatId]);

  function finishTypingNow() {
    setRevealedChars(Number.POSITIVE_INFINITY);
  }

  // Keyboard navigation.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inEditable = target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable);
      if (event.key === 'Escape') {
        if (logOpen) { setLogOpen(false); return; }
        if (statusOpen) { setStatusOpen(false); return; }
        if (debugOpen) { setDebugOpen(false); return; }
        if (hideUi) { setHideUi(false); return; }
        return;
      }
      if (inEditable || logOpen || statusOpen) return;
      if (event.key === 'ArrowRight' || event.key === ' ' || event.key === 'Enter') {
        if (hideUi) { setHideUi(false); return; }
        if (isTyping) {
          event.preventDefault();
          finishTypingNow();
          return;
        }
        if (!isLastBeat) {
          event.preventDefault();
          setBeatIndex(prev => Math.min(prev + 1, totalBeats - 1));
        }
      } else if (event.key === 'ArrowLeft') {
        if (!hideUi && beatIndex > 0) {
          event.preventDefault();
          setBeatIndex(prev => Math.max(0, prev - 1));
        }
      } else if (event.key.toLowerCase() === 'h') {
        setHideUi(v => !v);
      } else if (event.key.toLowerCase() === 'l') {
        setLogOpen(v => !v);
      } else if (event.key.toLowerCase() === 's' && parsed.latestStatusBlock) {
        setStatusOpen(v => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [logOpen, statusOpen, debugOpen, hideUi, isTyping, isLastBeat, beatIndex, totalBeats, parsed.latestStatusBlock]);

  function handleStageAdvance(event: MouseEvent<HTMLDivElement>) {
    if (hideUi) {
      setHideUi(false);
      return;
    }
    const selection = window.getSelection?.()?.toString();
    if (selection && selection.trim().length > 0) return;
    const el = event.target as HTMLElement | null;
    if (el?.closest('button, a, input, textarea, [data-spoiler], .spoiler, .stage-composer-dock, .stage-topbar, .stage-blur-overlay, .stage-debug-panel')) {
      return;
    }
    // Left 28% of stage steps back to previous beat; right 72% advances forward.
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0) {
      const ratioX = (event.clientX - rect.left) / rect.width;
      if (ratioX < 0.28) {
        setBeatIndex(prev => Math.max(0, prev - 1));
        return;
      }
    }
    if (isTyping) {
      finishTypingNow();
      return;
    }
    if (!isLastBeat) {
      setBeatIndex(prev => Math.min(prev + 1, totalBeats - 1));
    }
  }

  function handleSkip() {
    skipNextTypeRef.current = true;
    finishTypingNow();
    if (totalBeats > 0) setBeatIndex(totalBeats - 1);
  }

  async function submitComposer() {
    if (disabledSend || interruptBusy) return;
    // If user sends a message while on an earlier beat of the latest assistant turn, truncate unread beats seamlessly.
    if (currentTurnMeta.canInterrupt && currentBeat && (input.trim() || selectedCommand)) {
      setInterruptBusy(true);
      try {
        await onInterruptSend(currentBeat.messageId, currentBeat.rawEndOffset);
      } finally {
        setInterruptBusy(false);
      }
      return;
    }
    onSend();
  }

  const portraitLayoutVars = useMemo(
    () => stageLayoutCssVars(layoutSettings),
    [layoutSettings],
  );

  const rootStyle: CSSProperties = config.ui.use_theme_colors
    ? portraitLayoutVars
    : ({
        ...portraitLayoutVars,
        '--stage-accent': config.ui.accent_color,
        '--stage-panel': config.ui.panel_bg_color,
        '--stage-text': config.ui.text_color,
      } as CSSProperties);

  // Scripted fades can persist in beat snapshots or replay on rewind.
  // Only manual previews may draw a fade independently of the background.
  const previewFadeout = debugMode && debugOverride.filters.includes('fadeout')
    && debugOverride.instant?.name !== 'fadein';
  const previewInstant = debugMode ? debugOverride.instant?.name : undefined;
  const hasFilter = (name: string) => currentState.filters.includes(name as never);
  const hasInstant = (name: string) => currentState.instantEffects.includes(name as never);

  const canvasClasses = [
    'stage-canvas',
    hasFilter('closeup') ? 'fx-closeup' : '',
    hasFilter('mono') ? 'fx-mono' : '',
    hasFilter('sepia') ? 'fx-sepia' : '',
    hasFilter('blur') ? 'fx-blur' : '',
    hasFilter('rain') ? 'fx-rain' : '',
    hasFilter('embers') ? 'fx-embers' : '',
    hasInstant('shake') ? 'fx-shake' : '',
  ].filter(Boolean).join(' ');

  const resolvedBg = useMemo(() => {
    const bg = currentState.background;
    const land = (bg?.landscapeImageUrl ?? bg?.imageUrl ?? '').trim();
    const port = (bg?.portraitImageUrl ?? '').trim();
    if (orientation === 'portrait') {
      if (port) return { url: port, matchedOrientation: true };
      if (land) return { url: land, matchedOrientation: false };
    } else {
      if (land) return { url: land, matchedOrientation: true };
      if (port) return { url: port, matchedOrientation: false };
    }
    const defaultLocation = getDefaultLocation(config.locations);
    if (defaultLocation) {
      const resolved = resolveLocationBackground(defaultLocation, currentState.background?.period ?? null, orientation);
      if (resolved.imageUrl) {
        return { url: resolved.imageUrl, matchedOrientation: resolved.matchedOrientation };
      }
    }
    return {
      url: orientation === 'portrait' ? STAGE_FALLBACK_ASSETS.bgPortrait : STAGE_FALLBACK_ASSETS.bgLandscape,
      matchedOrientation: true,
    };
  }, [currentState.background, config.locations, orientation]);

  const bgUrl = resolvedBg.url;
  // Derive blackout from the pending swap so returning to the visible
  // background cancels it immediately, even before the timer fires.
  const [displayedBg, setDisplayedBg] = useState(resolvedBg);
  const bgBlackout = bgUrl !== displayedBg.url;
  const matchedOrientation = resolvedBg.matchedOrientation;
  useLayoutEffect(() => {
    if (bgUrl === displayedBg.url) {
      if (matchedOrientation !== displayedBg.matchedOrientation) {
        setDisplayedBg({ url: bgUrl, matchedOrientation });
      }
      return;
    }
    const preload = new Image();
    preload.src = bgUrl;
    const timer = window.setTimeout(() => {
      setDisplayedBg({ url: bgUrl, matchedOrientation });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [bgUrl, matchedOrientation, displayedBg]);
  const cgUrl = currentState.cutscene?.imageUrl ?? '';
  const showCg = isValidStageImageUrl(cgUrl);
  const showComm = !!currentState.comm && isValidStageImageUrl(currentState.comm.imageUrl);
  const displayPersonaName = personaName?.trim() || '나';
  const affinitySymbol = STAGE_AFFINITY_ICONS.find(i => i.value === config.affinity_icon)?.symbol ?? '♥';
  const motionKey = `${currentBeat?.id ?? '0'}:${debugOverride.charMotion?.seq ?? 0}`;
  const emoteKey = `${currentBeat?.id ?? '0'}:${debugOverride.charEmote?.seq ?? 0}`;
  const instantKey = `${currentBeat?.id ?? '0'}:${debugOverride.instant?.seq ?? 0}`;

  const activeParticles = useMemo<StageParticleEffect[]>(
    () => currentState.filters.filter((f): f is StageParticleEffect => (STAGE_PARTICLE_EFFECTS as readonly string[]).includes(f)),
    [currentState.filters],
  );

  // Location change title banner (B-2): briefly display location name whenever the scene location changes.
  const locationKey = currentState.background?.locationName
    ? `${currentState.background.locationName}|${currentState.background.period ?? ''}`
    : '';
  const prevLocationKeyRef = useRef<string>('');
  const [locationBanner, setLocationBanner] = useState<{ title: string; period: 'day' | 'night' | null; seq: number } | null>(null);

  useEffect(() => {
    if (!locationKey || !currentState.background?.locationName) {
      prevLocationKeyRef.current = '';
      setLocationBanner(null);
      return;
    }
    if (locationKey === prevLocationKeyRef.current) return;
    prevLocationKeyRef.current = locationKey;
    setLocationBanner({
      title: currentState.background.locationName,
      period: currentState.background.period,
      seq: Date.now(),
    });
    const timer = window.setTimeout(() => setLocationBanner(null), 2600);
    return () => window.clearTimeout(timer);
  }, [locationKey, currentState.background?.locationName, currentState.background?.period]);

  const activeStageEntries = useMemo<ActiveStageEntry[]>(() => {
    const withPosFlip = (slot: StageSlotCharacter, pos: StageSlotPosition): StageSlotCharacter => {
      const auto = shouldAutoFlipForPosition({ auto_flip: slot.autoFlip, facing: slot.facing }, pos);
      const nextFlip = auto !== slot.manualFlip;
      return nextFlip === slot.flip ? slot : { ...slot, flip: nextFlip };
    };

    // 1. Standing slots (max 2, independent of fallback banners)
    const rawSlots = [currentState.slots.left, currentState.slots.center, currentState.slots.right]
      .filter((s): s is StageSlotCharacter => !!s && s.displayStyle !== 'card' && isValidStageImageUrl(s.imageUrl));
    const slotPersona = rawSlots.find(s => s.characterId === '__persona__') ?? null;
    const personaSlot = slotPersona ?? (fallbackPersonaSlot && isValidStageImageUrl(fallbackPersonaSlot.imageUrl) ? fallbackPersonaSlot : null);
    const npcStandings = rawSlots.filter(s => s.characterId !== '__persona__').slice(0, 2);
    const isPcSpeaking = currentState.activeSpeakerId === '__persona__';

    const standingEntries: ActiveStageEntry[] = [];
    const pushStanding = (position: StageSlotPosition, slot: StageSlotCharacter, isSolo: boolean) => {
      const side: 'left' | 'right' = position === 'right' ? 'right' : 'left';
      standingEntries.push({
        position,
        align: position,
        isSolo,
        side,
        slot: withPosFlip(slot, position),
      });
    };

    if (preview) {
      const { left, right } = currentState.slots;
      if (left) pushStanding('left', left, !right);
      if (right) pushStanding('right', right, !left);
      return standingEntries;
    }

    if (pcPriorityVisible && personaSlot) {
      if (npcStandings.length === 0) {
        // PC priority ON + 0 NPCs -> PC alone on left.
        pushStanding('left', personaSlot, true);
      } else if (npcStandings.length === 1) {
        // PC priority ON + 1 NPC -> PC on left, NPC on right.
        pushStanding('left', personaSlot, false);
        pushStanding('right', npcStandings[0], false);
      } else if (isPcSpeaking) {
        // Max 2 rule when PC speaks: PC on left + more recently spoken NPC on right.
        const keepNpc = npcStandings[0].lastSpokenSeq >= npcStandings[1].lastSpokenSeq
          ? npcStandings[0]
          : npcStandings[1];
        pushStanding('left', personaSlot, false);
        pushStanding('right', keepNpc, false);
      } else {
        // Max 2 rule: 2 active NPCs displace PC.
        pushStanding('left', npcStandings[0], false);
        pushStanding('right', npcStandings[1], false);
      }
    } else if (isPcSpeaking && personaSlot) {
      if (npcStandings.length === 0) {
        pushStanding('center', personaSlot, true);
      } else if (npcStandings.length === 1) {
        pushStanding('left', personaSlot, false);
        pushStanding('right', npcStandings[0], false);
      } else {
        const keepNpc = npcStandings[0].lastSpokenSeq >= npcStandings[1].lastSpokenSeq
          ? npcStandings[0]
          : npcStandings[1];
        pushStanding('left', personaSlot, false);
        pushStanding('right', keepNpc, false);
      }
    } else if (npcStandings.length === 1) {
      // PC priority OFF + 1 NPC -> center.
      pushStanding('center', npcStandings[0], true);
    } else if (npcStandings.length >= 2) {
      pushStanding('left', npcStandings[0], false);
      pushStanding('right', npcStandings[1], false);
    }

    // Place a lone banner opposite the visible standing without changing scene history.
    const cardLeft = currentState.cards?.left && isValidStageImageUrl(currentState.cards.left.imageUrl)
      ? currentState.cards.left
      : null;
    const cardRight = currentState.cards?.right && isValidStageImageUrl(currentState.cards.right.imageUrl)
      ? currentState.cards.right
      : null;

    const cardEntries: ActiveStageEntry[] = [];
    if (showComm) {
      // Comm occupies top-left: shift left banner to right (evicting any existing right banner unless right is speaking).
      let chosenRight: StageSlotCharacter | null = null;
      if (cardLeft && cardRight) {
        if (cardRight.characterId === currentState.activeSpeakerId) {
          chosenRight = cardRight;
        } else if (cardLeft.characterId === currentState.activeSpeakerId) {
          chosenRight = cardLeft;
        } else {
          chosenRight = cardRight.lastSpokenSeq > cardLeft.lastSpokenSeq ? cardRight : cardLeft;
        }
      } else {
        chosenRight = cardLeft ?? cardRight;
      }
      if (chosenRight) {
        cardEntries.push({
          position: 'right',
          align: 'right',
          isSolo: true,
          side: 'right',
          slot: withPosFlip(chosenRight, 'right'),
        });
      }
    } else {
      const soloCard = !(cardLeft && cardRight);
      const soloPosition = standingEntries.length === 1 ? standingEntries[0].position : null;
      const standingX = soloPosition ? layoutSettings[orientation][`${soloPosition}_x`] : 50;
      const pushCard = (slot: StageSlotCharacter, original: 'left' | 'right') => {
        const side = !soloCard || standingX === 50 ? original : standingX < 50 ? 'right' : 'left';
        cardEntries.push({
          position: side,
          align: side,
          isSolo: soloCard,
          side,
          slot: withPosFlip(slot, side),
        });
      };
      if (cardLeft) pushCard(cardLeft, 'left');
      if (cardRight) pushCard(cardRight, 'right');
    }

    return [...standingEntries, ...cardEntries];
  }, [currentState.slots, currentState.cards, currentState.activeSpeakerId, fallbackPersonaSlot, pcPriorityVisible, showComm, preview, layoutSettings, orientation]);

  // Track exiting characters so they slide cleanly off their side edge before unmounting.
  useEffect(() => {
    if (showCg) {
      prevActiveEntriesRef.current = [];
      setExitingEntries([]);
      return;
    }
    const currentIds = new Set(activeStageEntries.map(e => e.slot.characterId));
    const removed = prevActiveEntriesRef.current.filter(e => !currentIds.has(e.slot.characterId));
    prevActiveEntriesRef.current = activeStageEntries;

    if (removed.length > 0) {
      const stamp = Date.now();
      const added: ExitingStageEntry[] = removed.map((entry, idx) => ({
        ...entry,
        exitKey: `exit:${entry.slot.characterId}:${stamp}:${idx}`,
      }));
      const addedKeys = new Set(added.map(a => a.exitKey));
      setExitingEntries(prev => [
        ...prev.filter(x => !currentIds.has(x.slot.characterId) && !removed.some(r => r.slot.characterId === x.slot.characterId)),
        ...added,
      ]);
      const timer = window.setTimeout(() => {
        setExitingEntries(prev => prev.filter(x => !addedKeys.has(x.exitKey)));
        exitTimersRef.current = exitTimersRef.current.filter(t => t !== timer);
      }, 340);
      exitTimersRef.current.push(timer);
    } else {
      setExitingEntries(prev => (prev.some(x => currentIds.has(x.slot.characterId))
        ? prev.filter(x => !currentIds.has(x.slot.characterId))
        : prev));
    }
  }, [activeStageEntries, showCg]);

  useEffect(() => () => {
    exitTimersRef.current.forEach(t => window.clearTimeout(t));
    exitTimersRef.current = [];
  }, []);

  const activeStandingEntries = activeStageEntries.filter(e => e.slot.displayStyle !== 'card');
  const exitingStandingEntries = exitingEntries.filter(e => e.slot.displayStyle !== 'card');
  const activeCardEntries = activeStageEntries.filter(e => e.slot.displayStyle === 'card');
  const exitingCardEntries = exitingEntries.filter(e => e.slot.displayStyle === 'card');

  function triggerDebugInstant(name: StageInstantEffect) {
    setDebugOverride(prev => ({
      ...prev,
      filters: name === 'fadein' ? prev.filters.filter(f => f !== 'fadeout') : prev.filters,
      instant: { name, seq: (prev.instant?.seq ?? 0) + 1 },
    }));
  }

  function toggleDebugFilter(name: StagePersistentEffect) {
    setDebugOverride(prev => ({
      ...prev,
      instant: name === 'fadeout' && prev.instant?.name === 'fadein' ? null : prev.instant,
      filters: prev.filters.includes(name)
        ? prev.filters.filter(f => f !== name)
        : [...prev.filters, name],
    }));
  }

  function triggerDebugMotion(motion: 'hop' | 'shiver' | 'nod') {
    setDebugOverride(prev => ({
      ...prev,
      charMotion: { motion, seq: (prev.charMotion?.seq ?? 0) + 1 },
    }));
  }

  function triggerDebugEmote(emote: StageEmote) {
    setDebugOverride(prev => ({
      ...prev,
      charEmote: { emote, seq: (prev.charEmote?.seq ?? 0) + 1 },
    }));
  }

  function handleLogJumpToStart() {
    if (hasOlderMessages && onJumpToStart) {
      logJumpToTopPendingRef.current = true;
      onJumpToStart();
    } else if (logScrollRef.current) {
      logScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleLogJumpToBottom() {
    logJumpToTopPendingRef.current = false;
    onAbortJumpToStart?.();
    if (logScrollRef.current) {
      logScrollRef.current.scrollTo({ top: logScrollRef.current.scrollHeight, behavior: 'smooth' });
    }
  }

  return (
    <div
      ref={rootRef}
      className={`stage-root ${config.ui.use_theme_colors ? 'use-theme-colors' : ''}`}
      style={rootStyle}
      onClick={handleStageAdvance}
      data-stage-mode="true"
      data-stage-orientation={orientation}
    >
      {/* Visual Stage Canvas (re-keyed only when shake fires so shake replays cleanly) */}
      <div
        key={hasInstant('shake') ? `shake:${instantKey}` : 'canvas'}
        className={canvasClasses}
      >
        {/* Background Layer */}
        <div className="stage-bg-layer">
          {isValidStageImageUrl(displayedBg.url) && (
            <>
              {!displayedBg.matchedOrientation && (
                <CachedImage
                  key={`blur:${displayedBg.url}`}
                  src={displayedBg.url}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="stage-bg-blur-fill"
                />
              )}
              <CachedImage
                key={displayedBg.url}
                src={displayedBg.url}
                alt={currentState.background?.locationName ?? '배경'}
                draggable={false}
                className={`stage-bg-img ${displayedBg.matchedOrientation ? '' : 'is-contained'}`}
              />
            </>
          )}
          <div className="stage-bg-vignette" />
        </div>

        {/* Character Standings & Unregistered Landscape Cards (hidden while full-screen CG is active) */}
        {!showCg && (() => {
          const isSoloStanding = activeStandingEntries.length === 1;
          const hasLeftCard = activeCardEntries.some(e => e.align === 'left');
          const hasRightCard = activeCardEntries.some(e => e.align === 'right');
          const hasBothCards = hasLeftCard && hasRightCard;
          return (
            <>
              <div className="stage-standing-layer">
                {exitingStandingEntries.map(entry =>
                  renderStandingEntry(entry, currentState.activeSpeakerId, breathingEnabled, emotesEnabled, orientation, isSoloStanding, motionKey, emoteKey, entry.exitKey),
                )}
                {activeStandingEntries.map(entry =>
                  renderStandingEntry(entry, currentState.activeSpeakerId, breathingEnabled, emotesEnabled, orientation, isSoloStanding, motionKey, emoteKey),
                )}
              </div>
              {(activeCardEntries.length > 0 || exitingCardEntries.length > 0) && (
                <div className="stage-card-layer">
                  {exitingCardEntries.map(entry =>
                    renderCardEntry(entry, currentState.activeSpeakerId, emotesEnabled, hasBothCards, motionKey, emoteKey, entry.exitKey),
                  )}
                  {activeCardEntries.map(entry =>
                    renderCardEntry(entry, currentState.activeSpeakerId, emotesEnabled, hasBothCards, motionKey, emoteKey),
                  )}
                </div>
              )}
            </>
          );
        })()}

        {/* Full-screen Cutscene CG Layer */}
        {showCg && (
          <div className="stage-cg-layer">
            <CachedImage
              key={cgUrl}
              src={cgUrl}
              alt={currentState.cutscene?.name ?? '특수 컷신'}
              draggable={false}
              className="stage-cg-img"
            />
          </div>
        )}

        {/* Scene Filter, Fog, Particle & Instant Effect Overlays */}
        {hasFilter('dim') && <div className="stage-overlay-dim" />}
        {hasFilter('fog') && <div className="stage-overlay-fog" aria-hidden="true" />}
        {hasFilter('danger') && <div className="stage-overlay-danger" />}
        {hasFilter('glitch') && <div className="stage-overlay-glitch" />}
        {activeParticles.length > 0 && <StageParticles effects={activeParticles} />}
        {previewFadeout && <div className="stage-overlay-fadeout" />}
        {hasInstant('flash') && <div key={`flash:${instantKey}`} className="stage-overlay-flash" />}
        {previewInstant === 'fade' && <div key={`fade:${instantKey}`} className="stage-overlay-fade" />}
        {previewInstant === 'fadein' && <div key={`fadein:${instantKey}`} className="stage-overlay-fadein" />}
        <div className={`stage-bg-blackout ${bgBlackout ? 'is-active' : ''}`} aria-hidden="true" />
      </div>

      {/* Location Change Title Banner (B-2) */}
      {locationBanner && !hideUi && !previewFadeout && (
        <div key={locationBanner.seq} className="stage-location-banner" aria-live="polite">
          <span className="stage-location-banner-bar" aria-hidden="true" />
          <span className="stage-location-banner-text">{locationBanner.title}</span>
          {locationBanner.period && (
            <span className="stage-location-banner-period">
              {locationBanner.period === 'night' ? '🌙 밤' : '☀ 낮'}
            </span>
          )}
        </div>
      )}

      {/* Top-left Comm Hologram Inset */}
      {showComm && currentState.comm && !hideUi && (
        <div className="stage-comm-frame" aria-label={`통신: ${currentState.comm.name}`}>
          <CachedImage src={currentState.comm.imageUrl} alt={currentState.comm.name} draggable={false} className="stage-comm-img" />
          <div className="stage-comm-scanlines" />
          <div className="stage-comm-label flex items-center gap-1.5">
            <span className="inline-block h-2 w-0.5 rounded-full" style={{ backgroundColor: resolveStageColorCss(currentState.comm.color) }} />
            <span className="truncate">{currentState.comm.name}</span>
          </div>
        </div>
      )}

      {/* Top HUD Bar */}
      <header className={`stage-topbar ${hideUi ? 'is-hidden' : ''}`}>
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="채팅방 목록으로"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-black/35 text-slate-200 backdrop-blur-sm hover:bg-black/55"
          >
            <InterfaceIcon name="back" />
          </button>
          <button
            type="button"
            onClick={onTitleClick}
            className="min-w-0 max-w-[140px] truncate text-left text-xs font-semibold text-white/95 drop-shadow sm:max-w-[240px] sm:text-sm"
          >
            {title}
          </button>
          <button
            type="button"
            onClick={onExitStage}
            title="일반 채팅 화면으로 전환"
            className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-full border border-white/20 bg-black/45 px-2.5 py-1 text-[11px] font-medium text-slate-100 backdrop-blur-sm hover:bg-black/70"
          >
            <MessageSquareText size={12} />
            <span>일반</span>
          </button>
        </div>

        <div className="stage-hud-actions">
          <button
            type="button"
            onClick={() => setHideUi(true)}
            className="stage-hud-btn"
            aria-label="UI 숨기기"
          >
            <EyeOff size={13} />
            <span className="hidden sm:inline">HIDE</span>
          </button>
          {debugMode && (
            <button
              type="button"
              onClick={() => setDebugOpen(v => !v)}
              className={`stage-hud-btn is-debug ${debugOpen ? 'is-active' : ''}`}
              aria-pressed={debugOpen}
              aria-label="시네마 디버그 메뉴"
            >
              <Bug size={13} />
              <span className="hidden sm:inline">DEBUG</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setLogOpen(true)}
            className={`stage-hud-btn ${logOpen ? 'is-active' : ''}`}
            aria-label="대화 로그 열기"
          >
            <ScrollText size={13} />
            <span>LOG</span>
          </button>
          <button
            type="button"
            onClick={handleSkip}
            disabled={isLastBeat}
            className="stage-hud-btn disabled:opacity-40"
            aria-label="마지막 컷으로 건너뛰기"
          >
            <FastForward size={13} />
            <span className="hidden sm:inline">SKIP</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusOpen(true)}
            disabled={!parsed.latestStatusBlock}
            className={`stage-hud-btn relative disabled:opacity-35 ${statusOpen ? 'is-active' : ''}`}
            aria-label="상태창 열기"
          >
            <Activity size={13} />
            <span>STATUS</span>
            {parsed.latestStatusBlock && (
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: 'var(--stage-accent)' }}
              />
            )}
          </button>
          <button
            type="button"
            disabled={!contextReady}
            onClick={onOpenMenu}
            aria-label="세션 메뉴 열기"
            className="ml-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-black/35 text-slate-200 backdrop-blur-sm hover:bg-black/55 disabled:opacity-40"
          >
            <InterfaceIcon name="menu" />
          </button>
        </div>
      </header>

      {/* Floating Stage Debug Menu (only visible when Debug Mode is enabled) */}
      {debugMode && debugOpen && !hideUi && (
        <aside
          className="stage-debug-panel"
          aria-label="시네마 디버그 메뉴"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-yellow-400/20 px-3 py-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-yellow-300">
              <Bug size={13} />
              시네마 디버그
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDebugOverride(EMPTY_DEBUG_OVERRIDE)}
                className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-white/20"
              >
                초기화
              </button>
              <button
                type="button"
                onClick={() => setDebugOpen(false)}
                aria-label="디버그 메뉴 닫기"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-300 hover:bg-white/10"
              >
                <X size={13} />
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3 overflow-y-auto p-3 text-[11px]">
            {/* 1. Instant FX */}
            <div>
              <p className="mb-1.5 font-semibold text-slate-300">순간 효과 (즉시 재생)</p>
              <div className="flex flex-wrap gap-1.5">
                {STAGE_INSTANT_EFFECTS.map(eff => (
                  <button
                    key={eff}
                    type="button"
                    onClick={() => triggerDebugInstant(eff)}
                    className="rounded-md border border-yellow-400/30 bg-yellow-500/10 px-2 py-1 text-yellow-100 hover:bg-yellow-500/25"
                  >
                    {INSTANT_LABELS[eff]}
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Persistent Screen Filters */}
            <div>
              <p className="mb-1.5 font-semibold text-slate-300">화면 필터 (토글)</p>
              <div className="flex flex-wrap gap-1.5">
                {SCREEN_FILTER_EFFECTS.map(f => {
                  const active = debugOverride.filters.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => toggleDebugFilter(f)}
                      className={`rounded-md border px-2 py-1 transition-colors ${
                        active
                          ? 'border-yellow-400 bg-yellow-400/25 font-semibold text-yellow-200'
                          : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {FILTER_LABELS[f]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2b. Atmospheric Particles */}
            <div>
              <p className="mb-1.5 font-semibold text-slate-300">날씨 · 분위기 파티클 (토글)</p>
              <div className="flex flex-wrap gap-1.5">
                {STAGE_PARTICLE_EFFECTS.map(f => {
                  const active = debugOverride.filters.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => toggleDebugFilter(f)}
                      className={`rounded-md border px-2 py-1 transition-colors ${
                        active
                          ? 'border-yellow-400 bg-yellow-400/25 font-semibold text-yellow-200'
                          : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {FILTER_LABELS[f]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Character Emote Popups */}
            <div>
              <p className="mb-1.5 font-semibold text-slate-300">감정 아이콘 (이모트)</p>
              <div className="flex flex-wrap gap-1.5">
                {STAGE_EMOTES.map(em => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => triggerDebugEmote(em)}
                    className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-slate-200 hover:bg-white/15"
                  >
                    {EMOTE_BUTTON_LABELS[em]}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Character Motions & States */}
            <div>
              <p className="mb-1.5 font-semibold text-slate-300">인물 동작 · 상태</p>
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['hop', '통통 (hop)'],
                  ['shiver', '떨림 (shiver)'],
                  ['nod', '끄덕임 (nod)'],
                ] as const).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => triggerDebugMotion(m)}
                    className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-slate-200 hover:bg-white/15"
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDebugOverride(p => ({ ...p, charCloseup: !p.charCloseup }))}
                  className={`rounded-md border px-2 py-1 ${debugOverride.charCloseup ? 'border-yellow-400 bg-yellow-400/25 text-yellow-200' : 'border-white/15 bg-white/5 text-slate-300'}`}
                >
                  확대
                </button>
                <button
                  type="button"
                  onClick={() => setDebugOverride(p => ({ ...p, charSilhouette: !p.charSilhouette }))}
                  className={`rounded-md border px-2 py-1 ${debugOverride.charSilhouette ? 'border-yellow-400 bg-yellow-400/25 text-yellow-200' : 'border-white/15 bg-white/5 text-slate-300'}`}
                >
                  실루엣
                </button>
                <button
                  type="button"
                  onClick={() => setDebugOverride(p => ({ ...p, charFlip: !p.charFlip }))}
                  className={`rounded-md border px-2 py-1 ${debugOverride.charFlip ? 'border-yellow-400 bg-yellow-400/25 text-yellow-200' : 'border-white/15 bg-white/5 text-slate-300'}`}
                >
                  좌우 반전
                </button>
                <button
                  type="button"
                  onClick={() => setDebugOverride(p => ({ ...p, commTest: !p.commTest }))}
                  className={`rounded-md border px-2 py-1 ${debugOverride.commTest ? 'border-yellow-400 bg-yellow-400/25 text-yellow-200' : 'border-white/15 bg-white/5 text-slate-300'}`}
                >
                  통신창
                </button>
              </div>
            </div>

            {/* 4. Registered Locations */}
            {config.locations.length > 0 && (
              <div>
                <p className="mb-1.5 font-semibold text-slate-300">장소 미리보기</p>
                <div className="flex flex-wrap gap-1.5">
                  {config.locations.map(loc => {
                    const isDay = debugOverride.locationOverride?.locationId === loc.id && debugOverride.locationOverride.period === 'day';
                    const isNight = debugOverride.locationOverride?.locationId === loc.id && debugOverride.locationOverride.period === 'night';
                    return loc.single_period ? (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() => setDebugOverride(p => ({
                          ...p,
                          locationOverride: isDay ? null : { locationId: loc.id, period: 'day' },
                        }))}
                        className={`rounded-md border px-2 py-1 ${isDay ? 'border-yellow-400 bg-yellow-400/25 text-yellow-200' : 'border-white/15 bg-white/5 text-slate-300'}`}
                      >
                        {loc.name || '장소'}
                      </button>
                    ) : (
                      <span key={loc.id} className="inline-flex overflow-hidden rounded-md border border-white/15">
                        <button
                          type="button"
                          onClick={() => setDebugOverride(p => ({
                            ...p,
                            locationOverride: isDay ? null : { locationId: loc.id, period: 'day' },
                          }))}
                          className={`px-2 py-1 ${isDay ? 'bg-yellow-400/25 text-yellow-200' : 'bg-white/5 text-slate-300'}`}
                        >
                          {loc.name || '장소'} ☀
                        </button>
                        <button
                          type="button"
                          onClick={() => setDebugOverride(p => ({
                            ...p,
                            locationOverride: isNight ? null : { locationId: loc.id, period: 'night' },
                          }))}
                          className={`border-l border-white/10 px-2 py-1 ${isNight ? 'bg-yellow-400/25 text-yellow-200' : 'bg-white/5 text-slate-300'}`}
                        >
                          🌙
                        </button>
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <p className="mb-1.5 font-semibold text-slate-300">인물 미리보기</p>
              <div className="space-y-1.5">
                {[
                  { id: '__persona__', name: `PC · ${personaName?.trim() || '나'}`, disabled: !fallbackPersonaSlot },
                  ...config.characters.map((character, index) => ({
                    id: character.id,
                    name: character.name.trim() || character.full_name.trim() || character.aliases?.[0] || `인물 ${index + 1}`,
                    disabled: false,
                  })),
                ].map(({ id, name, disabled }) => {
                  return (
                    <div key={id} className="flex items-center gap-1.5">
                      <span className="min-w-0 flex-1 break-words">
                        {name}
                        {disabled && <small className="block text-slate-400">페르소나 시네마 모드 이미지를 설정하고 켜 주세요.</small>}
                      </span>
                      {(['left', 'right'] as const).map(side => {
                        const active = !disabled && previewSides[side] === id;
                        const label = side === 'left' ? '왼쪽' : '오른쪽';
                        return (
                          <button
                            key={side}
                            type="button"
                            aria-label={`${name} ${label}`}
                            disabled={disabled}
                            aria-pressed={active}
                            onClick={() => setDebugOverride(p => ({
                              ...p,
                              previewSides: toggleStagePreviewSide(p.previewSides, side, id),
                              cutsceneId: null,
                            }))}
                            className={`w-16 shrink-0 rounded-md border py-1.5 disabled:opacity-40 ${active ? 'border-yellow-400 bg-yellow-400/25 text-yellow-200' : 'border-white/15 bg-white/5 text-slate-300'}`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Registered Cutscenes */}
            {config.cutscenes.length > 0 && (
              <div>
                <p className="mb-1.5 font-semibold text-slate-300">특수 컷신(CG)</p>
                <div className="flex flex-wrap gap-1.5">
                  {config.cutscenes.map(cg => {
                    const active = debugOverride.cutsceneId === cg.id;
                    return (
                      <button
                        key={cg.id}
                        type="button"
                        onClick={() => setDebugOverride(p => ({ ...p, previewSides: EMPTY_DEBUG_OVERRIDE.previewSides, cutsceneId: active ? null : cg.id }))}
                        className={`rounded-md border px-2 py-1 ${active ? 'border-yellow-400 bg-yellow-400/25 text-yellow-200' : 'border-white/15 bg-white/5 text-slate-300'}`}
                      >
                        {cg.name || '컷신'}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Center Interactive Code Panel Beat (e.g. hacking/terminal screen mid-response) */}
      {currentBeat?.kind === 'panel' && !hideUi && (
        <div className="stage-center-panel-wrap">
          <StatusCodeBlock style={config.ui.status_style}>
            <code className={currentBeat.panelTitle ? `language-${currentBeat.panelTitle}` : undefined}>
              {currentBeat.text}
            </code>
          </StatusCodeBlock>
          {!isLastBeat && (
            <p className="mt-1 text-center text-[11px] text-slate-300/85 drop-shadow">
              화면을 탭하거나 눌러 다음 장면으로 진행
            </p>
          )}
        </div>
      )}

      {/* Bottom Dialogue Dock & Composer */}
      <div className={`stage-bottom-dock ${hideUi ? 'is-hidden' : ''}`}>
        {/* Dialogue Box (hidden while mid-response center panel is displayed so screen stays clean) */}
        {currentBeat?.kind !== 'panel' && (
          <div className={`stage-dialogue-box shape-${config.ui.dialogue_shape}`}>
            <div className="stage-dialogue-inner">
              {/* Speaker name bar */}
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {currentBeat?.kind === 'dialogue' && currentBeat.speaker ? (
                    <>
                      <span
                        className="h-4 w-[3.5px] shrink-0 rounded-full"
                        style={{ backgroundColor: resolveStageColorCss(currentBeat.speakerColor) }}
                      />
                      <span className="truncate text-sm font-bold tracking-wide text-white sm:text-base">
                        {currentBeat.speaker}
                      </span>
                      {config.affinity_enabled && currentBeat.speakerAffinity && (
                        <span
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-black/40 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white/95"
                          title={`호감도 ${currentBeat.speakerAffinity}`}
                        >
                          <span style={{ color: 'var(--stage-accent)' }} aria-hidden="true">{affinitySymbol}</span>
                          <span>{currentBeat.speakerAffinity}</span>
                        </span>
                      )}
                    </>
                  ) : currentBeat?.kind === 'user' ? (
                    <>
                      <span
                        className="h-4 w-[3.5px] shrink-0 rounded-full"
                        style={{ backgroundColor: resolveStageColorCss(currentBeat.speakerColor) }}
                      />
                      <span
                        className="truncate text-sm font-bold tracking-wide"
                        style={{ color: resolveStageColorCss(currentBeat.speakerColor) }}
                      >
                        {displayPersonaName}
                      </span>
                    </>
                  ) : (
                    <span className="text-[11px] font-medium tracking-wider text-slate-400">
                      {currentState.background?.locationName
                        ? `${currentState.background.locationName}${currentState.background.period === 'night' ? ' · 밤' : currentState.background.period === 'day' ? ' · 낮' : ''}`
                        : ''}
                    </span>
                  )}
                </div>

                {/* Progress + quick actions */}
                <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-300">
                  {beatIndex > 0 && (
                    <button
                      type="button"
                      onClick={() => setBeatIndex(prev => Math.max(0, prev - 1))}
                      aria-label="이전 컷"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/10 hover:bg-white/20"
                    >
                      <ChevronLeft size={14} />
                    </button>
                  )}
                  {currentTurnMeta.totalInTurn > 1 && (
                    <span className="px-1 font-mono text-[10px] tabular-nums text-slate-400">
                      {currentTurnMeta.indexInTurn + 1}/{currentTurnMeta.totalInTurn}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onChangeCutMode(cutMode === 'paragraph' ? 'sentence' : 'paragraph')}
                    title="문단/문장 컷 나누기 전환"
                    className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-white/20"
                  >
                    {cutMode === 'paragraph' ? '문단' : '문장'}
                  </button>
                  {isLastBeat && !sending && totalBeats > 0 && (
                    <button
                      type="button"
                      onClick={onReroll}
                      disabled={disabledSend}
                      aria-label="다시 생성"
                      title="다시 생성"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/10 text-slate-200 hover:bg-white/20 disabled:opacity-40"
                    >
                      <RotateCcw size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* Dialogue / Narration Body */}
              <div className={`stage-dialogue-body ${currentBeat?.kind === 'narration' ? 'is-narration' : ''} ${disableMutedEmphasis ? 'no-muted-emphasis' : ''}`}>
                {sending && !currentBeat && generationProgress ? (
                  <GenerationStatus progress={generationProgress} />
                ) : currentBeat ? (
                  <MessageContent
                    content={displayedBeat.text}
                    role={currentBeat.kind === 'user' ? 'user' : 'assistant'}
                    status="complete"
                    showImages={false}
                    disableMutedEmphasis={disableMutedEmphasis}
                  />
                ) : (
                  <p className="text-sm text-slate-400">메시지를 입력해 이야기를 시작하세요.</p>
                )}
              </div>

              {/* Footer prompt / next caret / streaming badge */}
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-2">
                  {sending && (
                    <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--stage-accent)' }}>
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ backgroundColor: 'var(--stage-accent)' }} />
                      응답 생성 중…
                    </span>
                  )}
                  {sending && (
                    <button
                      type="button"
                      onClick={onStop}
                      className="rounded-md bg-red-500/80 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-red-500"
                    >
                      중단
                    </button>
                  )}
                </div>
                {!isLastBeat && !isTyping && (
                  <span className="stage-next-caret text-xs" aria-hidden="true">▼</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Always-Visible Bottom Composer (mid-turn submit seamlessly cuts remaining unread beats) */}
        <div className="stage-composer-dock px-3 py-2">
          <div className="mx-auto flex w-full max-w-[860px] flex-col gap-1.5">
            {selectedCommand && (
              <div className="flex items-center gap-2 rounded-lg bg-brand/15 px-2.5 py-1 text-xs">
                <span className="font-semibold text-brand">/{selectedCommand.name}</span>
                <span className="min-w-0 flex-1 truncate text-slate-300">{selectedCommand.description}</span>
                <button type="button" onClick={onClearCommand} aria-label="선택한 명령어 해제" className="text-slate-400">×</button>
              </div>
            )}

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={onOpenCommandMenu}
                aria-label="명령어 메뉴 열기"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-semibold ${
                  selectedCommand ? 'bg-brand text-white' : 'bg-white/10 text-slate-200'
                }`}
              >
                /
              </button>
              <textarea
                ref={composerInputRef}
                value={input}
                onChange={e => onInputChange(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void submitComposer();
                  }
                }}
                rows={1}
                aria-label="시네마 메시지 입력"
                placeholder="메시지 입력"
                className="max-h-28 flex-1 resize-none rounded-2xl bg-white/10 px-3.5 py-2 text-sm text-white placeholder-slate-400 outline-none focus:ring-1 focus:ring-brand/70"
              />
              {sending ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="응답 생성 중단"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-500 text-white"
                >
                  <Square size={14} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={disabledSend || interruptBusy}
                  onClick={() => void submitComposer()}
                  aria-label={input.trim() || selectedCommand ? '메시지 전송' : '계속'}
                  className="flex h-9 shrink-0 items-center justify-center rounded-full bg-brand px-3.5 text-xs font-semibold text-white disabled:opacity-45"
                >
                  {interruptBusy ? '처리 중…' : input.trim() || selectedCommand ? <ArrowUp size={18} /> : <Play size={14} fill="currentColor" />}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Blurred LOG Overlay — displays actual chat log over darkened blurred stage */}
      {logOpen && (
        <div
          className="stage-blur-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="시네마 대화 로그"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-2">
              <FileText size={16} className="text-sky-300" />
              <h2 className="text-sm font-semibold text-white">대화 로그 (LOG)</h2>
              {totalTurnCount > 0 && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-300">
                  총 {totalTurnCount}턴
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLogOpen(false)}
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
            >
              닫기
            </button>
          </div>
          <div className="relative min-h-0 flex-1">
            <div
              ref={logScrollRef}
              onScroll={e => {
                const el = e.currentTarget;
                if (el.scrollTop <= 180 && hasOlderMessages && !loadingOlderMessages && !jumpingToStart) {
                  onLoadOlderMessages?.();
                }
              }}
              className="h-full overflow-y-auto px-3 py-4"
            >
              <div className="mx-auto flex max-w-[780px] flex-col gap-3 pb-12">
                {hasOlderMessages && (
                  <div className="py-1 text-center text-xs text-slate-300">
                    <button
                      type="button"
                      onClick={() => onLoadOlderMessages?.()}
                      disabled={loadingOlderMessages || jumpingToStart}
                      className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10 disabled:opacity-55"
                    >
                      {loadingOlderMessages ? '이전 대화를 불러오는 중…' : '위로 스크롤하거나 눌러서 이전 대화를 불러오세요'}
                    </button>
                  </div>
                )}
                {messages.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-400">아직 대화가 없습니다.</p>
                ) : (
                  messages.map((m, index) => {
                    const firstBeatIdx = beats.findIndex(b => b.messageId === m.id);
                    const isCurrentTurn = currentBeat?.messageId === m.id;
                    const turnNum = m.role === 'assistant' ? (assistantTurnNumbers?.get(m.id) ?? null) : null;
                    return (
                      <div key={m.id} data-stage-log-msg={m.id} className="flex w-full min-w-0 flex-col gap-1.5">
                        {index > 0 && <hr className="border-white/10" />}
                        <div className={`w-full min-w-0 break-words [overflow-wrap:anywhere] px-3.5 py-2.5 text-sm leading-relaxed ${
                          m.role === 'user' ? 'rounded-2xl bg-brand/85 text-white' : 'text-slate-100'
                        }`}>
                          {m.role === 'user' && m.command_name && <p className="mb-1 font-bold text-sky-200">/{m.command_name}</p>}
                          <MessageContent
                            content={m.content}
                            role={m.role}
                            status={m.generation_status}
                            showImages={showImages}
                            showStageTags={debugMode}
                            disableMutedEmphasis={disableMutedEmphasis}
                          />
                        </div>
                        {(firstBeatIdx >= 0 || onDeleteMessage || turnNum !== null) && (
                          <div className="flex items-center justify-end gap-1.5 px-1">
                            {turnNum !== null && (
                              <span className="mr-auto text-[11px] font-medium tabular-nums text-slate-400">
                                {turnNum}턴
                              </span>
                            )}
                            {isCurrentTurn && (
                              <span className="text-[11px] font-medium" style={{ color: 'var(--stage-accent)' }}>
                                현재 위치
                              </span>
                            )}
                            {firstBeatIdx >= 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  activeBeatIdRef.current = beats[firstBeatIdx]?.id ?? null;
                                  setBeatIndex(firstBeatIdx);
                                  setLogOpen(false);
                                }}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                  isCurrentTurn
                                    ? 'border-white/25 bg-white/15 text-white hover:bg-white/25'
                                    : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white'
                                }`}
                              >
                                <CornerDownRight size={12} />
                                <span>{isCurrentTurn ? '이 턴 처음으로' : '이 턴으로 이동'}</span>
                              </button>
                            )}
                            {onDeleteMessage && (
                              <button
                                type="button"
                                disabled={sending || !contextReady || deletingMessageId === m.id}
                                onClick={() => onDeleteMessage(m.id)}
                                aria-label="메시지 삭제"
                                title="삭제"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-[#DA7F88] transition-colors hover:bg-red-500/20 disabled:opacity-40"
                              >
                                <InterfaceIcon name="delete" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
            {messages.length > 0 && (
              <div className="stage-log-nav" aria-label="로그 이동">
                {jumpingToStart && (
                  <span className="stage-log-nav-status" role="status">
                    처음으로 이동 중 · {jumpLoadedPages}묶음 불러옴
                  </span>
                )}
                <button
                  type="button"
                  aria-label="대화 맨 처음으로 이동"
                  title="대화 맨 처음으로 이동"
                  disabled={loadingOlderMessages || jumpingToStart}
                  onClick={handleLogJumpToStart}
                  className="stage-log-nav-btn"
                >
                  <ChevronUp size={18} />
                </button>
                <button
                  type="button"
                  aria-label="대화 맨 아래로 이동"
                  title="대화 맨 아래로 이동"
                  onClick={handleLogJumpToBottom}
                  className="stage-log-nav-btn"
                >
                  <ChevronDown size={18} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STATUS Popup Overlay — renders only StatusCodeBlock cleanly over blurred stage */}
      {statusOpen && parsed.latestStatusBlock && (
        <div
          className="stage-blur-overlay items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="현재 상태창"
          onClick={e => {
            e.stopPropagation();
            const el = e.target as HTMLElement | null;
            if (!el?.closest('.status-code-frame, pre')) {
              setStatusOpen(false);
            }
          }}
        >
          <div className="max-h-[88dvh] w-full max-w-[600px] overflow-y-auto">
            <StatusCodeBlock style={config.ui.status_style}>
              <code>{parsed.latestStatusBlock}</code>
            </StatusCodeBlock>
          </div>
        </div>
      )}
    </div>
  );
}
