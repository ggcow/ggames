// Interface commune des effets de victoire : un effet ne connaît que le contexte déjà validé,
// ni l'API, ni le score, ni la navigation.

import type { DiamondReason } from '../../../shared/platform/economy.ts';

export interface VictoryEffectContext {
  reason: DiamondReason;
  reducedMotion: boolean;
}

export interface MountedVictoryEffect {
  /** Durée réelle de l'effet, en millisecondes. */
  durationMs: number;
  dispose: () => void;
}

export interface VictoryEffect {
  /** Monte l'effet dans `host` ; lève une erreur si le palier n'est pas disponible. */
  mount(host: HTMLElement, ctx: VictoryEffectContext): MountedVictoryEffect;
}
