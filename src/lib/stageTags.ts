export type StageDirectiveKind = 'bg' | 'char' | 'comm' | 'cg' | 'fx' | 'aff' | 'emote';

export const STAGE_DIRECTIVE_KINDS: readonly StageDirectiveKind[] = ['bg', 'char', 'comm', 'cg', 'fx', 'aff', 'emote'];

export const STAGE_INSTANT_EFFECTS = ['shake', 'flash', 'fade', 'fadein'] as const;
export type StageInstantEffect = typeof STAGE_INSTANT_EFFECTS[number];

export const STAGE_PARTICLE_EFFECTS = ['rain', 'snow', 'petals', 'fog', 'embers', 'sparkle'] as const;
export type StageParticleEffect = typeof STAGE_PARTICLE_EFFECTS[number];

export const STAGE_PERSISTENT_EFFECTS = [
  'fadeout', 'dim', 'glitch', 'mono', 'sepia', 'danger', 'blur', 'closeup',
  ...STAGE_PARTICLE_EFFECTS,
] as const;
export type StagePersistentEffect = typeof STAGE_PERSISTENT_EFFECTS[number];

export const STAGE_EMOTES = ['bang', 'question', 'heart', 'sweat', 'anger', 'dots'] as const;
export type StageEmote = typeof STAGE_EMOTES[number];

const EMOTE_ALIASES: Record<string, StageEmote> = {
  bang: 'bang',
  '!': 'bang',
  '놀람': 'bang',
  '깜짝': 'bang',
  '충격': 'bang',
  question: 'question',
  '?': 'question',
  '의문': 'question',
  '물음': 'question',
  '갸웃': 'question',
  heart: 'heart',
  '♥': 'heart',
  '♡': 'heart',
  '하트': 'heart',
  '설렘': 'heart',
  '애정': 'heart',
  sweat: 'sweat',
  '땀': 'sweat',
  '당황': 'sweat',
  '곤란': 'sweat',
  '식은땀': 'sweat',
  anger: 'anger',
  '화남': 'anger',
  '분노': 'anger',
  '짜증': 'anger',
  dots: 'dots',
  '...': 'dots',
  '…': 'dots',
  '침묵': 'dots',
  '말문': 'dots',
  '어이': 'dots',
};

export function normalizeStageEmote(raw: string | undefined): StageEmote | null {
  const key = (raw ?? '').trim().toLowerCase();
  if (!key) return null;
  return EMOTE_ALIASES[key] ?? null;
}

export const STAGE_CHAR_MOTIONS = ['hop', 'shiver', 'nod', 'closeup', 'silhouette', 'flip'] as const;
export type StageCharMotion = typeof STAGE_CHAR_MOTIONS[number];

const STAGE_DIRECTIVE_REGEX = /\{\{(bg|char|comm|cg|fx|aff|emote)::([^{}]*)\}\}/gi;
const STAGE_PREFIXES = ['{{bg::', '{{char::', '{{comm::', '{{cg::', '{{fx::', '{{aff::', '{{emote::'] as const;

export interface StageDirectiveSegment {
  type: 'text' | 'tag';
  raw: string;
  kind?: StageDirectiveKind;
  value?: string;
}

export function hasStageDirectives(content: string): boolean {
  STAGE_DIRECTIVE_REGEX.lastIndex = 0;
  return STAGE_DIRECTIVE_REGEX.test(content);
}

/**
 * Strip all Stage Mode control tags ({{bg::...}}, {{char::...}}, {{comm::...}}, {{cg::...}}, {{fx::...}}, {{aff::...}}, {{emote::...}}).
 * When streaming=true, buffers an incomplete trailing directive prefix so raw syntax never flickers.
 */
export function stripStageDirectives(content: string, streaming = false): string {
  const withoutStandalone = content.replace(/^[ \t]*(?:\{\{(?:bg|char|comm|cg|fx|aff|emote)::[^{}]*\}\}[ \t]*)+(?:\r?\n|$)/gim, '');
  let clean = withoutStandalone.replace(STAGE_DIRECTIVE_REGEX, '');
  const removedAny = clean !== content;

  if (streaming) {
    const start = clean.lastIndexOf('{{');
    if (start >= 0) {
      const tail = clean.slice(start);
      const lowerTail = tail.toLowerCase();
      const partialPrefix = STAGE_PREFIXES.some(
        prefix => prefix.startsWith(lowerTail) || (lowerTail.startsWith(prefix) && !tail.includes('}}')),
      );
      if (partialPrefix) {
        clean = clean.slice(0, start).replace(/[ \t]+$/, '');
      }
    } else if (clean.endsWith('{')) {
      clean = clean.slice(0, -1).replace(/[ \t]+$/, '');
    }
  }

  return removedAny ? clean.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '') : clean;
}

/** Split text into plain segments and Stage directive tag tokens (used for highlighted rendering in Standard mode). */
export function splitStageDirectiveSegments(content: string): StageDirectiveSegment[] {
  const segments: StageDirectiveSegment[] = [];
  STAGE_DIRECTIVE_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STAGE_DIRECTIVE_REGEX.exec(content)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', raw: content.slice(lastIndex, match.index) });
    }
    segments.push({
      type: 'tag',
      raw: match[0],
      kind: match[1].toLowerCase() as StageDirectiveKind,
      value: match[2].trim(),
    });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < content.length) {
    segments.push({ type: 'text', raw: content.slice(lastIndex) });
  }
  return segments;
}
