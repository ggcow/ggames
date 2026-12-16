// Définition du jeu Nonogrammes pour la plateforme : niveaux enregistrés de la campagne, replays.

import { campaignCompareKeys, campaignIsUnlocked, parseCampaignKey } from '../campaign.ts';
import type { GameDefinition, ReplayOutcome } from '../game.ts';
import { countMoves } from '../moves.ts';
import { LEVELS } from './levels.ts';
import { type Cell, emptyCells, isSolved, LEVEL_COUNT, type Level, nextCell, parseLevel } from './rules.ts';

export const NONOGRAM_ID = 'nonogram';

/** Grille enregistrée du niveau `level`, ou `null` s'il n'existe pas. */
export function levelOf(level: number): Level | null {
  const text = LEVELS[level - 1];
  return text === undefined ? null : parseLevel(text);
}

/** Grille d'une clé, ou `null` si la clé est invalide. */
export function startLevel(key: string): Level | null {
  const level = parseCampaignKey(key, LEVEL_COUNT);
  return level === null ? null : levelOf(level);
}

/* ---------- Actions ---------- */

/** Une action : toucher une case (elle passe à l'état suivant) ou annuler le dernier toucher. */
export type NonogramAction = { type: 'tap'; cell: number } | { type: 'undo' };

/** Encodage : numéro de la case en décimal, `u` pour annuler, actions séparées par un point. Ex. "3.42.u.7". */
export const encodeActions = (actions: readonly NonogramAction[]): string =>
  actions.map((action) => (action.type === 'undo' ? 'u' : String(action.cell))).join('.');

export function decodeActions(replay: string): NonogramAction[] | null {
  if (replay === '') return [];
  if (!/^(u|\d+)(\.(u|\d+))*$/.test(replay)) return null;
  return replay.split('.').map((part) => (part === 'u' ? { type: 'undo' } : { type: 'tap', cell: Number(part) }));
}

/**
 * Applique les actions à la grille vide. Renvoie chaque état intermédiaire (index 0 = départ), ou `null` si une
 * action est impossible : case hors de la grille ou annulation sans coup à annuler.
 */
export function playActions(level: Level, actions: readonly NonogramAction[]): Cell[][] | null {
  const states: Cell[][] = [emptyCells(level)];
  const history: Cell[][] = [];
  let cells = emptyCells(level);
  for (const action of actions) {
    if (action.type === 'undo') {
      const previous = history.pop();
      if (!previous) return null;
      cells = previous;
    } else {
      if (action.cell < 0 || action.cell >= cells.length) return null;
      history.push([...cells]);
      cells[action.cell] = nextCell(cells[action.cell] ?? 0);
    }
    states.push([...cells]);
  }
  return states;
}

/* ---------- Définition ---------- */

export const nonogram: GameDefinition = {
  id: NONOGRAM_ID,
  // Le score est le nombre de touchers restants : moins on en fait, mieux c'est.
  scoreOrder: 'asc',
  isValidKey: (key) => parseCampaignKey(key, LEVEL_COUNT) !== null,
  compareKeys: (a, b) => campaignCompareKeys(a, b, LEVEL_COUNT),
  isUnlocked: (key, won) => campaignIsUnlocked(key, won, LEVEL_COUNT),
  lossCooldownMs: 0,
  replay(key, replay): ReplayOutcome | null {
    const level = startLevel(key);
    const actions = decodeActions(replay);
    if (!level || !actions) return null;
    const states = playActions(level, actions);
    if (!states) return null;
    const firstSolved = states.findIndex((cells) => isSolved(level, cells));
    // Une partie s'arrête dès que la grille est résolue : aucune action après.
    if (firstSolved !== -1 && firstSolved !== states.length - 1) return null;
    return { finished: firstSolved !== -1, value: countMoves(actions) };
  },
  // Chaque case noire demande au moins un toucher, et la noircir directement en demande exactement un.
  bestPossible(key) {
    const level = startLevel(key);
    return level ? level.solution.filter(Boolean).length : null;
  },
};
