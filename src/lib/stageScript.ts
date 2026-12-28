import type { Message } from '@/types/db';
import {
  fallbackCharacterImageForName,
  findStageCharacterBySpeaker,
  isValidExternalImageUrl,
  normalizeStageConfig,
  resolveCharacterImageUrl,
  resolveLocationImageUrl,
  STAGE_SPEAKER_PALETTE,
  type StageCharacter,
  type StageCutMode,
  type StageCutsceneCategory,
  type StageWorkConfig,
} from './stageConfig';
import {
  STAGE_CHAR_MOTIONS,
  STAGE_INSTANT_EFFECTS,
  STAGE_PERSISTENT_EFFECTS,
  stripStageDirectives,
  type StageCharMotion,
  type StageDirectiveKind,
  type StageInstantEffect,
  type StagePersistentEffect,
} from './stageDirectives';
import { stripSyncDateTags } from './syncDate';
import { stripThemeDirectives } from './themeDirectives';

export type StageSlotPosition = 'left' | 'center' | 'right';
export type StageSlotDisplayStyle = 'standing' | 'card';

export interface StageSlotCharacter {
  characterId: string;
  name: string;
  emotion: string;
  imageUrl: string;
  displayStyle: StageSlotDisplayStyle;
  color: string;
  scale: number;
  offsetY: number;
  flip: boolean;
  motion: StageCharMotion | null;
  closeup: boolean;
  silhouette: boolean;
  lastSpokenSeq: number;
}

export interface StageBackgroundState {
  locationName: string;
  period: 'day' | 'night' | null;
  imageUrl: string;
  landscapeImageUrl?: string;
  portraitImageUrl?: string;
}

export interface StageCommState {
  characterId: string | null;
  name: string;
  emotion: string;
  imageUrl: string;
  color: string;
}

export interface StageCutsceneState {
  name: string;
  category: StageCutsceneCategory;
  imageUrl: string;
}

export interface StageSceneState {
  background: StageBackgroundState | null;
  slots: Record<StageSlotPosition, StageSlotCharacter | null>;
  comm: StageCommState | null;
  cutscene: StageCutsceneState | null;
  activeSpeakerId: string | null;
  activeSpeakerName: string | null;
  filters: StagePersistentEffect[];
  instantEffects: StageInstantEffect[];
}

export type StageBeatKind = 'narration' | 'dialogue' | 'panel' | 'user';

export interface StageBeat {
  id: string;
  messageId: string;
  beatIndex: number;
  kind: StageBeatKind;
  speaker: string | null;
  speakerColor: string | null;
  characterId: string | null;
  text: string;
  panelTitle?: string;
  /** Exact end offset in message.content for mid-turn interruption truncation. */
  rawEndOffset: number;
  state: StageSceneState;
}

export interface ParsedStageMessage {
  messageId: string;
  beats: StageBeat[];
  statusBlock: string | null;
  endState: StageSceneState;
}

export interface ParsedStageConversation {
  messages: ParsedStageMessage[];
  allBeats: StageBeat[];
  latestStatusBlock: string | null;
  latestState: StageSceneState;
}

export function createInitialSceneState(): StageSceneState {
  return {
    background: null,
    slots: { left: null, center: null, right: null },
    comm: null,
    cutscene: null,
    activeSpeakerId: null,
    activeSpeakerName: null,
    filters: [],
    instantEffects: [],
  };
}

function cloneSceneState(state: StageSceneState): StageSceneState {
  return {
    background: state.background ? { ...state.background } : null,
    slots: {
      left: state.slots.left ? { ...state.slots.left } : null,
      center: state.slots.center ? { ...state.slots.center } : null,
      right: state.slots.right ? { ...state.slots.right } : null,
    },
    comm: state.comm ? { ...state.comm } : null,
    cutscene: state.cutscene ? { ...state.cutscene } : null,
    activeSpeakerId: state.activeSpeakerId,
    activeSpeakerName: state.activeSpeakerName,
    filters: [...state.filters],
    instantEffects: [...state.instantEffects],
  };
}

function clearTransientEffects(state: StageSceneState): void {
  state.instantEffects = [];
  for (const pos of ['left', 'center', 'right'] as const) {
    const slot = state.slots[pos];
    if (slot && (slot.motion === 'hop' || slot.motion === 'shiver' || slot.motion === 'nod')) {
      slot.motion = null;
    }
  }
}

interface CodeFenceSpan {
  start: number;
  end: number;
  lang: string;
  body: string;
  closed: boolean;
}

/** Find all fenced code blocks (```...```) with exact character offsets in content. */
function findCodeFenceSpans(content: string): CodeFenceSpan[] {
  const spans: CodeFenceSpan[] = [];
  const lineRegex = /[^\n]*\n?|$/g;
  let offset = 0;
  let inFence = false;
  let fenceStart = 0;
  let fenceLang = '';
  let bodyStart = 0;

  while (offset < content.length) {
    lineRegex.lastIndex = offset;
    const match = lineRegex.exec(content);
    if (!match || !match[0]) break;
    const rawLine = match[0];
    const lineEnd = offset + rawLine.length;
    const trimmed = rawLine.trim();

    if (!inFence) {
      const open = trimmed.match(/^`{3,}(.*)$/);
      if (open) {
        inFence = true;
        fenceStart = offset;
        fenceLang = open[1].trim();
        bodyStart = lineEnd;
      }
    } else if (/^`{3,}\s*$/.test(trimmed)) {
      const body = content.slice(bodyStart, offset).replace(/\r?\n$/, '');
      spans.push({ start: fenceStart, end: lineEnd, lang: fenceLang, body, closed: true });
      inFence = false;
    }
    offset = lineEnd;
  }

  if (inFence) {
    spans.push({
      start: fenceStart,
      end: content.length,
      lang: fenceLang,
      body: content.slice(bodyStart),
      closed: false,
    });
  }
  return spans;
}

function isOnlyMetaOrWhitespace(text: string): boolean {
  const stripped = stripStageDirectives(stripSyncDateTags(stripThemeDirectives(text)));
  return !stripped.trim();
}

function stripMarkdownImages(text: string): string {
  return text.replace(/!\[[^\]]*\]\([^)\n]+\)/g, '');
}

function stripOuterQuotes(text: string): string {
  const trimmed = text.trim();
  const pairs: [string, string][] = [
    ['"', '"'],
    ['“', '”'],
    ['「', '」'],
    ['『', '』'],
  ];
  for (const [open, close] of pairs) {
    if (trimmed.length >= 2 && trimmed.startsWith(open) && trimmed.endsWith(close)) {
      const inner = trimmed.slice(1, -1);
      // Only strip if the opening quote doesn't close prematurely inside.
      if (!inner.includes(close)) return inner.trim();
    }
  }
  return trimmed;
}

function fallbackColorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return STAGE_SPEAKER_PALETTE[hash % STAGE_SPEAKER_PALETTE.length];
}

function normalizePosition(raw: string | undefined): StageSlotPosition | null {
  const key = (raw ?? '').trim().toLowerCase();
  if (key === 'left' || key === '좌' || key === '왼쪽') return 'left';
  if (key === 'center' || key === 'mid' || key === 'middle' || key === '중앙' || key === '가운데') return 'center';
  if (key === 'right' || key === '우' || key === '오른쪽') return 'right';
  return null;
}

function normalizePeriod(raw: string | undefined): 'day' | 'night' | null {
  const key = (raw ?? '').trim().toLowerCase();
  if (key === 'day' || key === '낮') return 'day';
  if (key === 'night' || key === '밤') return 'night';
  return null;
}

function makeSlotCharacter(
  character: StageCharacter | null,
  fallbackName: string,
  emotion: string,
  motion: StageCharMotion | null,
  seq: number,
  prevSlot?: StageSlotCharacter | null,
  overrideCardUrl?: string | null,
): StageSlotCharacter {
  const name = character?.name.trim() || character?.aliases?.find(a => a.trim())?.trim() || character?.full_name.trim() || fallbackName;
  const resolvedEmotion = emotion.trim() || prevSlot?.emotion || '기본';
  const registeredUrl = character ? resolveCharacterImageUrl(character, resolvedEmotion) : '';

  let imageUrl = registeredUrl;
  let displayStyle: StageSlotDisplayStyle = 'standing';
  if (!imageUrl) {
    if (overrideCardUrl && isValidExternalImageUrl(overrideCardUrl)) {
      imageUrl = overrideCardUrl.trim();
      displayStyle = 'card';
    } else if (prevSlot?.displayStyle === 'card' && prevSlot.imageUrl) {
      imageUrl = prevSlot.imageUrl;
      displayStyle = 'card';
    } else {
      imageUrl = fallbackCharacterImageForName(name);
      displayStyle = 'standing';
    }
  }

  const baseFlip = character?.flip === true;
  const flip = motion === 'flip' ? !baseFlip : (prevSlot ? prevSlot.flip : baseFlip);
  const closeup = motion === 'closeup' ? true : (motion && motion !== 'flip') ? false : (prevSlot?.closeup ?? false);
  const silhouette = motion === 'silhouette' ? true : (motion && motion !== 'flip') ? false : (prevSlot?.silhouette ?? false);
  return {
    characterId: character?.id ?? `ad-hoc:${name.toLowerCase()}`,
    name,
    emotion: resolvedEmotion,
    imageUrl,
    displayStyle,
    color: character?.color ?? prevSlot?.color ?? fallbackColorForName(name),
    scale: character?.scale ?? 100,
    offsetY: character?.offset_y ?? 0,
    flip,
    motion: motion === 'flip' ? null : motion,
    closeup,
    silhouette,
    lastSpokenSeq: seq,
  };
}

function findSlotOfCharacter(
  slots: StageSceneState['slots'],
  characterId: string,
): StageSlotPosition | null {
  for (const pos of ['left', 'center', 'right'] as const) {
    if (slots[pos]?.characterId === characterId) return pos;
  }
  return null;
}

function removeCharacterFromSlots(slots: StageSceneState['slots'], characterId: string): void {
  for (const pos of ['left', 'center', 'right'] as const) {
    if (slots[pos]?.characterId === characterId) slots[pos] = null;
  }
}

function autoPlaceSpeaker(
  state: StageSceneState,
  character: StageCharacter | null,
  speakerName: string,
  seq: number,
  cardFallbackUrl?: string | null,
): void {
  const characterId = character?.id ?? `ad-hoc:${speakerName.toLowerCase()}`;
  // Don't duplicate onto standing stage if currently displayed in the comm inset.
  if (state.comm?.characterId === characterId) return;

  const existingPos = findSlotOfCharacter(state.slots, characterId);
  if (existingPos) {
    const existing = state.slots[existingPos]!;
    existing.lastSpokenSeq = seq;
    // Update square card portrait if an unregistered speaker has a new inline image above this line.
    const hasRegisteredImg = !!character && !!resolveCharacterImageUrl(character, existing.emotion);
    if (!hasRegisteredImg && cardFallbackUrl && isValidExternalImageUrl(cardFallbackUrl)) {
      existing.imageUrl = cardFallbackUrl.trim();
      existing.displayStyle = 'card';
    }
    return;
  }

  const slot = makeSlotCharacter(character, speakerName, '기본', null, seq, null, cardFallbackUrl);
  const { left, center, right } = state.slots;

  if (!left && !center && !right) {
    state.slots.center = slot;
    return;
  }
  if (!left && center && !right) {
    // Smooth 1 -> 2 person staging: shift first speaker to left, place new speaker on right.
    state.slots.left = center;
    state.slots.center = null;
    state.slots.right = slot;
    return;
  }
  if (!left) { state.slots.left = slot; return; }
  if (!right) { state.slots.right = slot; return; }
  if (!center) { state.slots.center = slot; return; }

  // All 3 full: replace least recently spoken slot.
  const oldest = (['left', 'center', 'right'] as const).reduce((acc, pos) =>
    (state.slots[pos]!.lastSpokenSeq < state.slots[acc]!.lastSpokenSeq ? pos : acc),
  'left' as StageSlotPosition);
  state.slots[oldest] = slot;
}

function applyDirective(
  state: StageSceneState,
  kind: StageDirectiveKind,
  rawValue: string,
  config: StageWorkConfig,
  seq: number,
): boolean {
  const value = rawValue.trim();
  if (!value) return false;
  const lower = value.toLowerCase();

  if (kind === 'bg') {
    if (lower === 'keep') return false;
    if (lower === 'off' || lower === 'none' || lower === 'clear') {
      state.background = null;
      return false;
    }
    const lastColon = value.lastIndexOf(':');
    let locName = value;
    let period: 'day' | 'night' | null = null;
    if (lastColon > 0) {
      const maybePeriod = normalizePeriod(value.slice(lastColon + 1));
      if (maybePeriod) {
        locName = value.slice(0, lastColon).trim();
        period = maybePeriod;
      }
    }
    const matched = config.locations.find(
      loc => loc.name.trim().toLowerCase() === locName.toLowerCase(),
    );
    const pickPeriod = (day: string, night: string) =>
      period === 'night' ? (night.trim() || day.trim()) : (day.trim() || night.trim());
    const landscapeImageUrl = matched ? pickPeriod(matched.day_image_url, matched.night_image_url) : '';
    const portraitImageUrl = matched ? pickPeriod(matched.day_portrait_url, matched.night_portrait_url) : '';
    state.background = {
      locationName: matched?.name.trim() || locName,
      period,
      imageUrl: matched ? resolveLocationImageUrl(matched, period) : '',
      landscapeImageUrl,
      portraitImageUrl,
    };
    return false;
  }

  if (kind === 'cg') {
    if (lower === 'off' || lower === 'none' || lower === 'clear') {
      state.cutscene = null;
      return false;
    }
    const matched = config.cutscenes.find(
      cg => cg.name.trim().toLowerCase() === lower,
    );
    state.cutscene = {
      name: matched?.name.trim() || value,
      category: matched?.category ?? 'event',
      imageUrl: matched?.image_url.trim() ?? '',
    };
    return false;
  }

  if (kind === 'comm') {
    if (lower === 'off' || lower === 'none' || lower === 'clear') {
      state.comm = null;
      return false;
    }
    const [charPart, emotionPart = '기본'] = value.split(':').map(s => s.trim());
    const matched = findStageCharacterBySpeaker(config.characters, charPart);
    const name = matched?.name.trim() || matched?.aliases?.find(a => a.trim())?.trim() || matched?.full_name.trim() || charPart;
    state.comm = {
      characterId: matched?.id ?? `ad-hoc:${name.toLowerCase()}`,
      name,
      emotion: emotionPart || '기본',
      imageUrl: matched ? resolveCharacterImageUrl(matched, emotionPart) : '',
      color: matched?.color ?? fallbackColorForName(name),
    };
    return false;
  }

  if (kind === 'fx') {
    if (lower === 'clear' || lower === 'off' || lower === 'none') {
      state.filters = [];
      state.instantEffects = [];
      return false;
    }
    const tokens = value.split(/[,\s]+/).map(t => t.trim().toLowerCase()).filter(Boolean);
    for (const token of tokens) {
      if ((STAGE_INSTANT_EFFECTS as readonly string[]).includes(token)) {
        const eff = token as StageInstantEffect;
        if (!state.instantEffects.includes(eff)) state.instantEffects.push(eff);
      } else if ((STAGE_PERSISTENT_EFFECTS as readonly string[]).includes(token)) {
        const eff = token as StagePersistentEffect;
        if (!state.filters.includes(eff)) state.filters.push(eff);
      }
    }
    return false;
  }

  if (kind === 'char') {
    if (lower === 'off' || lower === 'none' || lower === 'clear') {
      state.slots = { left: null, center: null, right: null };
      return true;
    }
    const entries = value.split(',').map(s => s.trim()).filter(Boolean);
    for (const entry of entries) {
      // Syntax: 이름[:감정][@위치[:동작]]
      const atIdx = entry.indexOf('@');
      const leftPart = atIdx >= 0 ? entry.slice(0, atIdx).trim() : entry;
      const rightPart = atIdx >= 0 ? entry.slice(atIdx + 1).trim() : '';

      const leftTokens = leftPart.split(':').map(s => s.trim()).filter(Boolean);
      const charName = leftTokens[0] ?? '';
      if (!charName) continue;

      let emotion = '기본';
      let motion: StageCharMotion | null = null;
      let isOff = false;

      for (const tok of leftTokens.slice(1)) {
        const tl = tok.toLowerCase();
        if (tl === 'off' || tl === 'exit' || tl === 'none') {
          isOff = true;
        } else if ((STAGE_CHAR_MOTIONS as readonly string[]).includes(tl)) {
          motion = tl as StageCharMotion;
        } else {
          emotion = tok;
        }
      }

      let explicitPos: StageSlotPosition | null = null;
      if (rightPart) {
        const rightTokens = rightPart.split(':').map(s => s.trim()).filter(Boolean);
        for (const tok of rightTokens) {
          const tl = tok.toLowerCase();
          if (tl === 'off' || tl === 'exit' || tl === 'none') {
            isOff = true;
          } else if ((STAGE_CHAR_MOTIONS as readonly string[]).includes(tl)) {
            motion = tl as StageCharMotion;
          } else {
            const pos = normalizePosition(tok);
            if (pos) explicitPos = pos;
          }
        }
      }

      const matched = findStageCharacterBySpeaker(config.characters, charName);
      const charId = matched?.id ?? `ad-hoc:${charName.toLowerCase()}`;

      if (isOff) {
        removeCharacterFromSlots(state.slots, charId);
        continue;
      }

      const existingPos = findSlotOfCharacter(state.slots, charId);
      const prevSlot = existingPos ? state.slots[existingPos] : null;
      const nextSlot = makeSlotCharacter(matched, charName, emotion, motion, seq, prevSlot);

      if (explicitPos) {
        if (existingPos && existingPos !== explicitPos) {
          state.slots[existingPos] = null;
        }
        state.slots[explicitPos] = nextSlot;
      } else if (existingPos) {
        state.slots[existingPos] = nextSlot;
      } else if (!state.slots.left && !state.slots.center && !state.slots.right) {
        state.slots.center = nextSlot;
      } else if (!state.slots.left && state.slots.center && !state.slots.right) {
        state.slots.left = state.slots.center;
        state.slots.center = null;
        state.slots.right = nextSlot;
      } else if (!state.slots.right) {
        state.slots.right = nextSlot;
      } else if (!state.slots.left) {
        state.slots.left = nextSlot;
      } else {
        state.slots.center = nextSlot;
      }
    }
    return true;
  }

  return false;
}

interface DialogueMatch {
  speaker: string;
  body: string;
}

/** Detect `**이름** | "대사"` (supports |, │, ｜) or registered-character `이름 | "대사"` / `이름: "대사"`. */
function matchDialogueLine(line: string, characters: readonly StageCharacter[]): DialogueMatch | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // 1. Standard Inuchat format: **이름** | 대사  (supports |, │, ｜)
  const boldPipe = trimmed.match(/^\*\*([^*\n]{1,40})\*\*\s*[|│｜]\s*(.+)$/);
  if (boldPipe) {
    const speaker = boldPipe[1].trim();
    const body = stripOuterQuotes(boldPipe[2]);
    if (speaker && body) return { speaker, body };
  }

  // 2. Unbolded pipe format: 이름 | "대사" (when quoted OR speaker is a registered character)
  const plainPipe = trimmed.match(/^([^*\n:|│｜]{1,32})\s*[|│｜]\s*(.+)$/);
  if (plainPipe) {
    const speaker = plainPipe[1].trim();
    const rawBody = plainPipe[2].trim();
    const isQuoted = /^["“「『]/.test(rawBody);
    const knownChar = findStageCharacterBySpeaker(characters, speaker);
    if (speaker && rawBody && (isQuoted || knownChar)) {
      return { speaker, body: stripOuterQuotes(rawBody) };
    }
  }

  // 3. Colon dialogue format: 이름: "대사" (must start with a quote so narration colons aren't misread)
  const colonQuote = trimmed.match(/^(?:\*\*)?([가-힣a-zA-Z0-9_\s·]{1,28})(?:\*\*)?\s*:\s*(["“「『].+)$/);
  if (colonQuote) {
    const speaker = colonQuote[1].trim();
    const body = stripOuterQuotes(colonQuote[2]);
    if (speaker && body) return { speaker, body };
  }

  return null;
}

/** Split text into sentences cleanly while preserving quotes, ellipses, and balanced italic wrappers. */
export function splitIntoSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Preserve outer italic wrapper (*...*) across split chunks so each beat renders cleanly.
  const fullyItalic =
    trimmed.length > 2 &&
    trimmed.startsWith('*') &&
    trimmed.endsWith('*') &&
    !trimmed.startsWith('**') &&
    !trimmed.slice(1, -1).includes('*');
  const inner = fullyItalic ? trimmed.slice(1, -1).trim() : trimmed;

  const chunks: string[] = [];
  let start = 0;
  let i = 0;
  while (i < inner.length) {
    const ch = inner[i];
    const isTerminator = ch === '.' || ch === '?' || ch === '!' || ch === '。' || ch === '？' || ch === '！';
    if (isTerminator) {
      // Skip decimal numbers like 3.14
      if (ch === '.' && i > 0 && /\d/.test(inner[i - 1]) && /\d/.test(inner[i + 1] ?? '')) {
        i++;
        continue;
      }
      // Consume repeated punctuation like ..., ?!, !!, ……
      let end = i + 1;
      while (end < inner.length && /[.?!。？！…~]/.test(inner[end])) end++;
      // Attach immediate closing quotes / brackets / markdown markers
      while (end < inner.length && /["”’'」』)\]*]/.test(inner[end])) end++;

      const nextChar = inner[end];
      if (end >= inner.length || /\s/.test(nextChar)) {
        const piece = inner.slice(start, end).trim();
        if (piece) chunks.push(fullyItalic ? `*${piece}*` : piece);
        while (end < inner.length && /\s/.test(inner[end])) end++;
        start = end;
        i = end;
        continue;
      }
    }
    i++;
  }

  const tail = inner.slice(start).trim();
  if (tail) chunks.push(fullyItalic ? `*${tail}*` : tail);

  return chunks.length ? chunks : [trimmed];
}

/** Split overly long paragraph beats (> maxChars) at sentence boundaries so dialogue boxes stay readable. */
function splitLongParagraph(text: string, maxChars = 240): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return [trimmed];
  const sentences = splitIntoSentences(trimmed);
  if (sentences.length <= 1) return [trimmed];

  const grouped: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (!current) {
      current = sentence;
    } else if (current.length + 1 + sentence.length <= maxChars) {
      // Merge cleanly when both chunks are italic-wrapped.
      if (current.endsWith('*') && !current.endsWith('**') && sentence.startsWith('*') && !sentence.startsWith('**')) {
        current = `${current.slice(0, -1)} ${sentence.slice(1)}`;
      } else {
        current = `${current} ${sentence}`;
      }
    } else {
      grouped.push(current);
      current = sentence;
    }
  }
  if (current) grouped.push(current);
  return grouped;
}

const DIRECTIVE_INLINE_REGEX = /\{\{(bg|char|comm|cg|fx)::([^{}]*)\}\}/gi;

function extractAndApplyDirectives(
  rawLine: string,
  state: StageSceneState,
  config: StageWorkConfig,
  seq: number,
  streaming: boolean,
): { cleaned: string; hadDirective: boolean; hadCharDirective: boolean } {
  let hadDirective = false;
  let hadCharDirective = false;
  DIRECTIVE_INLINE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DIRECTIVE_INLINE_REGEX.exec(rawLine)) !== null) {
    hadDirective = true;
    const kind = match[1].toLowerCase() as StageDirectiveKind;
    if (applyDirective(state, kind, match[2], config, seq)) {
      hadCharDirective = true;
    }
  }
  const withoutStage = stripStageDirectives(rawLine, streaming);
  const withoutSystem = stripSyncDateTags(stripThemeDirectives(withoutStage, streaming), streaming);
  const withoutImages = stripMarkdownImages(withoutSystem);
  return { cleaned: withoutImages.trim(), hadDirective, hadCharDirective };
}

/**
 * Parse a single assistant (or user) message into sequential StageBeat cuts.
 */
export function parseStageMessage(
  message: Pick<Message, 'id' | 'role' | 'content' | 'generation_status'>,
  rawConfig: StageWorkConfig | null | undefined,
  options?: {
    cutMode?: StageCutMode;
    initialState?: StageSceneState;
    streaming?: boolean;
  },
): ParsedStageMessage {
  const config = normalizeStageConfig(rawConfig);
  const cutMode = options?.cutMode ?? config.default_cut_mode;
  const streaming = options?.streaming ?? message.generation_status === 'streaming';
  const state = options?.initialState ? cloneSceneState(options.initialState) : createInitialSceneState();
  clearTransientEffects(state);

  if (message.role === 'user') {
    const cleanText = stripStageDirectives(stripSyncDateTags(stripThemeDirectives(message.content))).trim();
    const beats: StageBeat[] = cleanText
      ? [{
          id: `${message.id}:0`,
          messageId: message.id,
          beatIndex: 0,
          kind: 'user',
          speaker: null,
          speakerColor: null,
          characterId: null,
          text: cleanText,
          rawEndOffset: message.content.length,
          state: cloneSceneState(state),
        }]
      : [];
    return { messageId: message.id, beats, statusBlock: null, endState: state };
  }

  const content = message.content;
  const fences = findCodeFenceSpans(content);

  // Determine whether the last fenced code block is a trailing Status Window.
  let statusBlock: string | null = null;
  let parseLimit = content.length;
  let activeFences = fences;

  if (fences.length > 0) {
    const lastFence = fences[fences.length - 1];
    const afterLast = content.slice(lastFence.end);
    const beforeLast = content.slice(0, lastFence.start);
    const hasStoryBefore = !isOnlyMetaOrWhitespace(stripMarkdownImages(beforeLast));

    if (isOnlyMetaOrWhitespace(afterLast) && hasStoryBefore) {
      if (lastFence.closed) {
        statusBlock = lastFence.body.trim() || null;
      }
      // Whether closed or still streaming at the tail, exclude trailing status block from dialogue beats.
      parseLimit = lastFence.start;
      activeFences = fences.slice(0, -1);
    }
  }

  // Build alternating segments of plain text and mid-response code panels up to parseLimit.
  type Segment =
    | { type: 'text'; start: number; end: number }
    | { type: 'panel'; span: CodeFenceSpan };
  const segments: Segment[] = [];
  let cursor = 0;
  for (const span of activeFences) {
    if (span.start > cursor) segments.push({ type: 'text', start: cursor, end: span.start });
    if (span.closed || !streaming) {
      segments.push({ type: 'panel', span });
    }
    cursor = span.end;
  }
  if (cursor < parseLimit) segments.push({ type: 'text', start: cursor, end: parseLimit });

  const beats: StageBeat[] = [];
  let seq = 1;
  let explicitCharSinceLastBeat = false;
  let pendingInlineImageUrl: string | null = null;

  const pushBeat = (
    kind: StageBeatKind,
    text: string,
    rawEndOffset: number,
    meta?: { speaker?: string | null; panelTitle?: string; cardFallbackUrl?: string | null },
  ) => {
    const clean = text.trim();
    if (!clean) return;

    let speaker = meta?.speaker ?? null;
    let speakerColor: string | null = null;
    let characterId: string | null = null;

    if (kind === 'dialogue' && speaker) {
      const matched = findStageCharacterBySpeaker(config.characters, speaker);
      if (matched) {
        characterId = matched.id;
        speakerColor = matched.color;
      } else {
        characterId = `ad-hoc:${speaker.toLowerCase()}`;
        speakerColor = fallbackColorForName(speaker);
      }
      if (!explicitCharSinceLastBeat) {
        autoPlaceSpeaker(state, matched, speaker, seq, meta?.cardFallbackUrl ?? null);
      }
      state.activeSpeakerId = characterId;
      state.activeSpeakerName = speaker;
    } else {
      state.activeSpeakerId = null;
      state.activeSpeakerName = null;
    }

    beats.push({
      id: `${message.id}:${beats.length}`,
      messageId: message.id,
      beatIndex: beats.length,
      kind,
      speaker,
      speakerColor,
      characterId,
      text: clean,
      ...(meta?.panelTitle ? { panelTitle: meta.panelTitle } : {}),
      rawEndOffset,
      state: cloneSceneState(state),
    });

    seq += 1;
    explicitCharSinceLastBeat = false;
    clearTransientEffects(state);
  };

  const emitTextChunks = (
    kind: 'narration' | 'dialogue',
    text: string,
    blockRawStart: number,
    blockRawEnd: number,
    speaker?: string | null,
    cardFallbackUrl?: string | null,
  ) => {
    const chunks = cutMode === 'sentence' ? splitIntoSentences(text) : splitLongParagraph(text);
    if (chunks.length === 1) {
      pushBeat(kind, chunks[0], blockRawEnd, { speaker, cardFallbackUrl });
      return;
    }
    let searchFrom = blockRawStart;
    for (let idx = 0; idx < chunks.length; idx++) {
      const chunk = chunks[idx];
      let endOffset = blockRawEnd;
      if (idx < chunks.length - 1) {
        const probe = chunk.replace(/^\*+|\*+$/g, '').trim();
        const anchor = probe.slice(-Math.min(18, probe.length));
        const foundAt = anchor ? content.indexOf(anchor, searchFrom) : -1;
        if (foundAt >= 0 && foundAt + anchor.length <= blockRawEnd) {
          endOffset = foundAt + anchor.length;
          // Advance past any immediate closing quote or asterisk in raw content.
          while (endOffset < blockRawEnd && /["”’'」』)\]*]/.test(content[endOffset])) endOffset++;
          searchFrom = endOffset;
        }
      }
      pushBeat(kind, chunk, endOffset, { speaker, cardFallbackUrl: idx === 0 ? cardFallbackUrl : null });
    }
  };

  for (const segment of segments) {
    if (segment.type === 'panel') {
      pendingInlineImageUrl = null;
      pushBeat('panel', segment.span.body, segment.span.end, {
        panelTitle: segment.span.lang || undefined,
      });
      continue;
    }

    // Walk line-by-line within this text segment with exact offsets into `content`.
    const segText = content.slice(segment.start, segment.end);
    const lineRegex = /[^\n]*\n?/g;
    let relOffset = 0;
    let pendingLines: string[] = [];
    let pendingStart = segment.start;
    let pendingEnd = segment.start;

    const flushPendingNarration = () => {
      if (!pendingLines.length) return;
      const joined = pendingLines.join('\n').trim();
      if (joined) emitTextChunks('narration', joined, pendingStart, pendingEnd);
      pendingLines = [];
    };

    while (relOffset < segText.length) {
      lineRegex.lastIndex = relOffset;
      const match = lineRegex.exec(segText);
      if (!match || !match[0]) break;
      const rawLine = match[0];
      const absStart = segment.start + relOffset;
      const absEnd = absStart + rawLine.length;
      relOffset += rawLine.length;

      if (!rawLine.trim()) {
        flushPendingNarration();
        pendingInlineImageUrl = null;
        continue;
      }

      const inlineImgMatch = rawLine.match(/!\[[^\]]*\]\(([^)\n]+)\)/);
      if (inlineImgMatch?.[1] && isValidExternalImageUrl(inlineImgMatch[1].trim())) {
        pendingInlineImageUrl = inlineImgMatch[1].trim();
      }

      const { cleaned, hadDirective, hadCharDirective } = extractAndApplyDirectives(
        rawLine,
        state,
        config,
        seq,
        streaming,
      );
      if (hadCharDirective) explicitCharSinceLastBeat = true;

      if (!cleaned) {
        if (hadDirective) {
          flushPendingNarration();
        }
        continue;
      }

      const dialogue = matchDialogueLine(cleaned, config.characters);
      if (dialogue) {
        flushPendingNarration();
        const cardUrl = pendingInlineImageUrl;
        pendingInlineImageUrl = null;
        emitTextChunks('dialogue', dialogue.body, absStart, absEnd, dialogue.speaker, cardUrl);
      } else {
        pendingInlineImageUrl = null;
        if (!pendingLines.length) pendingStart = absStart;
        pendingLines.push(cleaned);
        pendingEnd = absEnd;
      }
    }

    flushPendingNarration();
  }

  return { messageId: message.id, beats, statusBlock, endState: state };
}

/** Parse a full active conversation in turn order so scene state and status carry forward seamlessly. */
export function parseStageConversation(
  messages: readonly Pick<Message, 'id' | 'role' | 'content' | 'generation_status' | 'is_hidden' | 'is_active_variant'>[],
  rawConfig: StageWorkConfig | null | undefined,
  cutMode?: StageCutMode,
): ParsedStageConversation {
  const config = normalizeStageConfig(rawConfig);
  const resolvedCutMode = cutMode ?? config.default_cut_mode;
  let state = createInitialSceneState();
  let latestStatusBlock: string | null = null;
  const parsedMessages: ParsedStageMessage[] = [];
  const allBeats: StageBeat[] = [];

  for (const message of messages) {
    if (message.is_hidden || message.is_active_variant === false) continue;
    if (message.role !== 'user' && message.role !== 'assistant') continue;
    const parsed = parseStageMessage(message, config, {
      cutMode: resolvedCutMode,
      initialState: state,
      streaming: message.generation_status === 'streaming',
    });
    parsedMessages.push(parsed);
    allBeats.push(...parsed.beats);
    state = parsed.endState;
    if (parsed.statusBlock) latestStatusBlock = parsed.statusBlock;
  }

  return {
    messages: parsedMessages,
    allBeats,
    latestStatusBlock,
    latestState: state,
  };
}

/**
 * Truncate raw message content cleanly at the end of a specific beat for mid-turn interruption.
 * Preserves everything up to that beat (including earlier directives) and drops unread beats & trailing status.
 */
export function truncateContentAtBeat(rawContent: string, rawEndOffset: number): string {
  const clamped = Math.max(0, Math.min(rawContent.length, rawEndOffset));
  return rawContent.slice(0, clamped).replace(/[ \t]+\n/g, '\n').trimEnd();
}
