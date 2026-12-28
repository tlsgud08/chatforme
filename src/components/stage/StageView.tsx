import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { ArrowUp, EyeOff, FastForward, FileText, Play, RotateCcw, ScrollText, Square, Activity, MessageSquareText, ChevronLeft, CornerDownRight } from 'lucide-react';
import type { Command, Message } from '@/types/db';
import type { GenerationProgress } from '@/lib/generationProgress';
import { getSingleDefaultLocation, isValidStageImageUrl, normalizeStageConfig, resolveLocationBackground, STAGE_FALLBACK_ASSETS, type PersonaStageImageConfig, type StageCutMode, type StageWorkConfig } from '@/lib/stageConfig';
import { parseStageConversation, type StageBeat, type StageSlotCharacter, type StageSlotPosition } from '@/lib/stageScript';
import MessageContent from '../MessageContent';
import StatusCodeBlock from '../StatusCodeBlock';
import InterfaceIcon from '../InterfaceIcon';
import GenerationStatus from '../GenerationStatus';
import './StageView.css';

interface Props {
  title: string;
  personaName?: string | null;
  personaStageImage?: PersonaStageImageConfig | null;
  stageConfig: StageWorkConfig | null | undefined;
  cutMode: StageCutMode;
  breathingEnabled: boolean;
  messages: Message[];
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
}

const SLOT_BREATHE_DELAYS: Record<StageSlotPosition, string> = {
  left: '-1.3s',
  center: '0s',
  right: '-2.5s',
};

function renderStandingSlot(
  position: StageSlotPosition,
  slot: StageSlotCharacter | null,
  activeSpeakerId: string | null,
  breathingEnabled: boolean,
  beatId: string,
) {
  if (!slot || slot.displayStyle === 'card' || !isValidStageImageUrl(slot.imageUrl)) return null;
  const hasActiveSpeaker = !!activeSpeakerId;
  const isSpeaking = hasActiveSpeaker && slot.characterId === activeSpeakerId;
  const isDimmed = hasActiveSpeaker && !isSpeaking && !slot.silhouette;
  const motionClass = slot.motion && ['hop', 'shiver', 'nod'].includes(slot.motion) ? `motion-${slot.motion}` : '';
  const flipValue = slot.flip ? -1 : 1;

  return (
    <div
      key={position}
      className={`stage-slot pos-${position} ${isSpeaking ? 'is-speaking' : ''}`}
    >
      <div
        key={`${slot.characterId}:${slot.motion ? beatId : 'still'}`}
        className={`stage-slot-motion ${motionClass}`}
      >
        <img
          src={slot.imageUrl}
          alt={slot.name}
          draggable={false}
          className={[
            'stage-slot-img',
            breathingEnabled && !slot.closeup ? 'is-breathing' : '',
            isDimmed ? 'is-dimmed' : '',
            slot.closeup ? 'is-closeup' : '',
            slot.silhouette ? 'is-silhouette' : '',
          ].filter(Boolean).join(' ')}
          style={{
            '--slot-scale': slot.scale / 100,
            '--slot-offset-y': `${slot.offsetY}%`,
            '--slot-flip': flipValue,
            '--slot-breathe-delay': SLOT_BREATHE_DELAYS[position],
          } as CSSProperties}
        />
      </div>
    </div>
  );
}

function renderCardSlot(
  position: StageSlotPosition,
  align: 'left' | 'center' | 'right',
  isSolo: boolean,
  slot: StageSlotCharacter | null,
  activeSpeakerId: string | null,
  beatId: string,
) {
  if (!slot || slot.displayStyle !== 'card' || !isValidStageImageUrl(slot.imageUrl)) return null;
  const hasActiveSpeaker = !!activeSpeakerId;
  const isSpeaking = hasActiveSpeaker && slot.characterId === activeSpeakerId;
  const isDimmed = hasActiveSpeaker && !isSpeaking && !slot.silhouette;
  const motionClass = slot.motion && ['hop', 'shiver', 'nod'].includes(slot.motion) ? `motion-${slot.motion}` : '';
  const flipValue = slot.flip ? -1 : 1;
  const edgeClass = align === 'left' ? 'edge-right' : align === 'right' ? 'edge-left' : 'edge-both';

  return (
    <div
      key={`card:${position}`}
      className={`stage-card-item align-${align} ${isSolo ? 'is-solo' : ''} ${isSpeaking ? 'is-speaking' : ''}`}
    >
      <div
        key={`${slot.characterId}:${slot.motion ? beatId : 'still'}`}
        className={`stage-card-motion ${motionClass}`}
      >
        <div
          className={`stage-card-frame ${edgeClass} ${isDimmed ? 'is-dimmed' : ''}`}
          style={{ '--slot-flip': flipValue } as CSSProperties}
        >
          <img
            src={slot.imageUrl}
            alt={slot.name}
            draggable={false}
            className="stage-card-img"
          />
          <img
            src={slot.imageUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="stage-card-blur"
          />
        </div>
      </div>
    </div>
  );
}

export default function StageView({
  title,
  personaName,
  personaStageImage,
  stageConfig,
  cutMode,
  breathingEnabled,
  messages,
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

  const parsed = useMemo(
    () => parseStageConversation(effectiveMessages, config, cutMode, {
      name: personaName,
      stageImage: personaStageImage ?? null,
    }),
    [effectiveMessages, config, cutMode, personaName, personaStageImage],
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
  const [autoPlay, setAutoPlay] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [interruptBusy, setInterruptBusy] = useState(false);
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>(() =>
    typeof window !== 'undefined' && window.innerWidth >= window.innerHeight ? 'landscape' : 'portrait',
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const prevLastMsgIdRef = useRef<string | null>(parsed.messages[parsed.messages.length - 1]?.messageId ?? null);
  const prevSendingRef = useRef(sending);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) {
        setOrientation(width >= height ? 'landscape' : 'portrait');
      }
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Clamp beatIndex safely when messages change (reroll, delete, cutMode toggle).
  useEffect(() => {
    if (totalBeats === 0) {
      setBeatIndex(0);
      return;
    }
    setBeatIndex(prev => Math.max(0, Math.min(prev, totalBeats - 1)));
  }, [totalBeats]);

  // When a new assistant message starts arriving, jump smoothly to its first beat.
  useEffect(() => {
    const lastParsed = parsed.messages[parsed.messages.length - 1];
    const lastId = lastParsed?.messageId ?? null;
    if (lastId && lastId !== prevLastMsgIdRef.current) {
      prevLastMsgIdRef.current = lastId;
      if (lastParsed.beats.length > 0 && lastParsed.beats[0].kind !== 'user') {
        const idx = beats.findIndex(b => b.id === lastParsed.beats[0].id);
        if (idx >= 0) {
          setBeatIndex(idx);
        }
      }
    }
  }, [parsed.messages, beats]);

  // Stop auto-play when streaming starts.
  useEffect(() => {
    if (sending && !prevSendingRef.current) {
      setAutoPlay(false);
    }
    prevSendingRef.current = sending;
  }, [sending]);

  const currentBeat: StageBeat | null = totalBeats > 0 ? beats[Math.min(beatIndex, totalBeats - 1)] : null;
  const currentState = currentBeat?.state ?? parsed.latestState;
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

  // AUTO advance timer.
  useEffect(() => {
    if (!autoPlay || hideUi || logOpen || statusOpen || sending) return;
    if (isLastBeat) {
      setAutoPlay(false);
      return;
    }
    const textLen = currentBeat?.text.length ?? 20;
    const delayMs = Math.min(5400, Math.max(2000, textLen * 44));
    const timer = window.setTimeout(() => {
      setBeatIndex(prev => Math.min(prev + 1, Math.max(0, totalBeats - 1)));
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [autoPlay, hideUi, logOpen, statusOpen, sending, isLastBeat, beatIndex, currentBeat?.text.length, totalBeats]);

  // Keyboard navigation.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inEditable = target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable);
      if (event.key === 'Escape') {
        if (logOpen) { setLogOpen(false); return; }
        if (statusOpen) { setStatusOpen(false); return; }
        if (hideUi) { setHideUi(false); return; }
        return;
      }
      if (inEditable || logOpen || statusOpen) return;
      if (event.key === 'ArrowRight' || event.key === ' ' || event.key === 'Enter') {
        if (hideUi) { setHideUi(false); return; }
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
  }, [logOpen, statusOpen, hideUi, isLastBeat, beatIndex, totalBeats, parsed.latestStatusBlock]);

  function handleStageAdvance(event: MouseEvent<HTMLDivElement>) {
    if (hideUi) {
      setHideUi(false);
      return;
    }
    const selection = window.getSelection?.()?.toString();
    if (selection && selection.trim().length > 0) return;
    const el = event.target as HTMLElement | null;
    if (el?.closest('button, a, input, textarea, [data-spoiler], .spoiler, .stage-composer-dock, .stage-topbar, .stage-blur-overlay')) {
      return;
    }
    // Left 28% of stage steps back to previous beat; right 72% advances forward.
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0) {
      const ratioX = (event.clientX - rect.left) / rect.width;
      if (ratioX < 0.28) {
        setAutoPlay(false);
        setBeatIndex(prev => Math.max(0, prev - 1));
        return;
      }
    }
    if (!isLastBeat) {
      setBeatIndex(prev => Math.min(prev + 1, totalBeats - 1));
    }
  }

  function handleSkip() {
    setAutoPlay(false);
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

  const rootStyle = config.ui.use_theme_colors
    ? undefined
    : ({
        '--stage-accent': config.ui.accent_color,
        '--stage-panel': config.ui.panel_bg_color,
        '--stage-text': config.ui.text_color,
      } as CSSProperties);

  const hasFilter = (name: string) => currentState.filters.includes(name as never);
  const hasInstant = (name: string) => currentState.instantEffects.includes(name as never);

  const canvasClasses = [
    'stage-canvas',
    hasFilter('closeup') ? 'fx-closeup' : '',
    hasFilter('mono') ? 'fx-mono' : '',
    hasFilter('sepia') ? 'fx-sepia' : '',
    hasFilter('blur') ? 'fx-blur' : '',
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
    const soleLocation = getSingleDefaultLocation(config.locations);
    if (soleLocation) {
      const resolved = resolveLocationBackground(soleLocation, null, orientation);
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
  const cgUrl = currentState.cutscene?.imageUrl ?? '';
  const showCg = isValidStageImageUrl(cgUrl);
  const showComm = !!currentState.comm && isValidStageImageUrl(currentState.comm.imageUrl);
  const displayPersonaName = personaName?.trim() || '나';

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
        key={hasInstant('shake') ? `shake:${currentBeat?.id}` : 'canvas'}
        className={canvasClasses}
      >
        {/* Background Layer */}
        <div className="stage-bg-layer">
          {isValidStageImageUrl(bgUrl) && (
            <>
              {!resolvedBg.matchedOrientation && (
                <img
                  key={`blur:${bgUrl}`}
                  src={bgUrl}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="stage-bg-blur-fill"
                />
              )}
              <img
                key={bgUrl}
                src={bgUrl}
                alt={currentState.background?.locationName ?? '배경'}
                draggable={false}
                className={`stage-bg-img ${resolvedBg.matchedOrientation ? '' : 'is-contained'}`}
              />
            </>
          )}
          <div className="stage-bg-vignette" />
        </div>

        {/* Character Standings & Unregistered Landscape Cards (hidden while full-screen CG is active) */}
        {!showCg && (
          <>
            <div className="stage-standing-layer">
              {renderStandingSlot('left', currentState.slots.left, currentState.activeSpeakerId, breathingEnabled, currentBeat?.id ?? '0')}
              {renderStandingSlot('center', currentState.slots.center, currentState.activeSpeakerId, breathingEnabled, currentBeat?.id ?? '0')}
              {renderStandingSlot('right', currentState.slots.right, currentState.activeSpeakerId, breathingEnabled, currentBeat?.id ?? '0')}
            </div>
            {(currentState.slots.left?.displayStyle === 'card'
              || currentState.slots.center?.displayStyle === 'card'
              || currentState.slots.right?.displayStyle === 'card') && (
              <div className="stage-card-layer">
                {renderCardSlot('left', 'left', !currentState.slots.right && !currentState.slots.center, currentState.slots.left, currentState.activeSpeakerId, currentBeat?.id ?? '0')}
                {renderCardSlot(
                  'center',
                  !currentState.slots.left && !currentState.slots.right ? 'left' : 'center',
                  !currentState.slots.left && !currentState.slots.right,
                  currentState.slots.center,
                  currentState.activeSpeakerId,
                  currentBeat?.id ?? '0',
                )}
                {renderCardSlot('right', 'right', !currentState.slots.left && !currentState.slots.center, currentState.slots.right, currentState.activeSpeakerId, currentBeat?.id ?? '0')}
              </div>
            )}
          </>
        )}

        {/* Full-screen Cutscene CG Layer */}
        {showCg && (
          <div className="stage-cg-layer">
            <img
              key={cgUrl}
              src={cgUrl}
              alt={currentState.cutscene?.name ?? '특수 컷신'}
              draggable={false}
              className="stage-cg-img"
            />
          </div>
        )}

        {/* Scene Filter & Effect Overlays */}
        {hasFilter('dim') && <div className="stage-overlay-dim" />}
        {hasFilter('danger') && <div className="stage-overlay-danger" />}
        {hasFilter('glitch') && <div className="stage-overlay-glitch" />}
        {hasInstant('flash') && <div key={`flash:${currentBeat?.id}`} className="stage-overlay-flash" />}
        {hasInstant('fade') && <div key={`fade:${currentBeat?.id}`} className="stage-overlay-fade" />}
      </div>

      {/* Top-left Comm Hologram Inset (Nikke Shifty style) */}
      {showComm && currentState.comm && !hideUi && (
        <div className="stage-comm-frame" aria-label={`통신: ${currentState.comm.name}`}>
          <img src={currentState.comm.imageUrl} alt={currentState.comm.name} draggable={false} className="stage-comm-img" />
          <div className="stage-comm-scanlines" />
          <div className="stage-comm-label flex items-center gap-1.5">
            <span className="inline-block h-2 w-0.5 rounded-full" style={{ backgroundColor: currentState.comm.color }} />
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
            onClick={() => { setAutoPlay(false); setHideUi(true); }}
            className="stage-hud-btn"
            aria-label="UI 숨기기"
          >
            <EyeOff size={13} />
            <span className="hidden sm:inline">HIDE</span>
          </button>
          <button
            type="button"
            onClick={() => setAutoPlay(v => !v)}
            className={`stage-hud-btn ${autoPlay ? 'is-active' : ''}`}
            aria-pressed={autoPlay}
            aria-label="자동 넘김"
          >
            <Play size={12} fill={autoPlay ? 'currentColor' : 'none'} />
            <span className="hidden sm:inline">AUTO</span>
          </button>
          <button
            type="button"
            onClick={() => { setAutoPlay(false); setLogOpen(true); }}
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
            onClick={() => { setAutoPlay(false); setStatusOpen(true); }}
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
                        style={{ backgroundColor: currentBeat.speakerColor ?? 'var(--stage-accent)' }}
                      />
                      <span className="truncate text-sm font-bold tracking-wide text-white sm:text-base">
                        {currentBeat.speaker}
                      </span>
                    </>
                  ) : currentBeat?.kind === 'user' ? (
                    <>
                      <span
                        className="h-4 w-[3.5px] shrink-0 rounded-full"
                        style={{ backgroundColor: 'var(--stage-accent)' }}
                      />
                      <span className="truncate text-sm font-bold tracking-wide" style={{ color: 'var(--stage-accent)' }}>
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
              <div className={`stage-dialogue-body ${currentBeat?.kind === 'narration' ? 'is-narration' : ''}`}>
                {sending && !currentBeat && generationProgress ? (
                  <GenerationStatus progress={generationProgress} />
                ) : currentBeat ? (
                  <MessageContent
                    content={currentBeat.text}
                    role={currentBeat.kind === 'user' ? 'user' : 'assistant'}
                    status="complete"
                    showImages={false}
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
                {!isLastBeat && (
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
                aria-label="스테이지 메시지 입력"
                placeholder={
                  currentTurnMeta.canInterrupt
                    ? `현재 컷에서 끼어들어 입력… (전송 시 남은 ${currentTurnMeta.remainingInTurn}컷 생략)`
                    : '메시지 입력…'
                }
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
          aria-label="스테이지 대화 로그"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-2">
              <FileText size={16} className="text-sky-300" />
              <h2 className="text-sm font-semibold text-white">대화 로그 (LOG)</h2>
            </div>
            <button
              type="button"
              onClick={() => setLogOpen(false)}
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
            >
              닫기
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
            <div className="mx-auto flex max-w-[780px] flex-col gap-3">
              {messages.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">아직 대화가 없습니다.</p>
              ) : (
                messages.map((m, index) => {
                  const firstBeatIdx = beats.findIndex(b => b.messageId === m.id);
                  const isCurrentTurn = currentBeat?.messageId === m.id;
                  return (
                    <div key={m.id} className="flex w-full min-w-0 flex-col gap-1.5">
                      {index > 0 && <hr className="border-white/10" />}
                      <div className={`w-full min-w-0 break-words [overflow-wrap:anywhere] px-3.5 py-2.5 text-sm leading-relaxed ${
                        m.role === 'user' ? 'rounded-2xl bg-brand/85 text-white' : 'text-slate-100'
                      }`}>
                        {m.role === 'user' && m.command_name && <p className="mb-1 font-bold text-sky-200">/{m.command_name}</p>}
                        <MessageContent content={m.content} role={m.role} status={m.generation_status} showImages={showImages} />
                      </div>
                      {(firstBeatIdx >= 0 || onDeleteMessage) && (
                        <div className="flex items-center justify-end gap-1.5 px-1">
                          {isCurrentTurn && (
                            <span className="text-[11px] font-medium" style={{ color: 'var(--stage-accent)' }}>
                              현재 위치
                            </span>
                          )}
                          {firstBeatIdx >= 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setAutoPlay(false);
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
        </div>
      )}

      {/* STATUS Popup Overlay — reuses StatusCodeBlock with work's configured style */}
      {statusOpen && parsed.latestStatusBlock && (
        <div
          className="stage-blur-overlay items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="현재 상태창"
          onClick={e => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setStatusOpen(false);
          }}
        >
          <div className="flex max-h-[85dvh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-white/15 bg-black/55 shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-2.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-sky-300">
                <Activity size={14} /> STATUS
              </span>
              <button
                type="button"
                onClick={() => setStatusOpen(false)}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs text-slate-200 hover:bg-white/20"
              >
                닫기
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <StatusCodeBlock style={config.ui.status_style}>
                <code>{parsed.latestStatusBlock}</code>
              </StatusCodeBlock>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
