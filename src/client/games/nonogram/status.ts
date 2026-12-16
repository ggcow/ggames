// Indicateur d'avancement d'une grille de Nonogrammes, pour l'aperçu d'un joueur en direct.

import type { LiveStatus } from '../client-game.ts';

/** Un nonogramme n'a pas d'impasse : `start` avant le premier toucher, `far` ensuite. */
export const nonogramStatus = (moves: number): LiveStatus => (moves === 0 ? 'start' : 'far');
