// Effet Canvas 2D : particules de pièces et de diamants, plafonnées et arrêtées au démontage.

import type { MountedVictoryEffect, VictoryEffect, VictoryEffectContext } from './effect.ts';

const DURATION_MS = 3200;
const MAX_PARTICLES = 80;
const PARTICLE_LIFE_MS = 1400;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  diamond: boolean;
}

const spawn = (width: number, height: number): Particle => {
  const diamond = Math.random() < 0.35;
  return {
    x: width * (0.2 + Math.random() * 0.6),
    y: height * (0.25 + Math.random() * 0.3),
    vx: (Math.random() - 0.5) * 0.35,
    vy: -0.15 - Math.random() * 0.45,
    life: PARTICLE_LIFE_MS * (0.6 + Math.random() * 0.4),
    diamond,
  };
};

const drawParticle = (ctx2d: CanvasRenderingContext2D, particle: Particle, alpha: number): void => {
  ctx2d.globalAlpha = alpha;
  ctx2d.fillStyle = particle.diamond ? '#7ee8ff' : '#ffd75e';
  ctx2d.beginPath();
  if (particle.diamond) {
    ctx2d.moveTo(particle.x, particle.y - 5);
    ctx2d.lineTo(particle.x + 4, particle.y);
    ctx2d.lineTo(particle.x, particle.y + 5);
    ctx2d.lineTo(particle.x - 4, particle.y);
  } else {
    ctx2d.arc(particle.x, particle.y, 4, 0, Math.PI * 2);
  }
  ctx2d.fill();
};

export const canvasEffect: VictoryEffect = {
  mount(host: HTMLElement, ctx: VictoryEffectContext): MountedVictoryEffect {
    const canvas = document.createElement('canvas');
    canvas.className = 'fx-canvas';
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas 2d indisponible');
    host.append(canvas);

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.scale(ratio, ratio);

    if (ctx.reducedMotion) {
      for (let i = 0; i < 12; i++) {
        drawParticle(context, spawn(width, height), 0.7);
      }
      return { durationMs: DURATION_MS, dispose: () => canvas.remove() };
    }

    const particles: Particle[] = [];
    for (let i = 0; i < MAX_PARTICLES; i++) particles.push(spawn(width, height));

    let frame = 0;
    let previous = performance.now();
    const tick = (now: number): void => {
      const elapsed = now - previous;
      previous = now;
      context.clearRect(0, 0, width, height);
      for (const particle of particles) {
        particle.life -= elapsed;
        if (particle.life <= 0) {
          Object.assign(particle, spawn(width, height));
          continue;
        }
        particle.x += particle.vx * elapsed;
        particle.y += particle.vy * elapsed;
        drawParticle(context, particle, Math.min(1, particle.life / 500));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return {
      durationMs: DURATION_MS,
      dispose: () => {
        cancelAnimationFrame(frame);
        canvas.remove();
      },
    };
  },
};
