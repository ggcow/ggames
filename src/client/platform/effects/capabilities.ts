// Détection des paliers de rendu, faite une fois par session. Aucun échec ne remonte :
// un environnement sans Canvas ni WebGL retombe toujours sur le rendu DOM.

import type { VictoryTier } from '../../../shared/platform/animations.ts';

export type EffectTier = VictoryTier;

const TIERS: readonly EffectTier[] = ['dom', 'canvas', 'shader'];

let cached: EffectTier | null = null;

const isTier = (value: string | null): value is EffectTier => TIERS.includes(value as EffectTier);

const supportsCanvas = (canvas: HTMLCanvasElement): boolean => {
  try {
    return canvas.getContext('2d') !== null;
  } catch {
    return false;
  }
};

const supportsShader = (canvas: HTMLCanvasElement): boolean => {
  try {
    return canvas.getContext('webgl') !== null;
  } catch {
    return false;
  }
};

/**
 * Palier le plus haut disponible. `?effects=dom|canvas|shader` force un palier pour la matrice de test,
 * sans mettre le résultat en cache.
 */
export function detectEffectTier(
  search: string = window.location.search,
  createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas'),
): EffectTier {
  const forced = new URLSearchParams(search).get('effects');
  if (isTier(forced)) return forced;
  if (cached) return cached;
  cached = supportsShader(createCanvas()) ? 'shader' : supportsCanvas(createCanvas()) ? 'canvas' : 'dom';
  return cached;
}

/** Vide le cache ; réservé aux tests. */
export function resetEffectTierCache(): void {
  cached = null;
}
