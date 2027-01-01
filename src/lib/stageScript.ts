import type { Message } from '@/types/db';
import {
  fallbackCharacterImageForName,
  findEmotionSlotByLegacyCode,
  findStageCharacterBySpeaker,
  getDefaultLocation,
  isValidExternalImageUrl,
  normalizePersonaStageImage,
  normalizeStageConfig,
  parseLegacyImageUrl,
  resolveCharacterImageUrl,
  resolveCharacterScale,
  resolveLocationImageUrl,
  clampStageLayerPriority,
  shouldAutoFlipForPosition,
  STAGE_SPEAKER_PALETTE,
  STAGE_THEME_COLOR,
  type PersonaStageImageConfig,
  type StageCharacter,
  type StageCharacterFacing,
  type StageCharacterResolutionContext,
  type StageCutMode,
  type StageCutsceneCategory,
  type StageLocation,
  type StageWorkConfig,
} from './stageConfig';
import {
  normalizeStageEmote,
  STAGE_CHAR_MOTIONS,
  STAGE_INSTANT_EFFECTS,
  STAGE_PERSISTENT_EFFECTS,
  stripStageDirectives,
  type StageCharMotion,
  type StageDirectiveKind,
  type StageEmote,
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
  edgeOffset: number;
  syncOrientation: boolean;
  portraitScale: number;
  portraitOffsetY: number;
  portraitEdgeOffset: number;
  layerPriority: number;
  bottomFade: boolean;
  leftFade: number;
  rightFade: number;
  flip: boolean;
  autoFlip: boolean;
  facing: StageCharacterFacing;
  manualFlip: boolean;
  motion: StageCharMotion | null;
  emote?: StageEmote | null;
  emoteOffsetX: number;
  emoteOffsetY: number;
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
  cards: Record<'left' | 'right', StageSlotCharacter | null>;
  // Fallback banners from earlier turns, hidden until their character
  // appears again (so the banner image is not lost between turns).
  rememberedCards?: Record<'left' | 'right', StageSlotCharacter | null>;
  // Standings from earlier turns, hidden until their character appears
  // again (dialogue or explicit placement), restored to their old side.
  rememberedSlots?: Record<'left' | 'right', StageSlotCharacter | null>;
  comm: StageCommState | null;
  cutscene: StageCutsceneState | null;
  activeSpeakerId: string | null;
  activeSpeakerName: string | null;
  filters: StagePersistentEffect[];
  instantEffects: StageInstantEffect[];
  affinities: Record<string, string>;
  pendingEmotes: Record<string, StageEmote>;
  // State/effect modifiers from {{char::...}} for a character who has not
  // spoken yet this turn. Applied when dialogue auto-places them; discarded
  // at the next message so a silent character is never summoned by a tag.
  pendingCharModifiers?: Record<string, StagePendingCharModifier>;
}

export interface StagePendingCharModifier {
  emotion?: string;
  motion?: StageCharMotion | null;
  clear?: boolean;
}

export type StageBeatKind = 'narration' | 'dialogue' | 'panel' | 'user';

export interface StageBeat {
  id: string;
  messageId: string;
  beatIndex: number;
  kind: StageBeatKind;
  speaker: string | null;
  speakerColor: string | null;
  speakerAffinity?: string | null;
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

export function buildLocationBackground(
  location: StageLocation,
  period: 'day' | 'night' | null,
): StageBackgroundState {
  const effectivePeriod = location.single_period ? null : period;
  const pickPeriod = (day: string, night: string) =>
    location.single_period
      ? (day.trim() || night.trim())
      : effectivePeriod === 'night'
        ? (night.trim() || day.trim())
        : (day.trim() || night.trim());
  return {
    locationName: location.name.trim(),
    period: effectivePeriod,
    imageUrl: resolveLocationImageUrl(location, effectivePeriod),
    landscapeImageUrl: pickPeriod(location.day_image_url, location.night_image_url),
    portraitImageUrl: pickPeriod(location.day_portrait_url, location.night_portrait_url),
  };
}

export function createInitialSceneState(config?: StageWorkConfig | null): StageSceneState {
  const defaultLocation = config ? getDefaultLocation(config.locations) : null;
  return {
    background: defaultLocation ? buildLocationBackground(defaultLocation, null) : null,
    slots: { left: null, center: null, right: null },
    cards: { left: null, right: null },
    rememberedCards: { left: null, right: null },
    rememberedSlots: { left: null, right: null },
    comm: null,
    cutscene: null,
    activeSpeakerId: null,
    activeSpeakerName: null,
    filters: [],
    instantEffects: [],
    affinities: {},
    pendingEmotes: {},
    pendingCharModifiers: {},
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
    cards: {
      left: state.cards?.left ? { ...state.cards.left } : null,
      right: state.cards?.right ? { ...state.cards.right } : null,
    },
    rememberedCards: {
      left: state.rememberedCards?.left ? { ...state.rememberedCards.left } : null,
      right: state.rememberedCards?.right ? { ...state.rememberedCards.right } : null,
    },
    rememberedSlots: {
      left: state.rememberedSlots?.left ? { ...state.rememberedSlots.left } : null,
      right: state.rememberedSlots?.right ? { ...state.rememberedSlots.right } : null,
    },
    comm: state.comm ? { ...state.comm } : null,
    cutscene: state.cutscene ? { ...state.cutscene } : null,
    activeSpeakerId: state.activeSpeakerId,
    activeSpeakerName: state.activeSpeakerName,
    filters: [...state.filters],
    instantEffects: [...state.instantEffects],
    affinities: { ...state.affinities },
    pendingEmotes: { ...state.pendingEmotes },
    pendingCharModifiers: Object.fromEntries(
      Object.entries(state.pendingCharModifiers ?? {}).map(([id, mod]) => [id, { ...mod }]),
    ),
  };
}

function clearTransientEffects(state: StageSceneState): void {
  state.instantEffects = [];
  state.pendingEmotes = {};
  for (const pos of ['left', 'center', 'right'] as const) {
    const slot = state.slots[pos];
    if (!slot) continue;
    if (slot.motion === 'hop' || slot.motion === 'shiver' || slot.motion === 'nod') {
      slot.motion = null;
    }
    if (slot.emote) {
      slot.emote = null;
    }
  }
  for (const side of ['left', 'right'] as const) {
    const card = state.cards[side];
    if (!card) continue;
    if (card.motion === 'hop' || card.motion === 'shiver' || card.motion === 'nod') {
      card.motion = null;
    }
    if (card.emote) {
      card.emote = null;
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

function normalizePeriod(raw: string | undefined): 'day' | 'night' | null {
  const key = (raw ?? '').trim().toLowerCase();
  if (key === 'day' || key === '낮') return 'day';
  if (key === 'night' || key === '밤') return 'night';
  return null;
}

export type StagePreviewSides = Record<'left' | 'right', string | null>;

export function toggleStagePreviewSide(
  sides: StagePreviewSides,
  side: keyof StagePreviewSides,
  id: string,
): StagePreviewSides {
  const other = side === 'left' ? 'right' : 'left';
  if (sides[side] === id) return { ...sides, [side]: null };
  // Moving a character across an occupied stage swaps the two positions.
  if (sides[other] === id) return { left: sides.right, right: sides.left };
  return { ...sides, [side]: id };
}

export function buildStagePreviewSlot(
  character: StageCharacter,
  context?: StageCharacterResolutionContext | null,
): StageSlotCharacter {
  return makeSlotCharacter(character, '인물', '기본', null, 0, null, null, context);
}

function makeSlotCharacter(
  character: StageCharacter | null,
  fallbackName: string,
  emotion: string,
  motion: StageCharMotion | null,
  seq: number,
  prevSlot?: StageSlotCharacter | null,
  overrideCardUrl?: string | null,
  context?: StageCharacterResolutionContext | null,
): StageSlotCharacter {
  const name = character?.name.trim() || character?.aliases?.find(a => a.trim())?.trim() || character?.full_name.trim() || fallbackName;
  const resolvedEmotion = emotion.trim() || prevSlot?.emotion || '기본';
  const registeredUrl = character ? resolveCharacterImageUrl(character, resolvedEmotion, context) : '';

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

  const autoFlip = character?.auto_flip === true;
  const facing: StageCharacterFacing = character?.facing === 'left' ? 'left' : 'right';
  const baseManualFlip = !autoFlip && character?.flip === true;
  const prevManual = prevSlot ? prevSlot.manualFlip : baseManualFlip;
  const manualFlip = motion === 'flip' ? !prevManual : prevManual;
  const closeup = motion === 'closeup' ? true : (motion && motion !== 'flip') ? false : (prevSlot?.closeup ?? false);
  const silhouette = motion === 'silhouette' ? true : (motion && motion !== 'flip') ? false : (prevSlot?.silhouette ?? false);
  return {
    characterId: character?.id ?? `ad-hoc:${name.toLowerCase()}`,
    name,
    emotion: resolvedEmotion,
    imageUrl,
    displayStyle,
    color: character?.color ?? prevSlot?.color ?? fallbackColorForName(name),
    scale: character ? resolveCharacterScale(character, resolvedEmotion, context) : 100,
    offsetY: character?.offset_y ?? 0,
    edgeOffset: character?.edge_offset ?? 0,
    syncOrientation: character?.sync_orientation !== false,
    portraitScale: character
      ? (character.sync_orientation === false
          ? resolveCharacterScale({ ...character, scale: character.portrait_scale ?? character.scale }, resolvedEmotion, context)
          : resolveCharacterScale(character, resolvedEmotion, context))
      : 100,
    portraitOffsetY: character?.sync_orientation === false
      ? (character.portrait_offset_y ?? character.offset_y ?? 0)
      : (character?.offset_y ?? 0),
    portraitEdgeOffset: character?.sync_orientation === false
      ? (character.portrait_edge_offset ?? character.edge_offset ?? 0)
      : (character?.edge_offset ?? 0),
    layerPriority: clampStageLayerPriority(character?.layer_priority),
    bottomFade: character?.bottom_fade !== false,
    leftFade: character?.left_fade ?? 0,
    rightFade: character?.right_fade ?? 0,
    flip: manualFlip,
    autoFlip,
    facing,
    manualFlip,
    motion: motion === 'flip' ? null : motion,
    emoteOffsetX: character?.emote_offset_x ?? 0,
    emoteOffsetY: character?.emote_offset_y ?? 0,
    closeup,
    silhouette,
    lastSpokenSeq: seq,
  };
}

function syncSlotsFlip(slots: StageSceneState['slots']): void {
  for (const pos of ['left', 'center', 'right'] as const) {
    const slot = slots[pos];
    if (!slot) continue;
    const auto = shouldAutoFlipForPosition({ auto_flip: slot.autoFlip, facing: slot.facing }, pos);
    slot.flip = auto !== slot.manualFlip;
  }
}

function syncCardsFlip(cards: StageSceneState['cards']): void {
  for (const side of ['left', 'right'] as const) {
    const card = cards[side];
    if (!card) continue;
    const auto = shouldAutoFlipForPosition({ auto_flip: card.autoFlip, facing: card.facing }, side);
    card.flip = auto !== card.manualFlip;
  }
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

function findCardOfCharacter(
  cards: StageSceneState['cards'],
  characterId: string,
): 'left' | 'right' | null {
  for (const side of ['left', 'right'] as const) {
    if (cards[side]?.characterId === characterId) return side;
  }
  return null;
}

function removeCharacterFromSlots(slots: StageSceneState['slots'], characterId: string): void {
  for (const pos of ['left', 'center', 'right'] as const) {
    if (slots[pos]?.characterId === characterId) slots[pos] = null;
  }
}

function removeCharacterFromCards(cards: StageSceneState['cards'], characterId: string): void {
  for (const side of ['left', 'right'] as const) {
    if (cards[side]?.characterId === characterId) cards[side] = null;
  }
}

function rememberedCardsOf(state: StageSceneState): Record<'left' | 'right', StageSlotCharacter | null> {
  if (!state.rememberedCards) state.rememberedCards = { left: null, right: null };
  return state.rememberedCards;
}

// Only currently visible speakers can carry over. Remembered characters
// stay hidden until their dialogue actually places them.
function hideCardsFromPreviousTurn(state: StageSceneState, keep?: ReadonlySet<string>): void {
  const remembered = rememberedCardsOf(state);
  for (const side of ['left', 'right'] as const) {
    const card = state.cards[side];
    if (!card || keep?.has(card.characterId)) continue;
    removeCharacterFromCards(remembered, card.characterId);
    if (!remembered[side]) {
      remembered[side] = card;
    } else if (!remembered[side === 'left' ? 'right' : 'left']) {
      remembered[side === 'left' ? 'right' : 'left'] = card;
    } else {
      remembered[side] = card;
    }
    state.cards[side] = null;
  }
}

function rememberedSlotsOf(state: StageSceneState): Record<'left' | 'right', StageSlotCharacter | null> {
  if (!state.rememberedSlots) state.rememberedSlots = { left: null, right: null };
  return state.rememberedSlots;
}

function hideSlotsFromPreviousTurn(state: StageSceneState, keep?: ReadonlySet<string>): void {
  const remembered = rememberedSlotsOf(state);
  for (const side of ['left', 'right'] as const) {
    const slot = state.slots[side];
    if (!slot || keep?.has(slot.characterId)) continue;
    removeCharacterFromCards(remembered, slot.characterId);
    remembered[side] = slot;
    state.slots[side] = null;
  }
  state.slots.center = null;
}

function placeStandingSlot(
  state: StageSceneState,
  slot: StageSlotCharacter,
  explicitSide: 'left' | 'right' | null,
): void {
  removeCharacterFromCards(state.cards, slot.characterId);
  removeCharacterFromCards(rememberedCardsOf(state), slot.characterId);
  removeCharacterFromCards(rememberedSlotsOf(state), slot.characterId);
  state.slots.center = null;
  const displaced = (['left', 'right'] as const)
    .map(side => ({ side, occupant: state.slots[side] }))
    .filter(({ occupant }) => occupant && occupant.characterId !== slot.characterId);
  const existingPos = findSlotOfCharacter(state.slots, slot.characterId);
  const existingSide: 'left' | 'right' | null =
    existingPos === 'left' || existingPos === 'right' ? existingPos : null;

  if (explicitSide) {
    if (existingSide && existingSide !== explicitSide) {
      state.slots[existingSide] = null;
    }
    state.slots[explicitSide] = slot;
  } else if (existingSide) {
    state.slots[existingSide] = slot;
  } else if (!state.slots.left) {
    state.slots.left = slot;
  } else if (!state.slots.right) {
    state.slots.right = slot;
  } else {
    // Max 2 standings: replace the least recently spoken standing.
    const oldestSide: 'left' | 'right' =
      state.slots.left.lastSpokenSeq <= state.slots.right.lastSpokenSeq ? 'left' : 'right';
    state.slots[oldestSide] = slot;
  }
  // A standing displaced by replacement is remembered, not lost: it
  // returns to its old side if it appears again.
  for (const { side, occupant } of displaced) {
    if (occupant && !findSlotOfCharacter(state.slots, occupant.characterId)) {
      rememberedSlotsOf(state)[side] = occupant;
    }
  }
  syncSlotsFlip(state.slots);
}

function placeCardSlot(
  state: StageSceneState,
  slot: StageSlotCharacter,
  explicitSide: 'left' | 'right' | null,
): void {
  removeCharacterFromSlots(state.slots, slot.characterId);
  removeCharacterFromCards(rememberedCardsOf(state), slot.characterId);
  removeCharacterFromCards(rememberedSlotsOf(state), slot.characterId);
  const existingSide = findCardOfCharacter(state.cards, slot.characterId);

  if (explicitSide) {
    if (existingSide && existingSide !== explicitSide) {
      state.cards[existingSide] = null;
    }
    state.cards[explicitSide] = slot;
  } else if (existingSide) {
    state.cards[existingSide] = slot;
  } else if (!state.cards.left) {
    state.cards.left = slot;
  } else if (!state.cards.right) {
    state.cards.right = slot;
  } else {
    // Max 2 fallback banners: replace the least recently spoken banner.
    const oldestSide: 'left' | 'right' =
      state.cards.left.lastSpokenSeq <= state.cards.right.lastSpokenSeq ? 'left' : 'right';
    state.cards[oldestSide] = slot;
  }
  syncCardsFlip(state.cards);
}

function pendingCharModifiersOf(state: StageSceneState): Record<string, StagePendingCharModifier> {
  if (!state.pendingCharModifiers) state.pendingCharModifiers = {};
  return state.pendingCharModifiers;
}

/**
 * Apply a state/effect modifier to a character who is already on stage,
 * keeping their current side. Returns the rebuilt slot, or null when the
 * character is not visible (caller queues the modifier instead).
 */
function applyCharModifierToVisible(
  state: StageSceneState,
  character: StageCharacter | null,
  charName: string,
  modifier: StagePendingCharModifier,
  seq: number,
  context?: StageCharacterResolutionContext | null,
): StageSlotCharacter | null {
  const charId = character?.id ?? `ad-hoc:${charName.toLowerCase()}`;
  const existingPos = findSlotOfCharacter(state.slots, charId);
  const existingCard = findCardOfCharacter(state.cards, charId);
  const prevSlot = existingPos
    ? state.slots[existingPos]
    : existingCard
      ? state.cards[existingCard]
      : null;
  if (!prevSlot) return null;

  const nextSlot = makeSlotCharacter(
    character,
    charName,
    modifier.emotion ?? prevSlot.emotion,
    modifier.clear ? null : (modifier.motion ?? null),
    seq,
    prevSlot,
    null,
    context,
  );
  nextSlot.lastSpokenSeq = prevSlot.lastSpokenSeq;
  if (prevSlot.emote) nextSlot.emote = prevSlot.emote;
  if (modifier.clear) {
    // clear removes persistent effects only; the state image is untouched.
    nextSlot.closeup = false;
    nextSlot.silhouette = false;
    nextSlot.motion = null;
    nextSlot.manualFlip = !(character?.auto_flip === true) && character?.flip === true;
  }

  if (nextSlot.displayStyle === 'card') {
    placeCardSlot(state, nextSlot, existingCard ?? (existingPos === 'right' ? 'right' : 'left'));
  } else {
    placeStandingSlot(state, nextSlot, existingPos === 'right' || existingCard === 'right' ? 'right' : 'left');
  }
  return nextSlot;
}

/** Consume a queued modifier once dialogue has auto-placed the character. */
function consumePendingCharModifier(
  state: StageSceneState,
  character: StageCharacter | null,
  speakerName: string,
  seq: number,
  context?: StageCharacterResolutionContext | null,
): StageSlotCharacter | null {
  const charId = character?.id ?? `ad-hoc:${speakerName.toLowerCase()}`;
  const pending = pendingCharModifiersOf(state)[charId];
  if (!pending) return null;
  delete pendingCharModifiersOf(state)[charId];
  return applyCharModifierToVisible(state, character, speakerName, pending, seq, context);
}

function resolveLegacyInlineEmotion(
  character: StageCharacter | null,
  inlineUrl: string | null | undefined,
  context?: StageCharacterResolutionContext | null,
): string | null {
  if (!character || !inlineUrl || !context?.legacy_image_link?.enabled) return null;
  const charCode = character.legacy_code?.trim();
  if (!charCode) return null;
  const parsed = parseLegacyImageUrl(context.legacy_image_link, inlineUrl);
  if (!parsed || parsed.charCode !== charCode) return null;
  const matchedSlot = findEmotionSlotByLegacyCode(character, parsed.slotCode, context);
  if (matchedSlot && matchedSlot.name.trim()) return matchedSlot.name.trim();
  if (context.legacy_image_link.default_slot_code?.trim() === parsed.slotCode) return '기본';
  return null;
}

function autoPlaceSpeaker(
  state: StageSceneState,
  character: StageCharacter | null,
  speakerName: string,
  seq: number,
  cardFallbackUrl?: string | null,
  context?: StageCharacterResolutionContext | null,
): void {
  const characterId = character?.id ?? `ad-hoc:${speakerName.toLowerCase()}`;
  // Don't duplicate onto standing/card stage if currently displayed in the comm inset.
  if (state.comm?.characterId === characterId) return;

  const legacyInlineEmotion = resolveLegacyInlineEmotion(character, cardFallbackUrl, context);

  const existingSlotPos = findSlotOfCharacter(state.slots, characterId);
  const existingCardSide = findCardOfCharacter(state.cards, characterId);
  const rememberedSide = !existingSlotPos && !existingCardSide
    ? findCardOfCharacter(rememberedCardsOf(state), characterId)
    : null;
  const rememberedSlotSide = !existingSlotPos && !existingCardSide && !rememberedSide
    ? findCardOfCharacter(rememberedSlotsOf(state), characterId)
    : null;
  let existing = existingSlotPos
    ? state.slots[existingSlotPos]
    : existingCardSide
      ? state.cards[existingCardSide]
      : rememberedSide
        ? rememberedCardsOf(state)[rememberedSide]
        : rememberedSlotSide
          ? rememberedSlotsOf(state)[rememberedSlotSide]
          : null;

  if (existing) {
    // Character reappeared this turn: restore its hidden banner/standing.
    if (rememberedSide) {
      removeCharacterFromCards(rememberedCardsOf(state), characterId);
      placeCardSlot(state, existing, rememberedSide);
    } else if (rememberedSlotSide) {
      removeCharacterFromCards(rememberedSlotsOf(state), characterId);
      placeStandingSlot(state, existing, rememberedSlotSide);
    }
    existing.lastSpokenSeq = seq;
    const hadPendingEmotion = !!pendingCharModifiersOf(state)[characterId]?.emotion;
    existing = consumePendingCharModifier(state, character, speakerName, seq, context) ?? existing;
    if (!hadPendingEmotion && legacyInlineEmotion) {
      existing = applyCharModifierToVisible(state, character, speakerName, { emotion: legacyInlineEmotion }, seq, context) ?? existing;
    }
    existing.lastSpokenSeq = seq;
    if (state.pendingEmotes[characterId]) {
      existing.emote = state.pendingEmotes[characterId];
      delete state.pendingEmotes[characterId];
    }
    const hasRegisteredImg = !!character && !!resolveCharacterImageUrl(character, existing.emotion, context);
    if (!hasRegisteredImg && cardFallbackUrl && isValidExternalImageUrl(cardFallbackUrl)) {
      existing.imageUrl = cardFallbackUrl.trim();
      if (existing.displayStyle !== 'card') {
        existing.displayStyle = 'card';
        placeCardSlot(state, existing, existingSlotPos === 'right' ? 'right' : existingSlotPos === 'left' ? 'left' : null);
        return;
      }
    }
    syncSlotsFlip(state.slots);
    syncCardsFlip(state.cards);
    return;
  }

  let slot = makeSlotCharacter(character, speakerName, legacyInlineEmotion ?? '기본', null, seq, null, cardFallbackUrl, context);
  if (state.pendingEmotes[characterId]) {
    slot.emote = state.pendingEmotes[characterId];
    delete state.pendingEmotes[characterId];
  }

  if (slot.displayStyle === 'card') {
    placeCardSlot(state, slot, null);
  } else {
    placeStandingSlot(state, slot, null);
  }
  slot = consumePendingCharModifier(state, character, speakerName, seq, context) ?? slot;
  slot.lastSpokenSeq = seq;
}

const PRECIPITATION_FILTERS = new Set<StagePersistentEffect>(['rain', 'snow', 'petals']);

/**
 * Resolve one {{bg::...}} value. Returns null for keep/empty (no change),
 * otherwise the background to apply (null background means explicitly off).
 */
export function resolveBackgroundDirective(
  rawValue: string,
  config: StageWorkConfig,
): { background: StageBackgroundState | null } | null {
  const value = rawValue.trim();
  if (!value) return null;
  const lower = value.toLowerCase();
  if (lower === 'keep') return null;
  if (lower === 'off' || lower === 'none' || lower === 'clear') {
    return { background: null };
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
  const defaultLocation = getDefaultLocation(config.locations);
  const targetLocation = matched ?? defaultLocation;
  if (targetLocation) {
    return { background: buildLocationBackground(targetLocation, period) };
  }
  return {
    background: {
      locationName: locName,
      period,
      imageUrl: '',
      landscapeImageUrl: '',
      portraitImageUrl: '',
    },
  };
}

/**
 * Last decisive {{bg::...}} in a message, for restoring the background from
 * messages before the loaded range. Returns null when the message has no
 * decisive tag (none, or keep only), so callers keep looking further back.
 */
export function resolveStageBackgroundFromContent(
  content: string,
  rawConfig: StageWorkConfig | null | undefined,
): { background: StageBackgroundState | null } | null {
  const config = normalizeStageConfig(rawConfig);
  let result: { background: StageBackgroundState | null } | null = null;
  for (const match of content.matchAll(/\{\{bg::([^{}]*)\}\}/gi)) {
    const resolved = resolveBackgroundDirective(match[1], config);
    if (resolved) result = resolved;
  }
  return result;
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
    const resolved = resolveBackgroundDirective(value, config);
    if (resolved) {
      const next = resolved.background;
      const current = state.background;
      // Re-applying the background already on stage is a no-op: keep the
      // existing state object so the view does not reload the image or
      // re-show the location capsule. A period-less tag for the current
      // location also keeps the current day/night period instead of
      // snapping back to the day image.
      const sameLocation = !!next && !!current
        && next.locationName.trim().toLowerCase() === current.locationName.trim().toLowerCase();
      const sameBackground = sameLocation
        && (next.period === null || next.period === current.period);
      if (!sameBackground) state.background = next;
    }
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
      imageUrl: matched ? resolveCharacterImageUrl(matched, emotionPart, config) : '',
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
      if (token === 'fadein') {
        state.filters = state.filters.filter(f => f !== 'fadeout');
        if (!state.instantEffects.includes('fadein')) state.instantEffects.push('fadein');
      } else if ((STAGE_INSTANT_EFFECTS as readonly string[]).includes(token)) {
        const eff = token as StageInstantEffect;
        if (!state.instantEffects.includes(eff)) state.instantEffects.push(eff);
      } else if ((STAGE_PERSISTENT_EFFECTS as readonly string[]).includes(token)) {
        const eff = token as StagePersistentEffect;
        // Replace conflicting precipitation particle so rain/snow/petals never stack into visual noise.
        if (PRECIPITATION_FILTERS.has(eff)) {
          state.filters = state.filters.filter(f => !PRECIPITATION_FILTERS.has(f));
        }
        if (!state.filters.includes(eff)) state.filters.push(eff);
      }
    }
    return false;
  }

  if (kind === 'emote') {
    if (lower === 'clear' || lower === 'off' || lower === 'none') {
      state.pendingEmotes = {};
      for (const pos of ['left', 'center', 'right'] as const) {
        if (state.slots[pos]) state.slots[pos]!.emote = null;
      }
      for (const side of ['left', 'right'] as const) {
        if (state.cards[side]) state.cards[side]!.emote = null;
      }
      return false;
    }
    const sep = value.lastIndexOf(':');
    if (sep <= 0) return false;
    const charName = value.slice(0, sep).trim();
    const emote = normalizeStageEmote(value.slice(sep + 1));
    if (!charName || !emote) return false;
    const matched = findStageCharacterBySpeaker(config.characters, charName);
    const charId = matched?.id ?? `ad-hoc:${charName.toLowerCase()}`;
    const existingPos = findSlotOfCharacter(state.slots, charId);
    const existingCard = findCardOfCharacter(state.cards, charId);
    if (existingPos && state.slots[existingPos]) {
      state.slots[existingPos]!.emote = emote;
    } else if (existingCard && state.cards[existingCard]) {
      state.cards[existingCard]!.emote = emote;
    } else {
      state.pendingEmotes[charId] = emote;
    }
    return false;
  }

  if (kind === 'aff') {
    if (lower === 'clear' || lower === 'off' || lower === 'none') {
      state.affinities = {};
      return false;
    }
    const entries = value.split(',').map(s => s.trim()).filter(Boolean);
    for (const entry of entries) {
      const sep = entry.indexOf(':');
      if (sep <= 0) continue;
      const charName = entry.slice(0, sep).trim();
      const score = entry.slice(sep + 1).trim();
      if (!charName) continue;
      const matched = findStageCharacterBySpeaker(config.characters, charName);
      const key = matched ? matched.id : `name:${charName.replace(/\s+/g, '').toLowerCase()}`;
      if (!score || score.toLowerCase() === 'off' || score.toLowerCase() === 'none') {
        delete state.affinities[key];
      } else {
        state.affinities[key] = score;
      }
    }
    return false;
  }

  if (kind === 'char') {
    // State/effect modifier only: {{char::이름:상태:효과}}. Appearance and
    // left/right placement come from dialogue parsing (auto-place + remembered
    // slots), never from this tag. Legacy @left/@right is parsed and ignored
    // so old messages keep their state/effect/exit behavior.
    if (lower === 'off' || lower === 'none' || lower === 'clear') {
      state.slots = { left: null, center: null, right: null };
      state.cards = { left: null, right: null };
      state.rememberedCards = { left: null, right: null };
      state.rememberedSlots = { left: null, right: null };
      state.pendingCharModifiers = {};
      return false;
    }
    const entries = value.split(',').map(s => s.trim()).filter(Boolean);
    for (const entry of entries) {
      // Syntax: 이름[:상태][:효과] with legacy [@위치[:효과]] tolerated.
      const atIdx = entry.indexOf('@');
      const leftPart = atIdx >= 0 ? entry.slice(0, atIdx).trim() : entry;
      const rightPart = atIdx >= 0 ? entry.slice(atIdx + 1).trim() : '';

      const leftTokens = leftPart.split(':').map(s => s.trim()).filter(Boolean);
      const charName = leftTokens[0] ?? '';
      if (!charName) continue;

      const modifier: StagePendingCharModifier = {};
      let isOff = false;

      const readToken = (tok: string, allowEmotion: boolean) => {
        const tl = tok.toLowerCase();
        if (tl === 'off' || tl === 'exit' || tl === 'none') {
          isOff = true;
        } else if (tl === 'clear') {
          modifier.clear = true;
          modifier.motion = null;
        } else if ((STAGE_CHAR_MOTIONS as readonly string[]).includes(tl)) {
          modifier.motion = tl as StageCharMotion;
          modifier.clear = false;
        } else if (allowEmotion) {
          modifier.emotion = tok;
        }
        // Legacy position tokens (left/right/center) are ignored on purpose.
      };

      for (const tok of leftTokens.slice(1)) readToken(tok, true);
      if (rightPart) {
        for (const tok of rightPart.split(':').map(s => s.trim()).filter(Boolean)) {
          readToken(tok, false);
        }
      }

      const matched = findStageCharacterBySpeaker(config.characters, charName);
      const charId = matched?.id ?? `ad-hoc:${charName.toLowerCase()}`;

      if (isOff) {
        removeCharacterFromSlots(state.slots, charId);
        removeCharacterFromCards(state.cards, charId);
        removeCharacterFromCards(rememberedCardsOf(state), charId);
        removeCharacterFromCards(rememberedSlotsOf(state), charId);
        delete pendingCharModifiersOf(state)[charId];
        continue;
      }

      if (modifier.emotion === undefined && modifier.motion === undefined && !modifier.clear) {
        continue;
      }

      const applied = applyCharModifierToVisible(state, matched, charName, modifier, seq, config);
      if (!applied) {
        // Not on stage yet: queue for this turn's dialogue auto-placement.
        // If they never speak this turn, the modifier is discarded with the
        // turn instead of summoning them.
        const queued = pendingCharModifiersOf(state)[charId] ?? {};
        pendingCharModifiersOf(state)[charId] = { ...queued, ...modifier };
      }
    }
    return false;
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

const NARRATION_MAX_CHARS = 240;
const DIALOGUE_SPLIT_TRIGGER_CHARS = 145;
const DIALOGUE_TARGET_MAX_CHARS = 130;
const DIALOGUE_SOFT_MAX_CHARS = 150;
const DIALOGUE_ORPHAN_MAX_CHARS = 28;
const BALANCED_PARTITION_MAX_SENTENCES = 40;

const OPEN_TO_CLOSE_DELIM: Record<string, string> = {
  '(': ')',
  '[': ']',
  '「': '」',
  '『': '』',
  '“': '”',
  '‘': '’',
};

const INLINE_ONLY_CLOSERS = new Set([')', ']', '’', "'"]);
const QUOTE_CLOSERS = new Set(['"', '”', '」', '』']);
const KOREAN_QUOTE_CONTINUATION_RE = /^(?:하[고며면니면서]|라[고며면]|이라[고며면]|며(?:\s|$)|고(?:\s|$)|라는|이라는|했|말했|물었|외쳤|속삭였|중얼거렸)/;

function isValidOpeningSingleQuote(text: string, idx: number): boolean {
  if (idx === 0) return true;
  return !/[A-Za-z0-9가-힣]/.test(text[idx - 1]);
}

function isValidClosingSingleQuote(text: string, idx: number): boolean {
  const prev = idx > 0 ? text[idx - 1] : '';
  const next = idx + 1 < text.length ? text[idx + 1] : '';
  // Skip English contractions/possessives like don't or it's.
  if (/[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next)) return false;
  return true;
}

function hasMatchingCloserAhead(text: string, openIdx: number, closer: string): boolean {
  for (let j = openIdx + 1; j < text.length; j++) {
    if (text[j] !== closer) continue;
    if (closer === "'" && !isValidClosingSingleQuote(text, j)) continue;
    return true;
  }
  return false;
}

/** Split text into sentences cleanly while preserving quotes, parentheses, short ellipses, and balanced italic wrappers. */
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
  const openStack: string[] = [];
  let start = 0;
  let i = 0;
  while (i < inner.length) {
    const ch = inner[i];

    // Maintain open quote/bracket stack (ignoring unclosed delimiters).
    const topExpected = openStack[openStack.length - 1];
    if (topExpected && ch === topExpected) {
      if (ch !== "'" || isValidClosingSingleQuote(inner, i)) {
        openStack.pop();
        i++;
        continue;
      }
    }
    const asymCloser = OPEN_TO_CLOSE_DELIM[ch];
    if (asymCloser) {
      if (hasMatchingCloserAhead(inner, i, asymCloser)) openStack.push(asymCloser);
      i++;
      continue;
    }
    if (ch === '"') {
      if (hasMatchingCloserAhead(inner, i, '"')) openStack.push('"');
      i++;
      continue;
    }
    if (ch === "'" && isValidOpeningSingleQuote(inner, i)) {
      if (hasMatchingCloserAhead(inner, i, "'")) openStack.push("'");
      i++;
      continue;
    }

    const isTerminator = ch === '.' || ch === '?' || ch === '!' || ch === '。' || ch === '？' || ch === '！';
    if (isTerminator) {
      // Skip decimal numbers like 3.14
      if (ch === '.' && i > 0 && /\d/.test(inner[i - 1]) && /\d/.test(inner[i + 1] ?? '')) {
        i++;
        continue;
      }
      // Consume repeated punctuation like ..., ?!, !!, ……
      let punctEnd = i + 1;
      while (punctEnd < inner.length && /[.?!。？！…~]/.test(inner[punctEnd])) punctEnd++;
      const punctSpan = inner.slice(i, punctEnd);
      const isEllipsisOnly =
        !/[?!？！]/.test(punctSpan) &&
        (punctSpan.includes('…') || (punctSpan.match(/\./g)?.length ?? 0) >= 2);

      // Attach immediate closing quotes / brackets / markdown markers and sync a speculative stack.
      const nextStack = openStack.slice();
      let crossedInlineCloser = false;
      let crossedQuoteCloser = false;
      let end = punctEnd;
      while (end < inner.length && /["”’'」』)\]*]/.test(inner[end])) {
        const closingCh = inner[end];
        if (nextStack.length > 0 && nextStack[nextStack.length - 1] === closingCh) {
          if (closingCh !== "'" || isValidClosingSingleQuote(inner, end)) {
            nextStack.pop();
            if (INLINE_ONLY_CLOSERS.has(closingCh)) crossedInlineCloser = true;
            if (QUOTE_CLOSERS.has(closingCh)) crossedQuoteCloser = true;
          }
        }
        end++;
      }

      const nextChar = inner[end];
      const hasTrailingBoundary = end >= inner.length || /\s/.test(nextChar);
      if (hasTrailingBoundary) {
        const rest = inner.slice(end).trimStart();
        const hasMoreText = rest.length > 0;

        // Keep terminators inside open quotes/parentheses, inline quotes ('...', (...)),
        // or speech quotes directly followed by Korean quoting particles/verbs.
        const blockedByEnclosing =
          nextStack.length > 0 ||
          (hasMoreText && crossedInlineCloser) ||
          (hasMoreText && crossedQuoteCloser && KOREAN_QUOTE_CONTINUATION_RE.test(rest));

        const piece = inner.slice(start, end).trim();
        const bareLen = piece.replace(/[.?!。？！…~\s"'“”‘’「」『』()[\]*,·\-—]/g, '').length;
        const blockedByShortEllipsis = hasMoreText && isEllipsisOnly && bareLen <= 6;

        openStack.length = 0;
        openStack.push(...nextStack);

        if (!blockedByEnclosing && !blockedByShortEllipsis && piece) {
          chunks.push(fullyItalic ? `*${piece}*` : piece);
          while (end < inner.length && /\s/.test(inner[end])) end++;
          start = end;
          i = end;
          continue;
        }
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

function mergeTextChunks(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  // Merge cleanly when both chunks are italic-wrapped.
  if (a.endsWith('*') && !a.endsWith('**') && b.startsWith('*') && !b.startsWith('**')) {
    return `${a.slice(0, -1)} ${b.slice(1)}`;
  }
  return `${a} ${b}`;
}

function joinSentenceRange(sentences: readonly string[], start: number, end: number): string {
  let acc = sentences[start] ?? '';
  for (let i = start + 1; i < end; i++) {
    acc = mergeTextChunks(acc, sentences[i]);
  }
  return acc;
}

function groupSentencesGreedy(sentences: readonly string[], maxChars: number): string[] {
  const grouped: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (!current) {
      current = sentence;
    } else {
      const merged = mergeTextChunks(current, sentence);
      if (merged.length <= maxChars) {
        current = merged;
      } else {
        grouped.push(current);
        current = sentence;
      }
    }
  }
  if (current) grouped.push(current);
  return grouped;
}

function absorbEdgeOrphans(chunks: string[], orphanMaxChars: number, softMaxChars: number): string[] {
  const out = chunks.slice();
  if (out.length >= 2 && out[out.length - 1].length <= orphanMaxChars) {
    const merged = mergeTextChunks(out[out.length - 2], out[out.length - 1]);
    if (merged.length <= softMaxChars) {
      out.splice(out.length - 2, 2, merged);
    }
  }
  if (out.length >= 2 && out[0].length <= orphanMaxChars) {
    const merged = mergeTextChunks(out[0], out[1]);
    if (merged.length <= softMaxChars) {
      out.splice(0, 2, merged);
    }
  }
  return out;
}

function groupSentencesBalanced(
  sentences: readonly string[],
  maxChars: number,
  softMaxChars: number,
  orphanMaxChars: number,
): string[] {
  const greedy = groupSentencesGreedy(sentences, maxChars);
  const k = greedy.length;
  const n = sentences.length;
  if (k <= 1) return greedy;
  if (n > BALANCED_PARTITION_MAX_SENTENCES) {
    return absorbEdgeOrphans(greedy, orphanMaxChars, softMaxChars);
  }

  // Precompute merged string lengths for every contiguous sentence slice [i, j).
  const sliceLen: number[][] = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i < n; i++) {
    let acc = sentences[i];
    sliceLen[i][i + 1] = acc.length;
    for (let j = i + 2; j <= n; j++) {
      acc = mergeTextChunks(acc, sentences[j - 1]);
      sliceLen[i][j] = acc.length;
    }
  }

  const ideal = sliceLen[0][n] / k;
  const INF = Number.POSITIVE_INFINITY;
  const dp: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(INF));
  const prevCut: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(-1));
  dp[0][0] = 0;

  for (let g = 1; g <= k; g++) {
    for (let end = g; end <= n - (k - g); end++) {
      for (let start = g - 1; start < end; start++) {
        if (dp[g - 1][start] === INF) continue;
        const len = sliceLen[start][end];
        // A single sentence is always allowed even if it exceeds maxChars; multi-sentence groups stay within maxChars.
        if (end - start > 1 && len > maxChars) continue;
        const diff = len - ideal;
        const orphanPenalty = len <= orphanMaxChars ? 10_000 : 0;
        const cost = dp[g - 1][start] + diff * diff + orphanPenalty;
        if (cost < dp[g][end]) {
          dp[g][end] = cost;
          prevCut[g][end] = start;
        }
      }
    }
  }

  if (dp[k][n] === INF) {
    return absorbEdgeOrphans(greedy, orphanMaxChars, softMaxChars);
  }

  const bounds: number[] = new Array<number>(k + 1);
  bounds[k] = n;
  for (let g = k; g >= 1; g--) {
    bounds[g - 1] = prevCut[g][bounds[g]];
  }

  const balanced: string[] = [];
  for (let g = 0; g < k; g++) {
    balanced.push(joinSentenceRange(sentences, bounds[g], bounds[g + 1]));
  }
  return absorbEdgeOrphans(balanced, orphanMaxChars, softMaxChars);
}

/**
 * Split overly long paragraph beats at sentence boundaries so dialogue boxes stay readable.
 * Narration keeps generous paragraph pacing (<= 240 chars); dialogue uses a tighter breath
 * threshold (trigger > 145 chars, balanced around <= 130 chars) so spoken lines feel natural
 * without over-splitting everyday 1–3 sentence exchanges.
 */
export function splitParagraphBeats(
  text: string,
  kind: 'narration' | 'dialogue' = 'narration',
  streaming = false,
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (kind === 'narration') {
    if (trimmed.length <= NARRATION_MAX_CHARS) return [trimmed];
    const sentences = splitIntoSentences(trimmed);
    if (sentences.length <= 1) return [trimmed];
    return groupSentencesGreedy(sentences, NARRATION_MAX_CHARS);
  }

  if (trimmed.length <= DIALOGUE_SPLIT_TRIGGER_CHARS) return [trimmed];
  const sentences = splitIntoSentences(trimmed);
  if (sentences.length <= 1) return [trimmed];

  if (streaming) {
    return groupSentencesGreedy(sentences, DIALOGUE_TARGET_MAX_CHARS);
  }
  return groupSentencesBalanced(
    sentences,
    DIALOGUE_TARGET_MAX_CHARS,
    DIALOGUE_SOFT_MAX_CHARS,
    DIALOGUE_ORPHAN_MAX_CHARS,
  );
}

const DIRECTIVE_INLINE_REGEX = /\{\{(bg|char|comm|cg|fx|aff|emote)::([^{}]*)\}\}/gi;

function extractAndApplyDirectives(
  rawLine: string,
  state: StageSceneState,
  config: StageWorkConfig,
  seq: number,
  streaming: boolean,
): { cleaned: string; hadDirective: boolean } {
  let hadDirective = false;
  DIRECTIVE_INLINE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DIRECTIVE_INLINE_REGEX.exec(rawLine)) !== null) {
    hadDirective = true;
    const kind = match[1].toLowerCase() as StageDirectiveKind;
    applyDirective(state, kind, match[2], config, seq);
  }
  return { cleaned: cleanStageLine(rawLine, streaming), hadDirective };
}

function cleanStageLine(rawLine: string, streaming: boolean): string {
  const withoutStage = stripStageDirectives(rawLine, streaming);
  const withoutSystem = stripSyncDateTags(stripThemeDirectives(withoutStage, streaming), streaming);
  const withoutImages = stripMarkdownImages(withoutSystem);
  return withoutImages.trim();
}

export interface StagePersonaOption {
  name?: string | null;
  stageImage?: PersonaStageImageConfig | null;
}

function buildPersonaStageCharacter(persona?: StagePersonaOption | null): StageCharacter | null {
  if (!persona?.stageImage) return null;
  const img = normalizePersonaStageImage(persona.stageImage);
  if (!img.enabled || !isValidExternalImageUrl(img.image_url)) return null;
  return {
    id: '__persona__',
    name: persona.name?.trim() || '나',
    full_name: '',
    aliases: [],
    color: img.color ?? STAGE_THEME_COLOR,
    default_image_url: img.image_url.trim(),
    scale: img.scale,
    offset_y: img.offset_y,
    auto_flip: img.auto_flip === true,
    facing: img.facing === 'left' ? 'left' : 'right',
    bottom_fade: img.bottom_fade !== false,
    left_fade: img.left_fade ?? 0,
    right_fade: img.right_fade ?? 0,
    emotions: [],
  };
}

export function buildPersonaStageSlot(persona?: StagePersonaOption | null): StageSlotCharacter | null {
  const personaChar = buildPersonaStageCharacter(persona);
  if (!personaChar) return null;
  return makeSlotCharacter(personaChar, personaChar.name, '기본', null, 0, null);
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
    persona?: StagePersonaOption | null;
  },
): ParsedStageMessage {
  const baseConfig = normalizeStageConfig(rawConfig);
  const personaChar = buildPersonaStageCharacter(options?.persona);
  const personaColor = options?.persona?.stageImage?.enabled
    ? normalizePersonaStageImage(options.persona.stageImage).color ?? STAGE_THEME_COLOR
    : STAGE_THEME_COLOR;
  const config: StageWorkConfig = personaChar && !findStageCharacterBySpeaker(baseConfig.characters, personaChar.name)
    ? { ...baseConfig, characters: [...baseConfig.characters, personaChar] }
    : baseConfig;
  const cutMode = options?.cutMode ?? config.default_cut_mode;
  const streaming = options?.streaming ?? message.generation_status === 'streaming';
  const state = options?.initialState ? cloneSceneState(options.initialState) : createInitialSceneState(config);
  clearTransientEffects(state);
  // A persona joins the existing cast on user turns. Assistant turns
  // filter the cast below, once story text is separated from panels.
  if (message.role === 'user' && !personaChar) {
    hideCardsFromPreviousTurn(state);
    hideSlotsFromPreviousTurn(state);
  }
  state.pendingCharModifiers = {};

  if (message.role === 'user') {
    const cleanText = stripStageDirectives(stripSyncDateTags(stripThemeDirectives(message.content))).trim();
    // Split single-asterisk narration (*...*) from the user's spoken text so
    // narration renders without the persona nameplate. Bold (**...**) and
    // unclosed asterisks stay in the spoken text.
    type UserSegment = { kind: 'user' | 'narration'; text: string; raw: string };
    const segments: UserSegment[] = [];
    const narrationRe = /(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g;
    let cursor = 0;
    for (const match of cleanText.matchAll(narrationRe)) {
      const index = match.index ?? 0;
      if (index > cursor) {
        const raw = cleanText.slice(cursor, index);
        if (raw.trim()) segments.push({ kind: 'user', text: raw.trim(), raw });
      }
      if (match[1].trim()) segments.push({ kind: 'narration', text: match[1].trim(), raw: match[0] });
      cursor = index + match[0].length;
    }
    if (cursor < cleanText.length) {
      const raw = cleanText.slice(cursor);
      if (raw.trim()) segments.push({ kind: 'user', text: raw.trim(), raw });
    }
    if (segments.length === 0 && cleanText) segments.push({ kind: 'user', text: cleanText, raw: cleanText });

    if (personaChar) {
      // Place the persona into the shared scene state (not just each beat)
      // so it occupies a normal slot: existing characters keep their
      // sides, a full stage replaces and remembers the least recent standing,
      // and the next turn hides/restores the persona like anyone else.
      const seq = Math.max(
        0,
        ...(['left', 'center', 'right'] as const).map(pos => state.slots[pos]?.lastSpokenSeq ?? 0),
        ...(['left', 'right'] as const).map(side => state.cards[side]?.lastSpokenSeq ?? 0),
      ) + 1;
      autoPlaceSpeaker(state, personaChar, personaChar.name, seq);
    }

    let searchFrom = 0;
    const beats: StageBeat[] = segments.map((segment, beatIndex) => {
      const beatState = cloneSceneState(state);
      if (personaChar) {
        if (segment.kind === 'user') {
          beatState.activeSpeakerId = personaChar.id;
          beatState.activeSpeakerName = personaChar.name;
        } else {
          beatState.activeSpeakerId = null;
          beatState.activeSpeakerName = null;
        }
      }
      const found = message.content.indexOf(segment.raw.trim(), searchFrom);
      const rawEndOffset = found >= 0 ? found + segment.raw.trim().length : message.content.length;
      if (found >= 0) searchFrom = rawEndOffset;
      return {
        id: `${message.id}:${beatIndex}`,
        messageId: message.id,
        beatIndex,
        kind: segment.kind,
        speaker: segment.kind === 'user' && personaChar ? personaChar.name : null,
        speakerColor: segment.kind === 'user' ? personaColor : null,
        characterId: segment.kind === 'user' && personaChar ? personaChar.id : null,
        text: segment.text,
        rawEndOffset,
        state: beatState,
      };
    });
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
  // Look ahead only for speaker IDs. Never apply future expressions, exits
  // or placements here. Streaming input contributes only dialogue received so far.
  const visible = [state.slots.left, state.slots.right, state.cards.left, state.cards.right];
  const returning = new Set<string>();
  if (visible.some(Boolean)) {
    for (const segment of segments) {
      if (segment.type !== 'text') continue;
      for (const line of content.slice(segment.start, segment.end).split('\n')) {
        if (!/[|│｜:]/.test(line)) continue;
        const dialogue = matchDialogueLine(cleanStageLine(line, streaming), config.characters);
        if (!dialogue?.body) continue;
        const matched = findStageCharacterBySpeaker(config.characters, dialogue.speaker);
        returning.add(matched?.id ?? `ad-hoc:${dialogue.speaker.toLowerCase()}`);
      }
    }
  }
  hideCardsFromPreviousTurn(state, returning);
  hideSlotsFromPreviousTurn(state, returning);

  // Keep new speakers newer than retained occupants for the two-slot rule.
  let seq = 1 + Math.max(0, ...visible.map(slot => slot?.lastSpokenSeq ?? 0));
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
    let speakerAffinity: string | null = null;
    let characterId: string | null = null;

    if (kind === 'dialogue' && speaker) {
      const matched = findStageCharacterBySpeaker(config.characters, speaker);
      if (matched) {
        characterId = matched.id;
        speakerColor = matched.color;
        speakerAffinity = state.affinities[matched.id]
          ?? state.affinities[`name:${speaker.replace(/\s+/g, '').toLowerCase()}`]
          ?? null;
      } else {
        characterId = `ad-hoc:${speaker.toLowerCase()}`;
        speakerColor = fallbackColorForName(speaker);
        speakerAffinity = state.affinities[`name:${speaker.replace(/\s+/g, '').toLowerCase()}`] ?? null;
      }
      autoPlaceSpeaker(state, matched, speaker, seq, meta?.cardFallbackUrl ?? null, config);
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
      ...(speakerAffinity ? { speakerAffinity } : {}),
      characterId,
      text: clean,
      ...(meta?.panelTitle ? { panelTitle: meta.panelTitle } : {}),
      rawEndOffset,
      state: cloneSceneState(state),
    });

    seq += 1;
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
    const chunks = cutMode === 'sentence'
      ? splitIntoSentences(text)
      : splitParagraphBeats(text, kind, streaming);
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

      const { cleaned, hadDirective } = extractAndApplyDirectives(
        rawLine,
        state,
        config,
        seq,
        streaming,
      );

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
  persona?: StagePersonaOption | null,
  options?: {
    /**
     * Background restored from before the loaded range. Present-but-null
     * means explicitly off; omitting it keeps the default location.
     */
    initialBackground?: StageBackgroundState | null;
  },
): ParsedStageConversation {
  const config = normalizeStageConfig(rawConfig);
  const resolvedCutMode = cutMode ?? config.default_cut_mode;
  let state = createInitialSceneState(config);
  if (options && 'initialBackground' in options) {
    state = {
      ...state,
      background: options.initialBackground ? { ...options.initialBackground } : null,
    };
  }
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
      persona,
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
