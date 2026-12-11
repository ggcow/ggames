// Association palier -> fabrique d'effet. Le catalogue d'animations choisit le palier ; ce fichier
// ne fait que rendre le palier demandé.

import { canvasEffect } from './canvas.ts';
import type { EffectTier } from './capabilities.ts';
import { domEffect } from './dom.ts';
import type { VictoryEffect } from './effect.ts';
import { shaderEffect } from './shader.ts';

export function effectForTier(tier: EffectTier): VictoryEffect {
  if (tier === 'shader') return shaderEffect;
  if (tier === 'canvas') return canvasEffect;
  return domEffect;
}
