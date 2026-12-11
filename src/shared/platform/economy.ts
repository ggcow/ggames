// Économie de la plateforme : deux monnaies partagées par tous les jeux.
// Les montants des récompenses vivent uniquement ici et ne sont jamais dispersés ailleurs.

/** Pièces gagnées à la première victoire sur un niveau. */
export const COINS_FIRST_WIN = 10;
/** Diamants gagnés la première fois qu'un niveau est réussi avec son score parfait. */
export const DIAMOND_PERFECT = 1;
/** Délai minimal entre deux célébrations diffusées au même joueur : évite les doublons d'un même gain. */
export const CELEBRATE_COOLDOWN_MS = 3_000;

/** Raison d'un gain de diamants. */
export type DiamondReason = 'perfect' | 'record' | 'firstWin';

const DIAMOND_REASONS: readonly DiamondReason[] = ['perfect', 'record', 'firstWin'];

export const isDiamondReason = (value: unknown): value is DiamondReason =>
  DIAMOND_REASONS.includes(value as DiamondReason);
