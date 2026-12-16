// Aides de test pour Nonogrammes : grille enregistrée d'un niveau et replay gagnant valide.

import { encodeActions, levelOf, type NonogramAction } from '../../src/shared/games/nonogram/definition.ts';
import type { Level } from '../../src/shared/games/nonogram/rules.ts';

/** Grille enregistrée d'un niveau de la campagne, qui doit exister. */
export function nonogramLevel(level: number): Level {
  const found = levelOf(level);
  if (!found) throw new Error(`niveau ${level} absent`);
  return found;
}

/** Cases noires de la solution, dans l'ordre de la grille. */
export const nonogramSolution = (level: Level): number[] =>
  level.solution.flatMap((filled, cell) => (filled ? [cell] : []));

/** Actions pour gagner le niveau `level` : chaque case noire noircie directement. */
export const nonogramWin = (level: number): NonogramAction[] =>
  nonogramSolution(nonogramLevel(level)).map((cell) => ({ type: 'tap', cell }));

/** Replay gagnant d'un niveau. */
export const nonogramWinReplay = (level: number): string => encodeActions(nonogramWin(level));
