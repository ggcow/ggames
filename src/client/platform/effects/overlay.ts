// Overlay de célébration : une seule animation à la fois, les autres mises en file.
// Il bloque les entrées de jeu pendant l'effet et se ferme au toucher, au clic ou avec Échap.

import type { DiamondReason } from '../../../shared/platform/economy.ts';
import { h } from '../dom.ts';
import type { EffectTier } from './capabilities.ts';
import { detectEffectTier } from './capabilities.ts';
import { effectForTier } from './catalog.ts';
import type { MountedVictoryEffect } from './effect.ts';

/** Texte déjà traduit et résolu par l'appelant. */
export interface CelebrationView {
  message: string;
  detail: string;
  reason: DiamondReason;
  reducedMotion: boolean;
}

const MIN_DURATION_MS = 3000;
const FADE_MS = 260;
const MAX_QUEUE = 5;

const EMOJI: Record<DiamondReason, string> = {
  perfect: '💎',
  record: '🏆',
  firstWin: '🎉',
};

const FALLBACK_TIERS: Record<EffectTier, readonly EffectTier[]> = {
  dom: ['dom'],
  canvas: ['canvas', 'dom'],
  shader: ['shader', 'canvas', 'dom'],
};

const queue: { view: CelebrationView; resolve: () => void }[] = [];
let active: { finish: (immediate?: boolean) => void } | null = null;
let removal = 0;

/**
 * Met une célébration en file ; l'overlay en montre une seule à la fois, avec une file bornée.
 * La promesse se résout quand l'animation est terminée, pour enchaîner la suite de l'écran.
 */
export function enqueueCelebration(view: CelebrationView): Promise<void> {
  return new Promise((resolve) => {
    if (queue.length >= MAX_QUEUE) {
      resolve();
      return;
    }
    queue.push({ view, resolve });
    if (!active) next();
  });
}

/** Arrête tout ; réservé aux tests et au démontage de l'application. */
export function clearCelebrations(): void {
  for (const item of queue.splice(0)) item.resolve();
  window.clearTimeout(removal);
  removal = 0;
  active?.finish(true);
}

function next(): void {
  active = null;
  const item = queue.shift();
  if (!item) return;
  const { view, resolve } = item;

  const host = h(
    'div',
    {
      class: 'celebration',
      attrs: { role: 'status', 'aria-live': 'polite' },
    },
    h(
      'div',
      { class: 'celebration-card' },
      h('div', { class: 'celebration-emoji', attrs: { 'aria-hidden': 'true' } }, EMOJI[view.reason]),
      h('p', { class: 'celebration-message' }, view.message),
      h('p', { class: 'celebration-detail' }, view.detail),
    ),
  );
  document.body.append(host);
  requestAnimationFrame(() => host.classList.add('on'));

  const mounted = mountWithFallback(host, view);
  let timer = 0;

  const finish = (immediate = false): void => {
    if (!active || active.finish !== finish) return;
    active = null;
    window.clearTimeout(timer);
    host.removeEventListener('click', onClose);
    host.removeEventListener('touchend', onClose);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKeyUp, true);
    mounted.dispose();
    if (immediate) {
      host.remove();
      resolve();
      next();
      return;
    }
    host.classList.remove('on');
    host.classList.add('off');
    removal = window.setTimeout(() => {
      removal = 0;
      host.remove();
      resolve();
      next();
    }, FADE_MS);
  };
  const onClose = (): void => finish();
  const consume = (event: KeyboardEvent): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  const onKey = (event: KeyboardEvent): void => {
    consume(event);
    if (event.key === 'Escape') finish();
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    consume(event);
  };

  host.addEventListener('click', onClose);
  host.addEventListener('touchend', onClose);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKeyUp, true);
  timer = window.setTimeout(finish, Math.max(MIN_DURATION_MS, mounted.durationMs));
  active = { finish };
}

function mountWithFallback(host: HTMLElement, view: CelebrationView): MountedVictoryEffect {
  const tier = detectEffectTier();
  const context = { reason: view.reason, reducedMotion: view.reducedMotion };
  for (const candidate of FALLBACK_TIERS[tier]) {
    try {
      return effectForTier(candidate).mount(host, context);
    } catch {
      // Palier indisponible : on essaie le suivant, jusqu'au DOM toujours présent.
    }
  }
  return { durationMs: MIN_DURATION_MS, dispose: () => undefined };
}
