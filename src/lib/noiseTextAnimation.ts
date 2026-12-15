import { defaultNoiseTextConfig, maxNoiseTextLength } from './noiseTextConfig';

const alphabets = [
  '가거낙늘달뒤렴릉마묵별삿쇠아을잎잠츰하흔',
  '影冥禍門禁祭魂夜鏡鬼神封隠闇哭境異忘縛淵',
  'あかさねぬめよらをんカケシツネハメヰヱン',
];
const initialFrame = '묵禍ぬ門흔ツ밤影め禁달ン封よ낙闇ア을鏡ね';
export const initialNoiseText = initialFrame.repeat(Math.ceil(maxNoiseTextLength / initialFrame.length)).slice(0, maxNoiseTextLength);

const frameCount = 64;

interface Target { text: Text; length: number; offset: number; }

const visible = new Map<Element, Target>();
const targets = new Map<Element, Target>();
let observer: IntersectionObserver | undefined;
let motion: MediaQueryList | undefined;
let timer: number | undefined;
let rate = defaultNoiseTextConfig.frames_per_second;
let frames: string[] | undefined;
let frame = 0;

function buildFrames() {
  return Array.from({ length: frameCount }, () => {
    let text = '';
    const alphabetOffset = Math.floor(Math.random() * alphabets.length);
    for (let index = 0; index < initialNoiseText.length; index++) {
      const alphabet = alphabets[(index + alphabetOffset) % alphabets.length];
      text += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return text;
  });
}

function paintFrame() {
  const pool = frames ??= buildFrames();
  frame = (frame + 1) % frameCount;
  for (const { text, length, offset } of visible.values()) {
    const next = pool[(frame + offset) % frameCount].slice(0, length);
    if (text.data !== next) text.data = next;
  }
}

export function applyNoiseTextRate(next: number) {
  if (rate === next) return;
  rate = next;
  if (timer !== undefined) {
    window.clearInterval(timer);
    timer = undefined;
    updateTimer();
  }
}

function updateTimer() {
  if (visible.size && !document.hidden && !motion?.matches) {
    timer ??= window.setInterval(paintFrame, 1000 / rate);
  } else if (timer !== undefined) {
    window.clearInterval(timer);
    timer = undefined;
  }
}

export function observeNoiseText(element: HTMLElement, text: Text, length: number) {
  if (typeof IntersectionObserver === 'undefined') return;

  if (!observer) {
    motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    motion.addEventListener('change', updateTimer);
    document.addEventListener('visibilitychange', updateTimer);
    observer = new IntersectionObserver((entries, source) => {
      if (source !== observer) return;
      for (const entry of entries) {
        const target = targets.get(entry.target);
        if (target && entry.isIntersecting) visible.set(entry.target, target);
        else visible.delete(entry.target);
      }
      updateTimer();
    });
  }

  targets.set(element, { text, length, offset: Math.floor(Math.random() * frameCount) });
  const current = observer;
  current.observe(element);

  return () => {
    current.unobserve(element);
    targets.delete(element);
    visible.delete(element);
    updateTimer();
    if (targets.size === 0) {
      current.disconnect();
      observer = undefined;
      motion?.removeEventListener('change', updateTimer);
      motion = undefined;
      document.removeEventListener('visibilitychange', updateTimer);
    }
  };
}
