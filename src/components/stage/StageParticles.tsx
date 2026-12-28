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

const PARTICLE_COUNTS: Record<CanvasParticleType, number> = {
  rain: 76,
  snow: 56,
  petals: 30,
  embers: 42,
  sparkle: 36,
};

function spawnParticle(kind: CanvasParticleType, w: number, h: number, scatterY: boolean): Particle {
  const rand = (min: number, max: number) => min + Math.random() * (max - min);
  if (kind === 'rain') {
    return {
      kind,
      x: rand(-w * 0.1, w * 1.15),
      y: scatterY ? rand(0, h) : rand(-60, -10),
      vx: rand(-130, -90),
      vy: rand(680, 980),
      size: rand(12, 22),
      alpha: rand(0.22, 0.5),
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
    return {
      kind,
      x: rand(0, w),
      y: scatterY ? rand(0, h) : h + rand(6, 36),
      vx: rand(-22, 22),
      vy: rand(-95, -40),
      size: rand(1.6, 3.8),
      alpha: rand(0.5, 0.92),
      phase: rand(0, Math.PI * 2),
      spin: 0,
      spinSpeed: rand(1.8, 3.6),
      hue: rand(14, 42),
    };
  }
  // sparkle
  return {
    kind: 'sparkle',
    x: rand(0, w),
    y: scatterY ? rand(0, h) : h + rand(4, 24),
    vx: rand(-12, 12),
    vy: rand(-22, -7),
    size: rand(2.2, 5.2),
    alpha: rand(0.35, 0.85),
    phase: rand(0, Math.PI * 2),
    spin: 0,
    spinSpeed: rand(1.4, 3.0),
    hue: Math.random() < 0.65 ? 46 : 196,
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
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 1;
    let height = 1;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const particles: Particle[] = [];
    for (const kind of canvasKinds) {
      const count = PARTICLE_COUNTS[kind];
      for (let i = 0; i < count; i++) {
        particles.push(spawnParticle(kind, width, height, true));
      }
    }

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
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            ctx.strokeStyle = `rgba(196, 224, 255, ${p.alpha})`;
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x + p.vx * 0.028, p.y + p.size);
            ctx.stroke();
            if (p.y > height + 30 || p.x < -60) {
              particles[i] = spawnParticle('rain', width, height, false);
            }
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
            p.x += (p.vx + Math.sin(p.phase) * 28) * dt;
            p.y += p.vy * dt;
            const flicker = 0.55 + 0.45 * Math.sin(p.phase * 2.2);
            const fadeTop = Math.min(1, Math.max(0, p.y / (height * 0.35)));
            ctx.fillStyle = `hsla(${p.hue}, 100%, 62%, ${p.alpha * flicker * fadeTop})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
            if (p.y < -16) {
              particles[i] = spawnParticle('embers', width, height, false);
            }
          } else {
            // sparkle
            p.x += (p.vx + Math.cos(p.phase) * 10) * dt;
            p.y += p.vy * dt;
            const pulse = 0.35 + 0.65 * Math.abs(Math.sin(p.phase));
            const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.4);
            grad.addColorStop(0, `hsla(${p.hue}, 100%, 92%, ${p.alpha * pulse})`);
            grad.addColorStop(0.45, `hsla(${p.hue}, 95%, 74%, ${p.alpha * pulse * 0.45})`);
            grad.addColorStop(1, `hsla(${p.hue}, 95%, 74%, 0)`);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * 2.4, 0, Math.PI * 2);
            ctx.fill();
            if (p.y < -20) {
              particles[i] = spawnParticle('sparkle', width, height, false);
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (canvasKinds.length === 0) return null;

  return <canvas ref={canvasRef} className="stage-particle-canvas" aria-hidden="true" />;
}
