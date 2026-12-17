// Aides de test pour Tracé : niveau enregistré, solution gagnante et replay valide.

import { encodeActions, levelOf, type TraceAction } from '../../src/shared/games/trace/definition.ts';
import { type Level, shortestSolution } from '../../src/shared/games/trace/rules.ts';

/** Niveau enregistré de la campagne, qui doit exister. */
export function traceLevel(level: number): Level {
  const found = levelOf(level);
  if (!found) throw new Error(`niveau ${level} absent`);
  return found;
}

/** Directions d'une solution la plus courte du niveau `level`. */
export function traceWin(level: number): TraceAction[] {
  const result = shortestSolution(traceLevel(level));
  if (result.kind !== 'solved') throw new Error(`niveau ${level} sans solution (${result.kind})`);
  return result.directions.map((direction) => ({ type: 'move', direction }));
}

/** Replay gagnant d'un niveau. */
export const traceWinReplay = (level: number): string => encodeActions(traceWin(level));
