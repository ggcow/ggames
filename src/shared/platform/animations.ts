// Catalogue des animations de victoire. Les ids, paliers et prix vivent ici : le serveur valide, le client rend.

export type VictoryTier = 'dom' | 'canvas' | 'shader';
export type VictoryAnimationId = 'base' | 'coins' | 'diamonds';

export interface VictoryAnimation {
  readonly id: VictoryAnimationId;
  /** Palier de rendu le plus haut que cette animation peut utiliser. */
  readonly tier: VictoryTier;
  readonly durationMs: number;
  /** Prix en diamants ; 0 pour l'animation de base, toujours gratuite. */
  readonly price: number;
}

export const VICTORY_ANIMATIONS: Readonly<Record<VictoryAnimationId, VictoryAnimation>> = {
  base: { id: 'base', tier: 'dom', durationMs: 3000, price: 0 },
  coins: { id: 'coins', tier: 'canvas', durationMs: 3200, price: 40 },
  diamonds: { id: 'diamonds', tier: 'shader', durationMs: 3600, price: 120 },
};

export const DEFAULT_VICTORY_ANIMATION: VictoryAnimationId = 'base';

/** Un id inconnu retombe sur l'animation de base au lieu de casser la célébration. */
export function toVictoryAnimationId(value: unknown): VictoryAnimationId {
  return typeof value === 'string' && Object.hasOwn(VICTORY_ANIMATIONS, value)
    ? (value as VictoryAnimationId)
    : DEFAULT_VICTORY_ANIMATION;
}
