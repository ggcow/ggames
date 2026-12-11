// Effet de base, disponible partout : un halo CSS derrière la carte, sans Canvas ni WebGL.

import { h } from '../dom.ts';
import type { MountedVictoryEffect, VictoryEffect, VictoryEffectContext } from './effect.ts';

const DURATION_MS = 3000;

export const domEffect: VictoryEffect = {
  mount(host: HTMLElement, ctx: VictoryEffectContext): MountedVictoryEffect {
    const halo = h('div', { class: ctx.reducedMotion ? 'fx-halo still' : 'fx-halo' });
    host.append(halo);
    return {
      durationMs: DURATION_MS,
      dispose: () => halo.remove(),
    };
  },
};
