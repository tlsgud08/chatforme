import { useEffect, useRef } from 'react';
import type { StageParticleEffect } from '@/lib/stageTags';

type CanvasParticleType = Exclude<StageParticleEffect, 'fog'>;

interface Particle {
  kind: CanvasParticleType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  spin: number;
  spinSpeed: number;
  hue: number;
}

function particleCount(kind: CanvasParticleType, width: number, height: number) {
  if (kind === 'snow') return 56;
  if (kind === 'petals') return 30;
  const area = Math.min(2.6, Math.max(0.65, Math.sqrt(width * height / 360000)));
  return Math.round(area * (kind === 'rain' ? 124 : kind === 'embers' ? 54 : 40));
}

// Rasterize the soft haloes once per effect, not once per particle per frame.
function glowSprite(hue: number) {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const ctx = sprite.getContext('2d')!;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, '#fffef6');
  glow.addColorStop(0.10, `hsl(${hue}, 100%, 87%)`);
  glow.addColorStop(0.23, `hsla(${hue}, 100%, 68%, 0.62)`);
  glow.addColorStop(0.53, `hsla(${hue}, 100%, 58%, 0.19)`);
  glow.addColorStop(1, `hsla(${hue}, 100%, 55%, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  return sprite;
}

function spawnParticle(kind: CanvasParticleType, w: number, h: number, scatterY: boolean): Particle {
  const rand = (min: number, max: number) => min + Math.random() * (max - min);
  if (kind === 'rain') {
    const depth = Math.random() ** 1.6;
    const speed = 470 + depth * 610;
    return {
      kind,
      x: rand(0, w),
      y: scatterY ? rand(0, h) : 0,
      vx: -speed * rand(0.12, 0.18),
      vy: speed,
      size: (9 + 26 * depth) * rand(0.85, 1.15),
      alpha: 0.24 + depth * 0.4,
      phase: 0,
      spin: 0,
      spinSpeed: 0,
      hue: 0,
    };
  }
  if (kind === 'snow') {
    const r = rand(1.4, 4.2);
    return {
      kind,
      x: rand(0, w),
      y: scatterY ? rand(0, h) : rand(-24, -6),
      vx: rand(-14, 14),
      vy: rand(26, 68) * (r / 3),
      size: r,
      alpha: rand(0.4, 0.85),
      phase: rand(0, Math.PI * 2),
      spin: 0,
      spinSpeed: rand(0.9, 2.0),
      hue: 0,
    };
  }
  if (kind === 'petals') {
    return {
      kind,
      x: rand(-w * 0.1, w * 1.1),
      y: scatterY ? rand(0, h) : rand(-30, -10),
      vx: rand(-48, -16),
      vy: rand(42, 82),
      size: rand(5.5, 9.5),
      alpha: rand(0.55, 0.88),
      phase: rand(0, Math.PI * 2),
      spin: rand(0, Math.PI * 2),
      spinSpeed: rand(-2.2, 2.2),
      hue: rand(338, 355),
    };
  }
  if (kind === 'embers') {
    const depth = Math.random();
    return {
      kind,
      x: rand(0, w),
      y: scatterY ? rand(0, h) : h + 12,
      vx: rand(-12, 22),
      vy: -rand(54, 90) - 62 * depth,
      size: 0.8 + depth * 1.8,
      alpha: rand(0.62, 1),
      phase: rand(0, Math.PI * 2),
      spin: rand(0, Math.PI * 2),
      spinSpeed: rand(1.5, 3.4),
      hue: depth > 0.65 ? 34 : 14,
    };
  }
  return {
    kind: 'sparkle',
    x: rand(0, w),
    y: scatterY ? rand(0, h) : h + 20,
    vx: rand(-8, 8),
    vy: rand(-28, -9),
    size: 1.2 + Math.random() ** 2 * 3.7,
    alpha: rand(0.54, 0.96),
    phase: rand(0, Math.PI * 2),
    spin: rand(0, Math.PI * 2),
    spinSpeed: rand(0.85, 2.1),
    hue: Math.random() < 0.68 ? 46 : 196,
  };
}

interface Props {
  effects: readonly StageParticleEffect[];
}

export default function StageParticles({ effects }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasKinds = effects.filter((e): e is CanvasParticleType => e !== 'fog');
  const key = canvasKinds.join(',');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvasKinds.length === 0) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const glows = new Map<number, HTMLCanvasElement>();
    function getGlow(hue: number) {
      if (!glows.has(hue)) glows.set(hue, glowSprite(hue));
      return glows.get(hue)!;
    }

    const particles: Particle[] = [];
    let width = 0;
    let height = 0;
    const resize = () => {
      const w = Math.max(1, canvas.clientWidth);
      const h = Math.max(1, canvas.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w === width && h === height && canvas.width === Math.round(w * dpr)) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Keep the current distribution while rotating a phone or toggling the sidebar.
      const previous = particles.splice(0);
      for (const kind of canvasKinds) {
        const existing = previous.filter(p => p.kind === kind);
        const count = particleCount(kind, w, h);
        for (let i = 0; i < count; i++) {
          const p = existing[i];
          if (p) {
            p.x *= w / width;
            p.y *= h / height;
          }
          particles.push(p ?? spawnParticle(kind, w, h, true));
        }
      }
      width = w;
      height = h;
    };
    resize();

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (!document.hidden) {
        ctx.clearRect(0, 0, width, height);

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.phase += dt * p.spinSpeed;
          p.spin += dt * p.spinSpeed;

          if (p.kind === 'rain') {
            const vx = p.vx + Math.sin(now * 0.0016) * 20;
            p.x += vx * dt;
            p.y += p.vy * dt;
            if (p.x < -8) p.x += width + 8;
            const tailX = p.x - vx * p.size / p.vy;
            const tailY = p.y - p.size;
            // A brighter, thicker head and a fine trailing streak.
            ctx.lineWidth = 0.55 + p.size * 0.026;
            ctx.strokeStyle = `rgba(195, 220, 247, ${p.alpha * 0.58})`;
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            if (p.size > 18) {
              ctx.strokeStyle = `rgba(229, 244, 255, ${p.alpha})`;
              ctx.beginPath();
              ctx.moveTo((tailX + p.x * 3) / 4, p.y - p.size / 4);
              ctx.lineTo(p.x, p.y);
              ctx.stroke();
            }
            if (p.y > height + p.size) particles[i] = spawnParticle('rain', width, height, false);
          } else if (p.kind === 'snow') {
            p.x += (p.vx + Math.sin(p.phase) * 20) * dt;
            p.y += p.vy * dt;
            ctx.fillStyle = `rgba(241, 248, 255, ${p.alpha})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
            if (p.y > height + 16) {
              particles[i] = spawnParticle('snow', width, height, false);
            }
          } else if (p.kind === 'petals') {
            p.x += (p.vx + Math.sin(p.phase) * 26) * dt;
            p.y += p.vy * dt;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.spin);
            ctx.scale(1, 0.55 + 0.35 * Math.abs(Math.sin(p.phase)));
            ctx.fillStyle = `hsla(${p.hue}, 92%, 84%, ${p.alpha})`;
            ctx.beginPath();
            ctx.ellipse(0, 0, p.size, p.size * 0.52, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            if (p.y > height + 24 || p.x < -40) {
              particles[i] = spawnParticle('petals', width, height, false);
            }
          } else if (p.kind === 'embers') {
            const wind = 30 * Math.sin(now * 0.0018 + p.y * 0.007);
            const vx = p.vx + wind + 21 * Math.sin(p.phase);
            p.x += vx * dt;
            p.y += (p.vy + 14 * Math.cos(p.phase)) * dt;
            const heat = Math.min(1, Math.max(0, p.y / height) * 1.9);
            const flicker = 0.76 + 0.16 * Math.sin(p.phase * 3) + 0.08 * Math.cos(p.phase * 7);
            const r = p.size * (0.5 + 0.5 * heat);
            const halo = r * 6;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.globalAlpha = p.alpha * heat * flicker;
            ctx.drawImage(getGlow(p.hue), -halo, -halo, halo * 2, halo * 2);
            ctx.rotate(Math.atan2(vx, -p.vy) + 0.35 * Math.sin(p.spin));
            ctx.fillStyle = heat > 0.78 ? '#fff0a1' : '#ffa346';
            ctx.beginPath();
            ctx.ellipse(0, 0, r * 0.64, r * (1.1 + Math.abs(Math.sin(p.spin)) * 1.6), 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            if (p.y < -16 || p.x < -20 || p.x > width + 20) {
              particles[i] = spawnParticle('embers', width, height, false);
            }
          } else {
            p.x += (p.vx + Math.cos(p.phase) * 9) * dt;
            p.y += p.vy * dt;
            const pulse = (1 + Math.sin(p.phase)) / 2;
            const radius = p.size * (2.6 + pulse * 2);
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.globalAlpha = p.alpha * (0.26 + 0.74 * pulse);
            ctx.drawImage(getGlow(p.hue), -radius, -radius, radius * 2, radius * 2);
            // Only larger motes catch a short four-point glint at peak brightness.
            if (p.size > 2.4 && pulse > 0.75) {
              ctx.globalAlpha *= (pulse - 0.75) * 4;
              ctx.rotate(0.2 * Math.sin(p.spin));
              ctx.scale(p.size, p.size);
              ctx.fillStyle = '#fffef5';
              ctx.beginPath();
              ctx.moveTo(0, -3);
              ctx.quadraticCurveTo(0.16, -0.15, 2.1, 0);
              ctx.quadraticCurveTo(0.16, 0.15, 0, 3);
              ctx.quadraticCurveTo(-0.16, 0.15, -2.1, 0);
              ctx.quadraticCurveTo(-0.16, -0.15, 0, -3);
              ctx.fill();
            }
            ctx.restore();
            if (p.y < -24 || p.x < -24 || p.x > width + 24) {
              particles[i] = spawnParticle('sparkle', width, height, false);
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const syncMotion = () => {
      window.cancelAnimationFrame(rafId);
      if (motion.matches) ctx.clearRect(0, 0, width, height);
      else rafId = window.requestAnimationFrame(tick);
    };
    syncMotion();
    motion.addEventListener('change', syncMotion);
    return () => {
      motion.removeEventListener('change', syncMotion);
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (canvasKinds.length === 0) return null;

  return <canvas ref={canvasRef} className="stage-particle-canvas" aria-hidden="true" />;
}
