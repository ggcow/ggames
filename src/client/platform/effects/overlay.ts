// Overlay de célébration : une seule animation à la fois, les autres mises en file.
// Il ne capture les entrées que pendant l'effet, et se ferme au toucher, au clic ou avec Échap.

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

const queue: CelebrationView[] = [];
let active: (() => void) | null = null;

/** Met une célébration en file ; l'overlay en montre une seule à la fois. */
export function enqueueCelebration(view: CelebrationView): void {
  queue.push(view);
  if (!active) next();
}

/** Arrête tout ; réservé aux tests et au démontage de l'application. */
export function clearCelebrations(): void {
  queue.length = 0;
  active?.();
}

function next(): void {
  active = null;
  const view = queue.shift();
  if (!view) return;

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

  const finish = (): void => {
    if (active !== finish) return;
    window.clearTimeout(timer);
    host.removeEventListener('click', finish);
    host.removeEventListener('touchend', finish);
    window.removeEventListener('keydown', onKey);
    mounted.dispose();
    host.remove();
    active = null;
    window.setTimeout(next, 150);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') finish();
  };

  host.addEventListener('click', finish);
  host.addEventListener('touchend', finish);
  window.addEventListener('keydown', onKey);
  timer = window.setTimeout(finish, Math.max(MIN_DURATION_MS, mounted.durationMs));
  active = finish;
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
