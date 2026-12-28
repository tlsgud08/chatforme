import type { CSSProperties } from 'react';
import type { StageEmote } from '@/lib/stageTags';

interface Props {
  emote: StageEmote;
  /** Which side of the character head to pop out toward so it never clips off-screen. */
  anchor: 'left' | 'right';
  /** Optional horizontal offset in % (-30..30). */
  offsetX?: number;
  /** Optional vertical offset in % (-25..40). */
  offsetY?: number;
  /** Keep badge visible without fade-out animation for editor previews. */
  staticPreview?: boolean;
}

const EMOTE_LABELS: Record<StageEmote, string> = {
  bang: '놀람',
  question: '의문',
  heart: '설렘',
  sweat: '당황',
  anger: '화남',
  dots: '침묵',
};

export default function StageEmoteBadge({
  emote,
  anchor,
  offsetX = 0,
  offsetY = 0,
  staticPreview = false,
}: Props) {
  const style = (offsetX || offsetY)
    ? ({
        '--emote-offset-x': `${offsetX}%`,
        '--emote-offset-y': `${offsetY}%`,
      } as CSSProperties)
    : undefined;
  return (
    <div
      className={`stage-emote-badge anchor-${anchor} emote-${emote} ${staticPreview ? 'is-preview' : ''}`}
      style={style}
      aria-label={EMOTE_LABELS[emote]}
    >
      {emote === 'bang' && (
        <svg viewBox="0 0 44 44" className="h-10 w-10 drop-shadow-[0_3px_10px_rgba(250,204,21,0.55)]" aria-hidden="true">
          <path
            d="M22 6c2.6 0 4.4 2 4.1 4.6l-1.5 15.2a2.6 2.6 0 0 1-5.2 0L17.9 10.6C17.6 8 19.4 6 22 6Z"
            fill="#facc15"
            stroke="#1e1b18"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <circle cx="22" cy="34.5" r="3.6" fill="#facc15" stroke="#1e1b18" strokeWidth="2.4" />
        </svg>
      )}
      {emote === 'question' && (
        <svg viewBox="0 0 44 44" className="h-10 w-10 drop-shadow-[0_3px_10px_rgba(56,189,248,0.55)]" aria-hidden="true">
          <path
            d="M15.5 15.5c.3-4.2 3.3-7 7.6-7 4.4 0 7.4 2.7 7.4 6.5 0 3.2-1.8 5-4.7 6.8-2.2 1.4-2.8 2.4-2.8 4.6v1"
            fill="none"
            stroke="#1e1b18"
            strokeWidth="8"
            strokeLinecap="round"
          />
          <path
            d="M15.5 15.5c.3-4.2 3.3-7 7.6-7 4.4 0 7.4 2.7 7.4 6.5 0 3.2-1.8 5-4.7 6.8-2.2 1.4-2.8 2.4-2.8 4.6v1"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="4.4"
            strokeLinecap="round"
          />
          <circle cx="23" cy="34.5" r="3.4" fill="#38bdf8" stroke="#1e1b18" strokeWidth="2.2" />
        </svg>
      )}
      {emote === 'heart' && (
        <svg viewBox="0 0 48 48" className="h-11 w-11 drop-shadow-[0_3px_10px_rgba(244,114,182,0.55)]" aria-hidden="true">
          <path
            d="M23.5 39.5S9 30.2 9 19.6C9 14.5 13 11 17.6 11c2.8 0 5.1 1.4 5.9 3.6.8-2.2 3.1-3.6 5.9-3.6 4.6 0 8.6 3.5 8.6 8.6 0 10.6-14.5 19.9-14.5 19.9Z"
            fill="#f472b6"
            stroke="#1e1b18"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M15.2 18.6c0-2.1 1.4-3.4 3.2-3.7"
            fill="none"
            stroke="#fff"
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity="0.85"
          />
        </svg>
      )}
      {emote === 'sweat' && (
        <svg viewBox="0 0 44 48" className="h-10 w-10 drop-shadow-[0_3px_10px_rgba(96,165,250,0.55)]" aria-hidden="true">
          <path
            d="M22 6C22 6 33 20.6 33 29a11 11 0 1 1-22 0c0-8.4 11-23 11-23Z"
            fill="#60a5fa"
            stroke="#1e1b18"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M17.2 28.5c0 2.5 1.3 4.6 3.4 5.6"
            fill="none"
            stroke="#e0f2fe"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      )}
      {emote === 'anger' && (
        <svg viewBox="0 0 48 48" className="h-10 w-10 drop-shadow-[0_3px_10px_rgba(248,113,113,0.58)]" aria-hidden="true">
          <g fill="none" stroke="#1e1b18" strokeWidth="7.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 18c5.5 0 7.5-2 7.5-7.5" />
            <path d="M36 18c-5.5 0-7.5-2-7.5-7.5" />
            <path d="M12 30c5.5 0 7.5 2 7.5 7.5" />
            <path d="M36 30c-5.5 0-7.5 2-7.5 7.5" />
          </g>
          <g fill="none" stroke="#ef4444" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 18c5.5 0 7.5-2 7.5-7.5" />
            <path d="M36 18c-5.5 0-7.5-2-7.5-7.5" />
            <path d="M12 30c5.5 0 7.5 2 7.5 7.5" />
            <path d="M36 30c-5.5 0-7.5 2-7.5 7.5" />
          </g>
        </svg>
      )}
      {emote === 'dots' && (
        <svg viewBox="0 0 56 44" className="h-10 w-12 drop-shadow-[0_3px_10px_rgba(15,23,42,0.55)]" aria-hidden="true">
          <rect
            x="4"
            y="6"
            width="48"
            height="28"
            rx="14"
            fill="rgba(15, 23, 42, 0.9)"
            stroke="rgba(248, 250, 252, 0.88)"
            strokeWidth="2.4"
          />
          <circle className="stage-emote-dot d1" cx="18" cy="20" r="3.2" fill="#f8fafc" />
          <circle className="stage-emote-dot d2" cx="28" cy="20" r="3.2" fill="#f8fafc" />
          <circle className="stage-emote-dot d3" cx="38" cy="20" r="3.2" fill="#f8fafc" />
        </svg>
      )}
    </div>
  );
}
