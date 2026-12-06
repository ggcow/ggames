// Économie de la plateforme : deux monnaies partagées par tous les jeux.
// Les montants des récompenses vivent uniquement ici et ne sont jamais dispersés ailleurs.

/** Pièces gagnées à chaque victoire. */
export const COINS_PER_WIN = 10;
/** Diamants gagnés pour un score parfait (score maximal possible du niveau). */
export const DIAMOND_PERFECT = 3;
/** Diamants gagnés quand le score bat strictement le meilleur score global de la clé. */
export const DIAMOND_RECORD = 2;
/** Diamants gagnés à la première victoire du joueur sur la clé. */
export const DIAMOND_FIRST_WIN = 1;
/** Délai minimal entre deux célébrations diffusées au même joueur. */
export const CELEBRATE_COOLDOWN_MS = 60_000;

/** Raison d'un gain de diamants. */
export type DiamondReason = 'perfect' | 'record' | 'firstWin';

const DIAMOND_REASONS: readonly DiamondReason[] = ['perfect', 'record', 'firstWin'];

export const isDiamondReason = (value: unknown): value is DiamondReason =>
  DIAMOND_REASONS.includes(value as DiamondReason);
