// Indicateur d'avancement d'une grille de Nonogrammes, pour l'aperçu d'un joueur en direct.

import type { LiveView } from '../../../shared/games/nonogram/rules.ts';
import type { LiveStatus } from '../client-game.ts';

/** Un nonogramme n'a pas d'impasse : `start` sur une grille encore vide, `far` dès qu'une case est touchée. */
export const nonogramStatus = (live: LiveView): LiveStatus =>
  live.cells.every((cell) => cell === 0) ? 'start' : 'far';
