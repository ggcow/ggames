// Indicateur d'avancement d'une partie de Tracé, pour l'aperçu d'un joueur en direct.

import { type Level, type LiveView, shortestSolution } from '../../../shared/games/trace/rules.ts';
import type { LiveStatus } from '../client-game.ts';

/** Directions restantes au plus pour dire qu'un joueur touche au but. */
export const CLOSE_MOVES = 3;

/**
 * Directions restantes au plus pour sonder la situation : la recherche reste courte sur un téléphone, à chaque
 * coup d'un adversaire. Au-delà, le joueur a encore du chemin.
 */
export const CLOSE_LIMIT = 5_000;

/**
 * Situation d'un joueur en direct : `stuck` dès qu'aucune suite de directions ne peut plus remplir la grille,
 * `close` quand il manque au plus CLOSE_MOVES directions, `start` avant le premier coup, `far` sinon.
 */
export function traceStatus(level: Level, live: LiveView, moves: number): LiveStatus {
  if (moves === 0) return 'start';
  const filledCount = live.filled.filter(Boolean).length;
  if (filledCount === level.openCount) return 'close';
  const state = { filled: live.filled, filledCount, head: live.head, last: live.last };
  const result = shortestSolution(level, state, CLOSE_LIMIT);
  if (result.kind === 'impossible') return 'stuck';
  if (result.kind === 'solved' && result.moves <= CLOSE_MOVES) return 'close';
  return 'far';
}
